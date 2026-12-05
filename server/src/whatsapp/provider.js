import {randomBytes,createCipheriv,createDecipheriv,createHash} from 'node:crypto';
import {WhatsAppConnection} from './models.js';
import {templates} from '../automation/contract.js';
export const clientMessagingEnabled=()=>process.env.WHATSAPP_CLIENT_CONNECTIONS_ENABLED==='true';
export const inboxRepliesEnabled=()=>process.env.WHATSAPP_INBOX_REPLIES_ENABLED==='true'||clientMessagingEnabled();
// Signup and inbound testing must not switch the existing automation sender.
export const clientConnectionsEnabled=()=>process.env.WHATSAPP_CLIENT_SIGNUP_ENABLED==='true'||inboxRepliesEnabled();
export function platformConfig(){
 const appId=process.env.WHATSAPP_PLATFORM_APP_ID||'',configId=process.env.WHATSAPP_SIGNUP_CONFIG_ID||'';
 const version=/^v\d+\.\d+$/.test(process.env.META_GRAPH_API_VERSION||'')?process.env.META_GRAPH_API_VERSION:'v27.0';
 return {appId,configId,version,messagingEnabled:clientMessagingEnabled(),inboxRepliesEnabled:inboxRepliesEnabled(),ready:process.env.WHATSAPP_PLATFORM_VERIFIED==='true'&&clientConnectionsEnabled()&&/^\d+$/.test(appId)&&/^\d+$/.test(configId)&&(process.env.WHATSAPP_WEBHOOK_APP_SECRET||'').length>=16&&(process.env.WHATSAPP_WEBHOOK_VERIFY_TOKEN||'').length>=32&&/^[a-f0-9]{64}$/i.test(process.env.WHATSAPP_CREDENTIAL_KEY||'')};
}
function key(){const value=process.env.WHATSAPP_CREDENTIAL_KEY||'';if(!/^[a-f0-9]{64}$/i.test(value))throw Object.assign(Error('WhatsApp platform encryption is not configured.'),{status:503});return Buffer.from(value,'hex');}
export function encryptToken(token,agency){const iv=randomBytes(12),cipher=createCipheriv('aes-256-gcm',key(),iv);cipher.setAAD(Buffer.from(String(agency)));return [iv.toString('hex'),cipher.update(token,'utf8','hex')+cipher.final('hex'),cipher.getAuthTag().toString('hex')].join('.');}
export function decryptToken(value,agency){const [iv,data,tag]=String(value).split('.');const decipher=createDecipheriv('aes-256-gcm',key(),Buffer.from(iv,'hex'));decipher.setAAD(Buffer.from(String(agency)));decipher.setAuthTag(Buffer.from(tag,'hex'));return decipher.update(data,'hex','utf8')+decipher.final('utf8');}
export const hash=(value)=>createHash('sha256').update(value).digest('hex');
export function clientMessageBody(payload,connection){
 if(!/^\d{6,30}$/.test(connection?.wabaId||''))throw Object.assign(Error('The connected Messaging account ID is missing. Review this agency connection.'),{status:409});
 // Never inherit the platform demo sender's account when using a client's token.
 return {...payload,messaging_account_id:connection.wabaId};
}
export async function graph(path,{token,body,fetcher=fetch,query={}}={}){
 const url=new URL('https://graph.facebook.com/'+platformConfig().version+'/'+path);
 for(const [name,value]of Object.entries(query))url.searchParams.set(name,value);
 let response;try{response=await fetcher(url,{method:body===undefined?'GET':'POST',redirect:'error',headers:{...(token?{Authorization:'Bearer '+token}:{}),'Content-Type':'application/json'},...(body===undefined?{}:{body:JSON.stringify(body)}),signal:AbortSignal.timeout(15000)});}catch{throw Object.assign(Error('Meta response is uncertain. Review before sending again.'),{status:502,uncertain:true});}
 const data=await response.json().catch(()=>({}));
 if(!response.ok)throw Object.assign(Error(data.error?.code===190?'WhatsApp authorization expired. Reconnect this number.':'Meta rejected this request. Check the account, permissions and payment setup.'),{status:502,metaCode:data.error?.code,uncertain:response.status>=500});
 return data;
}
export function publicConnection(c){return c?{status:c.status,phoneNumberId:c.phoneNumberId||'',displayPhone:c.displayPhone||'',businessName:c.businessName||'',wabaId:c.wabaId||'',templates:c.templates||[],language:c.language||'',connectedAt:c.connectedAt,lastWebhookAt:c.lastWebhookAt,tokenExpiresAt:c.tokenExpiresAt,error:c.lastError||''}:{status:'not_connected'};}
export async function verifyAssets(token,wabaId,phoneId){
 if(!/^\d{6,30}$/.test(wabaId)||!/^\d{6,30}$/.test(phoneId))throw Object.assign(Error('Meta did not return a valid business account and phone number.'),{status:400});
 const numbers=await graph(wabaId+'/phone_numbers',{token,query:{fields:'id,display_phone_number,verified_name,status,platform_type',limit:'100'}});
 const number=numbers.data?.find(n=>n.id===phoneId);if(!number)throw Object.assign(Error('This phone is not authorized under the selected WhatsApp account.'),{status:403});
 const language=process.env.N8N_TEMPLATE_LANGUAGE||'en';
 const result=await graph(wabaId+'/message_templates',{token,query:{fields:'name,status,language,parameter_format,components',limit:'100'}});
 return {number,language,templates:(result.data||[]).filter(t=>t.status==='APPROVED'&&t.language===language&&compatibleTemplate(t)).map(t=>t.name)};
}
export function compatibleTemplate(t){
 const count={[templates.new_inquiry]:4,[templates.site_visit_scheduled]:8,[templates.follow_up]:4}[t.name];
 if(!count||t.parameter_format==='NAMED')return false;
 const body=t.components?.find(c=>c.type==='BODY')?.text||'';
 const vars=new Set([...body.matchAll(/\{\{\s*(\d+)\s*\}\}/g)].map(m=>Number(m[1])));
 return vars.size===count&&Array.from({length:count},(_,i)=>i+1).every(n=>vars.has(n))&&!t.components.some(c=>c.type==='HEADER'&&(c.format!=='TEXT'||/\{\{/.test(c.text||''))||c.type==='BUTTONS'&&(c.buttons||[]).some(b=>/\{\{/.test(b.url||'')||b.type==='COPY_CODE'));
}
export async function connectedAccount(agency,{forSending=true,forReply=false}={}){
 if(!(forReply?inboxRepliesEnabled():forSending?clientMessagingEnabled():clientConnectionsEnabled()))return null;
 const c=await WhatsAppConnection.findOne({agency,status:'connected'}).select('+token');
 if(!c)throw Object.assign(Error('Connect this agency’s WhatsApp account before sending.'),{status:409});
 return {connection:c,token:decryptToken(c.token,agency)};
}

export async function inspectWebhookSubscription(agency){
 const account=await connectedAccount(agency,{forSending:false});
 if(!account)throw Object.assign(Error('Client connections are disabled.'),{status:503});
 const appId=platformConfig().appId;
 if(!/^\d+$/.test(appId))throw Object.assign(Error('Platform app ID is missing.'),{status:503});
 const result=await graph(account.connection.wabaId+'/subscribed_apps',{token:account.token,query:{limit:'100'}});
 if(!Array.isArray(result.data))throw Object.assign(Error('Invalid subscription response.'),{status:502});
 const current=result.data.find(a=>String(a?.whatsapp_business_api_data?.id||a?.id||'')===appId);
 // A paginated response cannot prove absence. Never return other apps or raw paging URLs.
 return {subscribed:current?true:result.paging?.next?null:false,callbackOverride:!!current?.override_callback_uri,lastWebhookAt:account.connection.lastWebhookAt||null};
}
