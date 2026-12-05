import {connectedAccount,graph,clientMessagingEnabled,clientMessageBody} from './provider.js';
import {WhatsAppConnection} from './models.js';
export async function sendAgencyTemplate(event,payload,{fetcher=fetch}={}){
 if(!clientMessagingEnabled()||!payload.whatsapp)return null;
 let account;try{account=await connectedAccount(event.agency)}catch(e){if(e.status===409)return {status:'failed',providerId:'',errorMessage:e.message};throw e;}
 if(!account.connection.templates.includes(payload.template_name))return {status:'failed',providerId:'',errorMessage:'This agency must approve the '+payload.template_name+' template before sending.'};
 try{
  const result=await graph(account.connection.phoneNumberId+'/messages',{token:account.token,fetcher,body:clientMessageBody(payload.whatsapp,account.connection)});
  const id=result.messages?.[0]?.id;
  return id?{status:'accepted',providerId:id}:{status:'unknown',providerId:'',errorMessage:'Meta did not return a message ID. Review before retrying.'};
 }catch(e){
  if(e.metaCode===190)await WhatsAppConnection.updateOne({agency:event.agency},{$set:{status:'reconnect_required',lastError:'Meta authorization expired. Reconnect this number.'}});
  return {status:e.uncertain?'unknown':'failed',providerId:'',errorCode:e.metaCode||null,errorMessage:e.message};
 }
}
