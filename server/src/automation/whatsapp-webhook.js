import {createHash,createHmac,timingSafeEqual} from 'node:crypto';
import {Router} from 'express';
import {recordStatuses} from './delivery.js';
import {recordReply} from './replies.js';
import {WhatsAppConnection,WhatsAppMessage,WhatsAppConversation} from '../whatsapp/models.js';
import {clientConnectionsEnabled} from '../whatsapp/provider.js';
import {Lead,AutomationEvent} from '../models/index.js';
import {recordDirectMessage} from '../whatsapp/inbound.js';

const equal=(a,b)=>timingSafeEqual(createHash('sha256').update(a).digest(),createHash('sha256').update(b).digest());
export function webhookConfig(env=process.env){
  let accounts=[];
  try{
    const rows=JSON.parse(env.WHATSAPP_WEBHOOK_ACCOUNTS||'[]');
    if(!Array.isArray(rows)||rows.length>1000)throw Error();
    const pairs=new Set();
    for(const r of rows){
      if(!/^[a-f0-9]{24}$/i.test(r.agency_id)||!/^\d{6,30}$/.test(r.waba_id)||!/^\d{6,30}$/.test(r.phone_number_id))throw Error();
      const key=r.waba_id+':'+r.phone_number_id;
      if(pairs.has(key))throw Error();
      pairs.add(key);accounts.push({agency:r.agency_id,waba:r.waba_id,phone:r.phone_number_id});
    }
  }catch{accounts=[];}
  return {verifyToken:env.WHATSAPP_WEBHOOK_VERIFY_TOKEN||'',appSecret:env.WHATSAPP_WEBHOOK_APP_SECRET||'',accounts};
}
export function validSignature(raw,signature,secret){
  if(!Buffer.isBuffer(raw)||secret.length<16||!/^sha256=[a-f0-9]{64}$/i.test(signature||''))return false;
  return timingSafeEqual(createHmac('sha256',secret).update(raw).digest(),Buffer.from(signature.slice(7),'hex'));
}

// Asked by the UWW WhatsApp Hub, which receives every incoming message for the shared
// UnityWebWorks number: "is this sender one of UnityHome's property customers?"
// 'reply' = they replied to a UnityHome message; 'phone' = a lead has this phone.
const leadDigits=value=>{const d=String(value||'').replace(/\D/g,'').replace(/^0+/,'');return d.length===10?'91'+d:d};
export function createWhatsAppClaim({settings=()=>webhookConfig(),prepareDatabase=null}={}){
  const router=Router();
  router.post('/',async(req,res)=>{
    const key=process.env.HUB_SHARED_SECRET||'';
    if(key.length<32||!equal(String(req.headers['x-hub-key']||''),key))return res.status(401).json({error:'Rejected.'});
    const phone=leadDigits(req.body?.phone),replyTo=String(req.body?.replyTo||'').slice(0,300);
    const waba=String(req.body?.wabaId||''),number=String(req.body?.phoneNumberId||'');
    if(!/^\d{8,15}$/.test(phone)||!/^\d{6,30}$/.test(waba)||!/^\d{6,30}$/.test(number))return res.json({claim:false});
    if(prepareDatabase)await prepareDatabase();
    let agency=settings().accounts.find(a=>a.waba===waba&&a.phone===number)?.agency;
    if(clientConnectionsEnabled()){
      const connection=await WhatsAppConnection.findOne({wabaId:waba,phoneNumberId:number,status:{$in:['connected','reconnect_required']}});
      agency=connection?.agency;
    }
    if(!agency)return res.json({claim:false});
    if(replyTo){
      const sent=await WhatsAppMessage.exists({agency,providerId:replyTo,direction:'outbound'})||await AutomationEvent.exists({agency,'channels.whatsapp.providerId':replyTo});
      if(sent)return res.json({claim:'reply'});
    }
    // 'at' lets the Hub prefer whichever product dealt with this person last.
    const leads=(await Lead.find({agency}).select('phone updatedAt').lean()).filter(l=>leadDigits(l.phone)===phone);
    if(!leads.length)return res.json({claim:false});
    const at=new Date(Math.max(...leads.map(l=>new Date(l.updatedAt||0).getTime())));
    return res.json({claim:'phone',at:at.toISOString()});
  });
  return router;
}

