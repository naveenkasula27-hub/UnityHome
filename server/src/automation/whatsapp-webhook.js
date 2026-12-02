import {createHash,createHmac,timingSafeEqual} from 'node:crypto';
import {Router} from 'express';
import {recordStatuses} from './delivery.js';
import {recordReply} from './replies.js';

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
    if(config.appSecret.length<16||!config.accounts.length)return res.status(503).json({error:'Webhook setup incomplete.'});
    if(!validSignature(req.rawBody,req.headers['x-hub-signature-256'],config.appSecret))return res.status(401).json({error:'Signature rejected.'});
    if(req.body?.object!=='whatsapp_business_account')return res.json({ok:true});
    let prepared=false;
    for(const entry of Array.isArray(req.body.entry)?req.body.entry:[]){
      for(const change of Array.isArray(entry.changes)?entry.changes:[]){
        const value=change.value;
        if(change.field!=='messages')continue;
        const account=config.accounts.find(a=>a.waba===entry.id&&a.phone===value?.metadata?.phone_number_id);
        if(!account)continue;
        if(!prepared){if(prepareDatabase)await prepareDatabase();prepared=true;}
        // Every write is constrained to the server-configured agency for this WABA/number.
        if(Array.isArray(value.statuses))for(let i=0;i<value.statuses.length;i+=50)await statuses({statuses:value.statuses.slice(i,i+50)},account.agency);
        for(const message of Array.isArray(value.messages)?value.messages:[]){
          const text=String(message.text?.body||message.button?.text||message.interactive?.button_reply?.title||message.interactive?.list_reply?.title||'').slice(0,4000);
          await reply({id:message.id,phone:message.from,reply_to:message.context?.id||'',reference:text.match(/\bUH-[A-F0-9]{8}\b/i)?.[0]?.toUpperCase()||'',text,timestamp:message.timestamp},account.agency);
        }
      }
    }
    return res.json({ok:true});
  });
  return router;
}
