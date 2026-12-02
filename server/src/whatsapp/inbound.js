import {WhatsAppConversation,WhatsAppMessage} from './models.js';
import {phoneDigits} from '../automation/contract.js';
import {hash} from './provider.js';
// Unmatched chats belong only to the dedicated, verified agency number, never a shared CRM.
export async function recordDirectMessage(body,agency){
 if(!agency||typeof body.id!=='string'||!body.id||body.id.length>300)return {matched:false};
 let phone;try{phone=phoneDigits(body.phone)}catch{return {matched:false};}
 const seconds=Number(body.timestamp);if(!Number.isFinite(seconds)||seconds<=0||seconds*1000>Date.now()+300000)return {matched:false};
 const at=new Date(seconds*1000),id=hash(String(agency)+':contact:'+phone),text=String(body.text||'').slice(0,4000);
 const optedOut=/^(stop|unsubscribe|opt out)$/i.test(text.trim());
 await WhatsAppConversation.updateOne({_id:id,agency},{$setOnInsert:{agency,phone,name:String(body.name||phone).slice(0,100)},$max:{lastInboundAt:at},...(optedOut?{$set:{optedOut:true}}:{})},{upsert:true});
 await WhatsAppMessage.updateOne({_id:hash(String(agency)+':'+body.id)},{$setOnInsert:{agency,conversation:id,direction:'inbound',text:text||'[Attachment received]',providerId:body.id,status:'received',at,receivedAt:new Date()}},{upsert:true});
 return {matched:true};
}
