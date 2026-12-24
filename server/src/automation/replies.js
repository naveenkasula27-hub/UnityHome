import {AutomationEvent,Lead} from '../models/index.js';
import {phoneDigits} from './contract.js';
import {WhatsAppMessage} from '../whatsapp/models.js';
import {hash,clientConnectionsEnabled} from '../whatsapp/provider.js';

export async function resolveReply(body,agency=null){
  if(!agency)return null;
  if(typeof body?.id!=='string'||!body.id||body.id.length>300)return null;
  let phone;try{phone=phoneDigits(body.phone)}catch{return null;}
  const replyTo=typeof body.reply_to==='string'&&body.reply_to.length<=300?body.reply_to:'';
  const reference=/^UH-[A-F0-9]{8}$/i.test(body.reference||'')?body.reference.toUpperCase():'';
  if(!replyTo&&!reference)return null;
  const filter=replyTo?{'channels.whatsapp.providerId':replyTo}:{'payload.inquiry_id':reference};
  const events=await AutomationEvent.find({...filter,agency,'payload.source':'unityhome'}).limit(20).lean();
  if(events.length===20)return null; // A truncated search cannot prove a unique lead.
  const ids=new Set();
  if(replyTo&&clientConnectionsEnabled()){
    const sent=await WhatsAppMessage.findOne({agency,providerId:replyTo,direction:'outbound'});
    if(sent?.lead)ids.add(String(sent.lead));
  }
  for(const event of events){
    try{if(phoneDigits(event.payload.customer_phone)===phone)ids.add(String(event.lead));}catch{}
  }
  // Never guess among multiple leads or route solely by a shared phone number.
  if(ids.size!==1)return null;
  const lead=await Lead.findById([...ids][0]);
  if(!lead||String(lead.agency)!==String(agency))return null;
  try{if(phoneDigits(lead.phone)!==phone)return null;}catch{return null;}
  return lead;
}

// A customer who simply types (no long-press reply, no UH- reference) belongs with their
// latest property enquiry, so one customer has one conversation with the details beside it.
// Same reading of a lead's phone as the Hub's sender check: 10-digit numbers are Indian.
const leadDigits=value=>{const d=String(value||'').replace(/\D/g,'').replace(/^0+/,'');return d.length===10?'91'+d:d};
export async function latestLeadForPhone(phone,agency){
  if(!agency)return null;
  const wanted=leadDigits(phone);
  const leads=await Lead.find({agency}).select('phone updatedAt createdAt').lean();
  let best=null;
  for(const lead of leads){
    if(leadDigits(lead.phone)!==wanted)continue;
    const at=new Date(lead.updatedAt||lead.createdAt||0).getTime();
    if(!best||at>best.at)best={id:lead._id,at};
  }
  return best?Lead.findById(best.id):null;
}

export async function recordReply(body,agency){
  let lead=await resolveReply(body,agency);
  if(!lead&&agency){
    let phone;try{phone=phoneDigits(body?.phone)}catch{phone=null;}
    if(phone&&typeof body?.id==='string'&&body.id&&body.id.length<=300)lead=await latestLeadForPhone(phone,agency);
  }
  if(!lead)return {matched:false};
  const text=typeof body.text==='string'?body.text.trim().slice(0,4000):'';
  const seconds=Number(body.timestamp);
  const at=Number.isFinite(seconds)&&seconds>0&&seconds*1000<=Date.now()+300000?new Date(seconds*1000):new Date();
  const optedOut=/^(stop|unsubscribe|opt out)$/i.test(text.replace(/\bUH-[A-F0-9]{8}\b/gi,'').trim());
  if(clientConnectionsEnabled())await WhatsAppMessage.updateOne({_id:hash(String(agency)+':'+body.id)},{$setOnInsert:{agency,lead:lead._id,direction:'inbound',text:text||'[Attachment received]',providerId:body.id,status:'received',at,receivedAt:new Date()}},{upsert:true});
  const update={$push:{events:{at:at.toISOString(),actor:'whatsapp',providerMessageId:body.id,text:'WhatsApp reply: '+(text||'[Attachment received; open the business inbox to review.]')}}};
  if(optedOut)update.$set={consent:false};
  const result=await Lead.updateOne({_id:lead._id,'events.providerMessageId':{$ne:body.id}},update);
  if(optedOut)await AutomationEvent.updateMany({lead:lead._id,status:{$in:['draft','queued']}},{$set:{status:'cancelled',error:'Customer opted out through WhatsApp.'}});
  return {matched:true,stored:result.modifiedCount===1};
}
