import {Router} from 'express';
import {randomBytes} from 'node:crypto';
import mongoose from 'mongoose';
import {rateLimit} from 'express-rate-limit';
import {optionalAuth,requireAuth,requireStaff,requireManager,requireDatabase} from '../middleware/auth.js';
import {Lead,AutomationEvent} from '../models/index.js';
import {WhatsAppConnection,WhatsAppMessage,WhatsAppConversation} from '../whatsapp/models.js';
import {platformConfig,publicConnection,hash,graph,verifyAssets,encryptToken,connectedAccount,inboxRepliesEnabled,inspectWebhookSubscription,clientMessageBody} from '../whatsapp/provider.js';
import {automationConfig,phoneDigits} from '../automation/contract.js';
import {listTemplates,approvedTemplate} from '../whatsapp/templates.js';
const router=Router();
router.use(optionalAuth,requireAuth,requireStaff,requireDatabase);
const limited=rateLimit({windowMs:60000,limit:20,standardHeaders:'draft-8',legacyHeaders:false});
const ownedLead=async(req,id)=>{
 if(/^chat:[a-f0-9]{64}$/.test(id)){
  const c=await WhatsAppConversation.findOne({_id:id.slice(5),agency:req.user.agency});
  return c?{_id:c._id,_direct:true,name:c.name||c.phone,phone:c.phone,propertyName:'WhatsApp conversation',reference:c.phone,consent:!c.optedOut}:null;
 }
 return mongoose.isValidObjectId(id)?Lead.findOne({_id:id,agency:req.user.agency,...(req.user.role==='agent'?{$or:[{assignedTo:req.user._id},{assignedTo:null}]}:{})}):null;
};
const threadScope=l=>l._direct?{conversation:l._id}:{lead:l._id};
const threadLease=l=>({model:l._direct?WhatsAppConversation:Lead,field:l._direct?'sendLease':'whatsappSendLease'});
router.get('/connection',requireManager,async(req,res)=>res.json({platform:platformConfig(),connection:publicConnection(await WhatsAppConnection.findOne({agency:req.user.agency}))}));
router.post('/connection/check-webhook',requireManager,limited,async(req,res)=>{
 try{return res.json(await inspectWebhookSubscription(req.user.agency));}
 catch(error){const metaCode=Number.isSafeInteger(error.metaCode)?error.metaCode:null;return res.status(error.status===409?409:502).json({error:'Could not verify the WhatsApp account subscription'+(metaCode===null?'.':(' (Meta code '+metaCode+').'))+' Check the connection and account permissions.'});}
});
router.post('/connection/refresh',requireManager,limited,async(req,res)=>{
 const account=await connectedAccount(req.user.agency,{forSending:false});if(!account)return res.status(503).json({error:'Client connections are not enabled.'});
 const assets=await verifyAssets(account.token,account.connection.wabaId,account.connection.phoneNumberId);
 const c=await WhatsAppConnection.findOneAndUpdate({agency:req.user.agency},{$set:{templates:assets.templates,language:assets.language}},{returnDocument:'after'});
 res.json({platform:platformConfig(),connection:publicConnection(c)});
});
router.post('/connection/disconnect',requireManager,limited,async(req,res)=>{
 if(req.body.confirm!==true)return res.status(400).json({error:'Confirm that this agency’s WhatsApp number should be disconnected.'});
 await WhatsAppConnection.updateOne({agency:req.user.agency},{$set:{status:'disconnected'},$unset:{token:1,signupNonce:1,signupAttemptId:1,signupExpiresAt:1,phoneNumberId:1,wabaId:1}});
 res.json({ok:true});
});
router.post('/signup/start',requireManager,limited,async(req,res)=>{
 if(!platformConfig().ready)return res.status(503).json({error:'The UnityHome administrator must complete Meta platform setup first.'});
 const nonce=randomBytes(32).toString('hex');
 await WhatsAppConnection.findOneAndUpdate({agency:req.user.agency},{$set:{signupNonce:hash(nonce),signupExpiresAt:new Date(Date.now()+600000)},$unset:{signupAttemptId:1}},{upsert:true});
 res.json({nonce});
});
router.post('/signup/finish',requireManager,limited,async(req,res)=>{
 let stage='claim';
 try{
 const platform=platformConfig();if(!platform.ready)return res.status(503).json({error:'Platform setup is incomplete.'});
 const {nonce,code,wabaId,phoneNumberId,pin}=req.body;
 if(typeof nonce!=='string'||nonce.length!==64||typeof code!=='string'||code.length>4096)return res.status(400).json({error:'Restart the WhatsApp connection flow.'});
 const pending=await WhatsAppConnection.findOneAndUpdate({agency:req.user.agency,signupNonce:hash(nonce),signupExpiresAt:{$gt:new Date()}},{$set:{signupAttemptId:hash(nonce)},$unset:{signupNonce:1,signupExpiresAt:1}});
 if(!pending)return res.status(409).json({error:'This connection attempt expired or was already used. Start again.'});
 stage='token_exchange';
 const exchange=await graph('oauth/access_token',{query:{client_id:platform.appId,client_secret:process.env.WHATSAPP_WEBHOOK_APP_SECRET,code}});
 const token=exchange.access_token;if(typeof token!=='string'||token.length<40)throw Object.assign(Error('Meta did not return a usable business token.'),{status:502});
 stage='account_access';
 const assets=await verifyAssets(token,String(wabaId),String(phoneNumberId));
 stage='ownership_check';
 const other=await WhatsAppConnection.exists({phoneNumberId,agency:{$ne:req.user.agency}});if(other)return res.status(409).json({error:'This business number already belongs to another agency connection.'});
 if(assets.number.status!=='CONNECTED'){
  if(!/^\d{6}$/.test(pin||''))return res.status(400).json({error:'A six-digit registration PIN is needed for this new Cloud API number. Start again with a PIN.'});
  stage='phone_registration';
  await graph(phoneNumberId+'/register',{token,body:{messaging_product:'whatsapp',pin}});
 }
 stage='webhook_subscription';
 await graph(wabaId+'/subscribed_apps',{token,body:{}});
 stage='save_connection';
 const connection=await WhatsAppConnection.findOneAndUpdate({agency:req.user.agency,signupAttemptId:hash(nonce)},{$set:{wabaId,phoneNumberId,displayPhone:assets.number.display_phone_number||'',businessName:assets.number.verified_name||'',token:encryptToken(token,req.user.agency),status:'connected',templates:assets.templates,language:assets.language,connectedAt:new Date(),lastError:'',...(exchange.expires_in?{tokenExpiresAt:new Date(Date.now()+exchange.expires_in*1000)}:{})},$unset:{signupAttemptId:1,...(!exchange.expires_in?{tokenExpiresAt:1}:{})}},{returnDocument:'after'});
 if(!connection)return res.status(409).json({error:'This connection attempt was cancelled or replaced. Start again.'});
 res.json({connection:publicConnection(connection)});
 }catch(error){
  const stages={claim:'checking the signup attempt',token_exchange:'exchanging the Meta authorization code',account_access:'checking WhatsApp account access and templates',ownership_check:'checking number ownership',phone_registration:'registering the phone number',webhook_subscription:'subscribing the app to WhatsApp updates',save_connection:'saving the encrypted connection'};
  const metaCode=Number.isSafeInteger(error.metaCode)?error.metaCode:undefined;
  const status=error.code===11000?409:Math.max(400,Math.min(599,Number(error.status)||500));
  // Never return or log raw provider errors: they may contain codes or credentials.
  console.error('[whatsapp-signup]',stage,metaCode===undefined?'internal':('meta-code-'+metaCode));
  return res.status(status).json({error:'WhatsApp setup failed while '+stages[stage]+(metaCode===undefined?'.':(' (Meta code '+metaCode+').'))+' The connection is not confirmed. Share this step and code with your administrator before retrying.',stage,...(metaCode===undefined?{}:{metaCode})});
 }
});
router.get('/templates',limited,async(req,res)=>{
 const account=await connectedAccount(req.user.agency,{forSending:false});
 if(!account)return res.status(503).json({error:'Client connections are not enabled.'});
 res.json(await listTemplates(account));
});
router.post('/conversations',requireManager,limited,async(req,res)=>{
 if(req.body.consent!==true)return res.status(400).json({error:'Confirm this contact opted in to WhatsApp messages.'});
 let phone;try{phone=phoneDigits(String(req.body.phone||''));}catch{return res.status(400).json({error:'Enter a phone number with country code.'});}
 const settings=automationConfig();
 if(settings.mode==='test'&&phone!==phoneDigits(settings.testPhone))return res.status(409).json({error:'Only the configured test phone can receive messages in test mode.'});
 const id=hash(String(req.user.agency)+':contact:'+phone);
 const c=await WhatsAppConversation.findOneAndUpdate({_id:id,agency:req.user.agency},{$setOnInsert:{agency:req.user.agency,phone,name:String(req.body.name||phone).trim().slice(0,100),optedOut:false}},{upsert:true,returnDocument:'after'});
 if(c.optedOut)return res.status(409).json({error:'This contact opted out. Creating a conversation does not restore consent.'});
 res.json({id:'chat:'+id});
});
router.get('/conversations',async(req,res)=>{
 const leads=await Lead.find({agency:req.user.agency,...(req.user.role==='agent'?{$or:[{assignedTo:req.user._id},{assignedTo:null}]}:{})}).sort({updatedAt:-1}).limit(100).select('name phone propertyName reference stage consent updatedAt').lean();
 const direct=await WhatsAppConversation.find({agency:req.user.agency}).sort({updatedAt:-1}).limit(100).lean();
 res.json({conversations:[...leads.map(l=>({id:String(l._id),name:l.name,phone:l.phone,propertyName:l.propertyName,reference:l.reference,stage:l.stage,consent:l.consent,updatedAt:l.updatedAt})),...direct.map(c=>({id:'chat:'+c._id,name:c.name||c.phone,phone:c.phone,propertyName:'WhatsApp conversation',reference:c.phone,consent:!c.optedOut,updatedAt:c.updatedAt}))].sort((a,b)=>new Date(b.updatedAt)-new Date(a.updatedAt))});
});
router.get('/conversations/:id',async(req,res)=>{
 const lead=await ownedLead(req,req.params.id);if(!lead)return res.status(404).json({error:'Conversation not found.'});
 const messages=await WhatsAppMessage.find({agency:req.user.agency,...threadScope(lead)}).sort({at:-1}).limit(150).lean();
 const updates=lead._direct?[]:await AutomationEvent.find({agency:req.user.agency,lead:lead._id}).sort({createdAt:-1}).limit(50).lean();
 const inbound=await WhatsAppMessage.findOne({agency:req.user.agency,...threadScope(lead),direction:'inbound'}).sort({at:-1});
 const windowOpen=!!inbound&&Date.now()-new Date(inbound.at).getTime()<86400000;
 const connection=await WhatsAppConnection.findOne({agency:req.user.agency});
 const needsReview=messages.some(m=>m.direction==='outbound'&&['sending','unknown'].includes(m.status));
 res.json({lead:{id:String(lead._id),name:lead.name,reference:lead.reference,propertyName:lead.propertyName,consent:lead.consent,communicationPreference:lead.communicationPreference},needsReview,canSendTemplate:!needsReview&&lead.consent&&lead.communicationPreference!=='email'&&connection?.status==='connected'&&inboxRepliesEnabled(),canReply:!needsReview&&windowOpen&&lead.consent&&lead.communicationPreference!=='email'&&connection?.status==='connected'&&inboxRepliesEnabled(),repliesEnabled:inboxRepliesEnabled(),windowClosesAt:inbound?new Date(new Date(inbound.at).getTime()+86400000):null,connectionStatus:connection?.status||'not_connected',messages:[...messages.map(m=>({id:m._id,direction:m.direction,text:m.text,status:m.status,error:m.errorMessage||'',at:m.at})),...updates.filter(e=>e.payload?.communication_preference!=='email').map(e=>({id:String(e._id),direction:'outbound',text:e.eventType.replaceAll('_',' ')+': '+e.payload?.property_name,status:e.channels?.whatsapp?.deliveryStatus||e.channels?.whatsapp?.status||e.status,at:e.createdAt}))].sort((a,b)=>new Date(a.at)-new Date(b.at))});
});
router.post('/conversations/:id/send',limited,async(req,res)=>{
 const lead=await ownedLead(req,req.params.id);if(!lead)return res.status(404).json({error:'Conversation not found.'});
 let {text,requestId}=req.body;
 const templateInput=req.body.template;
 if(templateInput!==undefined&&(!/^[a-f0-9-]{36}$/i.test(requestId||'')||!templateInput||typeof templateInput!=='object'))return res.status(400).json({error:'Select a template and a valid send identifier.'});
 if(templateInput===undefined&&(typeof text!=='string'||!text.trim()||text.length>4096||!/^[a-f0-9-]{36}$/i.test(requestId||'')))return res.status(400).json({error:'Enter a message of 1–4096 characters.'});
 if(!lead.consent)return res.status(409).json({error:'This customer has not consented to messages, or has opted out.'});
 if(lead.communicationPreference==='email')return res.status(409).json({error:'This customer selected email updates. Their WhatsApp preference must be confirmed before replying here.'});
 if(templateInput===undefined){
 const latest=await WhatsAppMessage.findOne({agency:req.user.agency,...threadScope(lead),direction:'inbound'}).sort({at:-1});
 if(!latest||Date.now()-latest.at.getTime()>=86400000)return res.status(409).json({error:'The 24-hour reply window is closed. Send an approved inquiry or follow-up template instead.'});
 }
 const settings=automationConfig(),to=phoneDigits(lead.phone);
 if(settings.mode==='test'&&to!==phoneDigits(settings.testPhone))return res.status(409).json({error:'Only the configured test phone can receive messages in test mode.'});
 const account=await connectedAccount(req.user.agency,{forReply:true});if(!account)return res.status(503).json({error:'WhatsApp inbox replies are paused.'});
 const selected=templateInput===undefined?null:await approvedTemplate(account,templateInput);
 if(selected)text=selected.text;
 const id=hash(String(req.user.agency)+':'+requestId);
 const previous=await WhatsAppMessage.findById(id);if(previous){if(String(previous.conversation||previous.lead)!==String(lead._id)||previous.text!==text.trim())return res.status(409).json({error:'This send identifier was already used for a different message.'});return res.json({status:previous.status,id});}
 const lock=threadLease(lead);
 const lease=await lock.model.updateOne({_id:lead._id,agency:req.user.agency,[lock.field]:{$exists:false}},{$set:{[lock.field]:id}});
 if(!lease.matchedCount)return res.status(409).json({error:'A message is sending or needs review. Wait for its delivery update before sending again.'});
 try{await WhatsAppMessage.create({_id:id,agency:req.user.agency,...threadScope(lead),direction:'outbound',text:text.trim(),status:'sending',at:new Date()});}catch(e){await lock.model.updateOne({_id:lead._id,[lock.field]:id},{$unset:{[lock.field]:1}});if(e.code===11000)return res.status(409).json({error:'This send is already in progress.'});throw e;}
 let result;
 try{const data=await graph(account.connection.phoneNumberId+'/messages',{token:account.token,body:clientMessageBody({messaging_product:'whatsapp',to,...(selected?{type:'template',template:selected.template}:{type:'text',text:{body:text.trim(),preview_url:false}}),biz_opaque_callback_data:'inbox:'+id},account.connection)});const providerId=data.messages?.[0]?.id;if(!providerId)throw Object.assign(Error('No message identifier returned. Review before resending.'),{uncertain:true});result={status:'accepted',providerId};}
 catch(e){result={status:e.uncertain?'unknown':'failed',errorMessage:e.message,errorCode:e.metaCode};if(e.metaCode===190)await WhatsAppConnection.updateOne({agency:req.user.agency},{$set:{status:'reconnect_required',lastError:'Meta authorization expired. Reconnect WhatsApp.'}});}
 await WhatsAppMessage.updateOne({_id:id,status:'sending'},{$set:result});if(result.status!=='unknown')await lock.model.updateOne({_id:lead._id,[lock.field]:id},{$unset:{[lock.field]:1}});res.json({id,...result});
});
export default router;