export function createWhatsAppWebhook({settings=()=>webhookConfig(),prepareDatabase=null,statuses=recordStatuses,reply=recordReply}={}){
  const router=Router();
  router.get('/',(req,res)=>{
    const config=settings();
    if(config.verifyToken.length<32)return res.status(503).send('Webhook setup incomplete.');
    const token=req.query['hub.verify_token'],challenge=req.query['hub.challenge'];
    if(req.query['hub.mode']!=='subscribe'||typeof token!=='string'||!equal(token,config.verifyToken)||typeof challenge!=='string'||!challenge||challenge.length>256)return res.status(403).send('Verification rejected.');
    return res.type('text/plain').send(challenge);
  });
  router.post('/',async(req,res)=>{
    const config=settings();
    if(config.appSecret.length<16||(!config.accounts.length&&!clientConnectionsEnabled()))return res.status(503).json({error:'Webhook setup incomplete.'});
    if(!validSignature(req.rawBody,req.headers['x-hub-signature-256'],config.appSecret))return res.status(401).json({error:'Signature rejected.'});
    if(req.body?.object!=='whatsapp_business_account')return res.json({ok:true});
    let prepared=false;
    for(const entry of Array.isArray(req.body.entry)?req.body.entry:[]){
      for(const change of Array.isArray(entry.changes)?entry.changes:[]){
        const value=change.value;
        if(change.field!=='messages')continue;
        if(typeof entry.id!=='string'||!/^\d{6,30}$/.test(entry.id)||typeof value?.metadata?.phone_number_id!=='string'||!/^\d{6,30}$/.test(value.metadata.phone_number_id))continue;
        let account=config.accounts.find(a=>a.waba===entry.id&&a.phone===value?.metadata?.phone_number_id);
        if(clientConnectionsEnabled()){
          if(!prepared){if(prepareDatabase)await prepareDatabase();prepared=true;}
          const connection=await WhatsAppConnection.findOne({wabaId:entry.id,phoneNumberId:value?.metadata?.phone_number_id,status:{$in:['connected','reconnect_required']}});
          if(connection){account={agency:connection.agency};await WhatsAppConnection.updateOne({_id:connection._id},{$set:{lastWebhookAt:new Date()}});}else account=null;
        }
        if(!account)continue;
        if(!prepared){if(prepareDatabase)await prepareDatabase();prepared=true;}
        // Every write is constrained to the server-configured agency for this WABA/number.
        if(Array.isArray(value.statuses)){
          for(let i=0;i<value.statuses.length;i+=50)await statuses({statuses:value.statuses.slice(i,i+50)},account.agency);
          if(clientConnectionsEnabled())for(const s of value.statuses){
            if(typeof s?.id!=='string'||s.id.length>400||!['sent','delivered','read','failed'].includes(s.status)||!Number.isFinite(Number(s.timestamp)))continue;
            const rank={sent:1,failed:2,delivered:3,read:4};
            const callback=/^inbox:[a-f0-9]{64}$/.test(s.biz_opaque_callback_data||'')?s.biz_opaque_callback_data.slice(6):null;
            const m=await WhatsAppMessage.findOne({agency:account.agency,...(callback?{_id:callback}:{providerId:s.id}),direction:'outbound'});
            if(m&&(!m.providerId||m.providerId===s.id)){
              if(rank[s.status]>(rank[m.status]||0))await WhatsAppMessage.updateOne({_id:m._id,status:m.status},{$set:{status:s.status,providerId:s.id}});
              if(m.conversation)await WhatsAppConversation.updateOne({_id:m.conversation,agency:account.agency,sendLease:m._id},{$unset:{sendLease:1}});
              else await Lead.updateOne({_id:m.lead,agency:account.agency,whatsappSendLease:m._id},{$unset:{whatsappSendLease:1}});
            }
          }
        }
        for(const message of Array.isArray(value.messages)?value.messages:[]){
          if(typeof message?.id!=='string'||typeof message?.from!=='string')continue;
          const text=String(message.text?.body||message.button?.text||message.interactive?.button_reply?.title||message.interactive?.list_reply?.title||'').slice(0,4000);
          const body={id:message.id,phone:message.from,reply_to:message.context?.id||'',reference:text.match(/\bUH-[A-F0-9]{8}\b/i)?.[0]?.toUpperCase()||'',text,timestamp:message.timestamp,name:(Array.isArray(value.contacts)?value.contacts:[]).find(c=>c?.wa_id===message.from)?.profile?.name};
          const result=await reply(body,account.agency);
          if(clientConnectionsEnabled()&&result?.matched===false)await recordDirectMessage(body,account.agency);
        }
      }
    }
    return res.json({ok:true});
  });
  return router;
}
