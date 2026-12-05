import test,{mock,afterEach} from 'node:test';
import assert from 'node:assert/strict';
import {once} from 'node:events';
import mongoose from 'mongoose';
import jwt from 'jsonwebtoken';
import {createApp} from '../src/app.js';
import {User,Lead} from '../src/models/index.js';
import {WhatsAppConnection,WhatsAppMessage,WhatsAppConversation} from '../src/whatsapp/models.js';
import {recordDirectMessage} from '../src/whatsapp/inbound.js';
import {encryptToken,decryptToken,publicConnection,graph,compatibleTemplate,platformConfig,connectedAccount,inspectWebhookSubscription,inboxRepliesEnabled} from '../src/whatsapp/provider.js';
const originalKey=process.env.WHATSAPP_CREDENTIAL_KEY;
const originalEnabled=process.env.WHATSAPP_CLIENT_CONNECTIONS_ENABLED,originalPhone=process.env.AUTOMATION_TEST_PHONE;
const platformEnv=['WHATSAPP_PLATFORM_VERIFIED','WHATSAPP_PLATFORM_APP_ID','WHATSAPP_SIGNUP_CONFIG_ID','WHATSAPP_WEBHOOK_APP_SECRET','WHATSAPP_WEBHOOK_VERIFY_TOKEN','WHATSAPP_CLIENT_SIGNUP_ENABLED','WHATSAPP_INBOX_REPLIES_ENABLED'];
const originalPlatform=platformEnv.map(k=>process.env[k]);
afterEach(()=>{mock.restoreAll();if(originalKey===undefined)delete process.env.WHATSAPP_CREDENTIAL_KEY;else process.env.WHATSAPP_CREDENTIAL_KEY=originalKey;for(const [key,value]of [['WHATSAPP_CLIENT_CONNECTIONS_ENABLED',originalEnabled],['AUTOMATION_TEST_PHONE',originalPhone],...platformEnv.map((k,i)=>[k,originalPlatform[i]])])value===undefined?delete process.env[key]:process.env[key]=value;});

test('client credentials are encrypted, agency-bound, and tamper-evident',()=>{
 process.env.WHATSAPP_CREDENTIAL_KEY='a'.repeat(64);
 const encrypted=encryptToken('private-Meta-token','agency-a');
 assert(!encrypted.includes('private-Meta-token'));
 assert.equal(decryptToken(encrypted,'agency-a'),'private-Meta-token');
 assert.throws(()=>decryptToken(encrypted,'agency-b'));
 const parts=encrypted.split('.');parts[2]='0'.repeat(32);assert.throws(()=>decryptToken(parts.join('.'),'agency-a'));
 delete process.env.WHATSAPP_CREDENTIAL_KEY;assert.throws(()=>encryptToken('token','agency-a'),/not configured/);
});
test('public connection state never exposes credentials, nonce or app secret',()=>{
 const state=publicConnection({status:'connected',token:'private-token',signupNonce:'private-nonce',phoneNumberId:'123'});
 assert(!JSON.stringify(state).includes('private'));
 assert(!JSON.stringify(platformConfig()).includes(process.env.WHATSAPP_WEBHOOK_APP_SECRET||'this-is-not-a-secret'));
});

test('inbox reply control is independent of automation and preserves the global switch',async()=>{
 process.env.WHATSAPP_CLIENT_CONNECTIONS_ENABLED='false';
 delete process.env.WHATSAPP_INBOX_REPLIES_ENABLED;
 mock.method(WhatsAppConnection,'findOne',()=>assert.fail('Paused replies must not read a token'));
 assert.equal(inboxRepliesEnabled(),false);
 assert.equal(await connectedAccount('agency-a',{forReply:true}),null);
 process.env.WHATSAPP_INBOX_REPLIES_ENABLED='true';
 assert.equal(inboxRepliesEnabled(),true);
 assert.equal(platformConfig().messagingEnabled,false);
 assert.equal(await connectedAccount('agency-a'),null);
 process.env.WHATSAPP_INBOX_REPLIES_ENABLED='false';
 process.env.WHATSAPP_CLIENT_CONNECTIONS_ENABLED='true';
 assert.equal(inboxRepliesEnabled(),true);
});

test('signup-only activation allows account inspection but blocks sending credentials',async()=>{
 process.env.WHATSAPP_CLIENT_SIGNUP_ENABLED='true';
 process.env.WHATSAPP_CLIENT_CONNECTIONS_ENABLED='false';
 process.env.WHATSAPP_PLATFORM_VERIFIED='true';
 process.env.WHATSAPP_PLATFORM_APP_ID='123456789';process.env.WHATSAPP_SIGNUP_CONFIG_ID='987654321';
 process.env.WHATSAPP_WEBHOOK_APP_SECRET='s'.repeat(32);process.env.WHATSAPP_WEBHOOK_VERIFY_TOKEN='v'.repeat(40);
 process.env.WHATSAPP_CREDENTIAL_KEY='a'.repeat(64);
 assert.equal(platformConfig().ready,true);assert.equal(platformConfig().messagingEnabled,false);
 mock.method(WhatsAppConnection,'findOne',()=>assert.fail('Signup-only mode cannot read credentials for sending'));
 assert.equal(await connectedAccount('agency-a'),null);
 mock.restoreAll();
 mock.method(WhatsAppConnection,'findOne',q=>{assert.equal(q.agency,'agency-a');return {select:async()=>({token:encryptToken('client-token','agency-a')})}});
 assert.equal((await connectedAccount('agency-a',{forSending:false})).token,'client-token');
 process.env.WHATSAPP_PLATFORM_VERIFIED='false';assert.equal(platformConfig().ready,false);
});
test('Meta errors and timeouts cannot expose raw tokens or allow automatic uncertain retries',async()=>{
 await assert.rejects(()=>graph('123/messages',{token:'private-token',fetcher:async()=>new Response(JSON.stringify({error:{code:190,message:'private-token'}}),{status:401})}),e=>e.metaCode===190&&!e.message.includes('private-token'));
 await assert.rejects(()=>graph('123/messages',{fetcher:async()=>{throw Error('private-token')}}),e=>e.uncertain&&!e.message.includes('private-token'));
});
test('incompatible template parameters and required media cannot be treated as ready',()=>{
 const template={name:'real_estate_inquiry_received',parameter_format:'POSITIONAL',components:[{type:'BODY',text:'Hello {{1}} {{2}} {{3}} {{4}}'}]};
 assert(compatibleTemplate(template));assert(!compatibleTemplate({...template,parameter_format:'NAMED'}));
 assert(!compatibleTemplate({...template,components:[...template.components,{type:'HEADER',format:'IMAGE'}]}));
 assert(!compatibleTemplate({...template,components:[{type:'BODY',text:'{{1}} {{3}} {{4}} {{5}}'}]}));
});

async function session(role,work){
 const previous=mongoose.connection.readyState;mongoose.connection.readyState=1;
 mock.method(jwt,'verify',()=>({sub:'staff'}));mock.method(User,'findById',async()=>({_id:'staff',role,agency:role==='buyer'?null:'a'.repeat(24)}));
 const server=createApp({serveClient:false}).listen(0,'127.0.0.1');await once(server,'listening');
 const base='http://127.0.0.1:'+server.address().port+'/api/whatsapp';
 const headers={Cookie:'unityhome_session=test','Content-Type':'application/json'};
 try{await work(base,headers)}finally{server.closeAllConnections();await new Promise(r=>server.close(r));mongoose.connection.readyState=previous;}
}
test('buyers cannot access client inboxes or connection settings',async()=>{
 await session('buyer',async(base,headers)=>{assert.equal((await fetch(base+'/connection',{headers})).status,403);assert.equal((await fetch(base+'/conversations',{headers})).status,403)});
});
test('agents cannot access connection credentials and cannot read another agency lead',async()=>{
 let query;
 mock.method(Lead,'findOne',async q=>{query=q;return null});
 await session('agent',async(base,headers)=>{
  assert.equal((await fetch(base+'/connection',{headers})).status,403);
  assert.equal((await fetch(base+'/connection/check-webhook',{method:'POST',headers,body:'{}'})).status,403);
  assert.equal((await fetch(base+'/conversations/'+'b'.repeat(24),{headers})).status,404);
  assert.equal(String(query.agency),'a'.repeat(24));assert(query.$or);
 });
});
test('an expired free-text window is rejected before any provider call or credential read',async()=>{
 mock.method(Lead,'findOne',async()=>({_id:'lead',consent:true,phone:'+919999999999'}));
 mock.method(WhatsAppMessage,'findOne',()=>({sort:async()=>({at:new Date(Date.now()-90000000)})}));
 mock.method(WhatsAppConnection,'findOne',()=>assert.fail('Do not read credentials outside the reply window'));
 await session('owner',async(base,headers)=>{
  const r=await fetch(base+'/conversations/'+'b'.repeat(24)+'/send',{method:'POST',headers,body:JSON.stringify({text:'hello',requestId:'11111111-1111-1111-1111-111111111111'})});
  assert.equal(r.status,409);assert.match((await r.json()).error,/24-hour/);
 });
});
test('customer opt-out blocks replies before provider sends',async()=>{
 mock.method(Lead,'findOne',async()=>({_id:'lead',consent:false}));
 mock.method(WhatsAppMessage,'findOne',()=>assert.fail());
 await session('owner',async(base,headers)=>{
  const r=await fetch(base+'/conversations/'+'b'.repeat(24)+'/send',{method:'POST',headers,body:JSON.stringify({text:'hello',requestId:'11111111-1111-1111-1111-111111111111'})});assert.equal(r.status,409);
 });
});
test('a held conversation send lease prevents a second send before a provider call',async()=>{
 process.env.WHATSAPP_CREDENTIAL_KEY='a'.repeat(64);process.env.WHATSAPP_CLIENT_CONNECTIONS_ENABLED='true';process.env.AUTOMATION_TEST_PHONE='+919999999999';
 mock.method(Lead,'findOne',async()=>({_id:'b'.repeat(24),consent:true,phone:'+919999999999'}));
 mock.method(WhatsAppMessage,'findOne',()=>({sort:async()=>({at:new Date()})}));
 mock.method(WhatsAppMessage,'findById',async()=>null);
 mock.method(WhatsAppConnection,'findOne',()=>({select:async()=>({token:encryptToken('private-token','a'.repeat(24))})}));
 mock.method(Lead,'updateOne',async()=>({matchedCount:0}));
 mock.method(WhatsAppMessage,'create',()=>assert.fail('A second send must not be created'));
 await session('owner',async(base,headers)=>{
  const r=await fetch(base+'/conversations/'+'b'.repeat(24)+'/send',{method:'POST',headers,body:JSON.stringify({text:'hello',requestId:'11111111-1111-1111-1111-111111111111'})});assert.equal(r.status,409);assert.match((await r.json()).error,/message is sending/);
 });
});

test('an inbox reply sends with the authorized agency Messaging account and no credential leak',async()=>{
 process.env.WHATSAPP_CREDENTIAL_KEY='a'.repeat(64);process.env.WHATSAPP_CLIENT_CONNECTIONS_ENABLED='false';process.env.WHATSAPP_INBOX_REPLIES_ENABLED='true';process.env.AUTOMATION_TEST_PHONE='+919999999999';
 mock.method(Lead,'findOne',async()=>({_id:'b'.repeat(24),consent:true,phone:'+919999999999'}));
 mock.method(WhatsAppMessage,'findOne',()=>({sort:async()=>({at:new Date()})}));
 mock.method(WhatsAppMessage,'findById',async()=>null);
 mock.method(WhatsAppConnection,'findOne',()=>({select:async()=>({wabaId:'987654321',phoneNumberId:'123456789',token:encryptToken('private-client-token','a'.repeat(24))})}));
 mock.method(Lead,'updateOne',async()=>({matchedCount:1}));mock.method(WhatsAppMessage,'create',async()=>({}));mock.method(WhatsAppMessage,'updateOne',async()=>({}));
 const originalFetch=globalThis.fetch;let sends=0;
 mock.method(globalThis,'fetch',async(url,options)=>{
  if(new URL(url).hostname!=='graph.facebook.com')return originalFetch(url,options);
  sends++;const body=JSON.parse(options.body);assert.equal(body.messaging_account_id,'987654321');assert.equal(body.text.body,'Hello');assert.equal(options.headers.Authorization,'Bearer private-client-token');
  return new Response(JSON.stringify({messages:[{id:'wamid.reply'}]}));
 });
 await session('owner',async(base,headers)=>{
  const response=await fetch(base+'/conversations/'+'b'.repeat(24)+'/send',{method:'POST',headers,body:JSON.stringify({text:'Hello',requestId:'11111111-1111-1111-1111-111111111111'})});
  assert.equal(response.status,200);const text=await response.text();assert.equal(JSON.parse(text).status,'accepted');assert(!text.includes('private-client-token'));
 });assert.equal(sends,1);
});
test('email-only contact preferences cannot be bypassed through the inbox',async()=>{
 mock.method(Lead,'findOne',async()=>({_id:'lead',consent:true,communicationPreference:'email'}));
 mock.method(WhatsAppMessage,'findOne',()=>assert.fail());
 await session('owner',async(base,headers)=>{
  const r=await fetch(base+'/conversations/'+'b'.repeat(24)+'/send',{method:'POST',headers,body:JSON.stringify({text:'hello',requestId:'11111111-1111-1111-1111-111111111111'})});assert.equal(r.status,409);assert.match((await r.json()).error,/email updates/);
 });
});
test('new chats on a dedicated agency number are stored once without creating a fake website customer',async()=>{
 const updates=[];
 mock.method(WhatsAppConversation,'updateOne',async(q,u)=>{updates.push({q,u});return {modifiedCount:1};});
 mock.method(WhatsAppMessage,'updateOne',async(q,u)=>{updates.push({q,u});return {modifiedCount:1};});
 const body={id:'wamid.new',phone:'919999999999',text:'Hello',timestamp:String(Math.floor(Date.now()/1000)),name:'New contact'};
 await recordDirectMessage(body,'agency-a');await recordDirectMessage(body,'agency-a');
 assert.equal(updates[1].q._id,updates[3].q._id);assert.equal(updates[1].u.$setOnInsert.agency,'agency-a');
 assert(!updates[1].u.$setOnInsert.lead);assert(updates[1].u.$setOnInsert.conversation);
});
test('a direct-chat STOP blocks that agency conversation and not another agency',async()=>{
 let update;
 mock.method(WhatsAppConversation,'updateOne',async(q,u)=>{update={q,u}});mock.method(WhatsAppMessage,'updateOne',async()=>{});
 await recordDirectMessage({id:'wamid.stop',phone:'919999999999',text:'STOP',timestamp:'1700000000'},'agency-a');
 assert.equal(update.q.agency,'agency-a');assert.equal(update.u.$set.optedOut,true);
});
test('direct conversation IDs cannot be used to read a different agency conversation',async()=>{
 mock.method(WhatsAppConversation,'findOne',async q=>{assert.equal(String(q.agency),'a'.repeat(24));return null;});
 await session('owner',async(base,headers)=>{assert.equal((await fetch(base+'/conversations/chat:'+'b'.repeat(64),{headers})).status,404)});
});
function activatePlatform(){
 process.env.WHATSAPP_CLIENT_CONNECTIONS_ENABLED='true';process.env.WHATSAPP_CREDENTIAL_KEY='a'.repeat(64);
 for(const [key,value]of platformEnv.map((k,i)=>[k,['true','123456789','987654321','s'.repeat(32),'v'.repeat(40),'false','false'][i]]))process.env[key]=value;
}

test('webhook subscription check is read-only, agency-scoped and never returns tokens or other apps',async()=>{
 activatePlatform();process.env.WHATSAPP_CLIENT_SIGNUP_ENABLED='true';process.env.WHATSAPP_CLIENT_CONNECTIONS_ENABLED='false';
 mock.method(WhatsAppConnection,'findOne',q=>{assert.equal(q.agency,'agency-a');return {select:async()=>({wabaId:'987654321',token:encryptToken('private-client-token','agency-a')})}});
 let response={data:[{whatsapp_business_api_data:{id:'123456789',name:'private app'},override_callback_uri:'https://private.example/secret'}]};
 mock.method(globalThis,'fetch',async(url,options)=>{assert.equal(new URL(url).pathname,'/v27.0/987654321/subscribed_apps');assert.equal(options.method,'GET');assert.equal(options.headers.Authorization,'Bearer private-client-token');return new Response(JSON.stringify(response))});
 const found=await inspectWebhookSubscription('agency-a');assert.equal(found.subscribed,true);assert.equal(found.callbackOverride,true);assert(!JSON.stringify(found).includes('private'));
 response={data:[{whatsapp_business_api_data:{id:'222222222'}}]};assert.equal((await inspectWebhookSubscription('agency-a')).subscribed,false);
 response={data:[],paging:{next:'https://graph.facebook.com/?access_token=private'}};const incomplete=await inspectWebhookSubscription('agency-a');assert.equal(incomplete.subscribed,null);assert(!JSON.stringify(incomplete).includes('private'));
 response={};await assert.rejects(()=>inspectWebhookSubscription('agency-a'),/Invalid subscription response/);
});

test('owner subscription check returns only a safe Meta error code on failure',async()=>{
 activatePlatform();mock.method(WhatsAppConnection,'findOne',()=>({select:async()=>({wabaId:'987654321',token:encryptToken('private-client-token','a'.repeat(24))})}));
 const originalFetch=globalThis.fetch;
 mock.method(globalThis,'fetch',async(url,options)=>new URL(url).hostname==='graph.facebook.com'?new Response(JSON.stringify({error:{code:200,message:'private raw token'}}),{status:403}):originalFetch(url,options));
 await session('owner',async(base,headers)=>{const response=await fetch(base+'/connection/check-webhook',{method:'POST',headers,body:'{}'});assert.equal(response.status,502);const text=await response.text();assert.match(text,/Meta code 200/);assert(!text.includes('private'));});
});

test('signup reports the failed Meta exchange step without exposing provider secrets',async()=>{
 activatePlatform();mock.method(WhatsAppConnection,'findOneAndUpdate',async()=>({agency:'a'.repeat(24)}));
 const originalFetch=globalThis.fetch;
 mock.method(globalThis,'fetch',async(url,options)=>new URL(url).hostname==='graph.facebook.com'?new Response(JSON.stringify({error:{code:190,message:'private-token-and-code'}}),{status:401}):originalFetch(url,options));
 await session('owner',async(base,headers)=>{
  const response=await fetch(base+'/signup/finish',{method:'POST',headers,body:JSON.stringify({nonce:'n'.repeat(64),code:'private-code'})});
  assert.equal(response.status,502);const body=await response.json();assert.equal(body.stage,'token_exchange');assert.equal(body.metaCode,190);
  assert.match(body.error,/Meta code 190/);assert(!JSON.stringify(body).includes('private'));
 });
});

test('signup database errors identify the save step without exposing raw error details',async()=>{
 activatePlatform();let writes=0;
 mock.method(WhatsAppConnection,'findOneAndUpdate',async()=>{if(++writes===1)return {};throw Error('private database connection and token')});
 mock.method(WhatsAppConnection,'exists',async()=>false);
 const originalFetch=globalThis.fetch;
 mock.method(globalThis,'fetch',async(url,options)=>{
  const parsed=new URL(url);if(parsed.hostname!=='graph.facebook.com')return originalFetch(url,options);
  if(parsed.pathname.endsWith('/oauth/access_token'))return new Response(JSON.stringify({access_token:'t'.repeat(64)}));
  if(parsed.pathname.endsWith('/phone_numbers'))return new Response(JSON.stringify({data:[{id:'123456789',status:'CONNECTED'}]}));
  if(parsed.pathname.endsWith('/message_templates'))return new Response(JSON.stringify({data:[]}));
  return new Response(JSON.stringify({success:true}));
 });
 await session('owner',async(base,headers)=>{
  const response=await fetch(base+'/signup/finish',{method:'POST',headers,body:JSON.stringify({nonce:'n'.repeat(64),code:'private-code',wabaId:'987654321',phoneNumberId:'123456789'})});
  assert.equal(response.status,500);const body=await response.json();assert.equal(body.stage,'save_connection');assert(!JSON.stringify(body).includes('private'));
 });
});
test('signup exchanges the code privately, verifies ownership, subscribes the app and stores only agency-bound encrypted credentials',async()=>{
 activatePlatform();const token='private-token-'.repeat(10);let writes=0,metaCalls=0;
 mock.method(WhatsAppConnection,'findOneAndUpdate',async(q,u)=>{writes++;assert.equal(String(q.agency),'a'.repeat(24));if(writes===1){assert(q.signupNonce);return {agency:q.agency}}assert(q.signupAttemptId);assert(!u.$set.token.includes(token));return u.$set;});
 mock.method(WhatsAppConnection,'exists',async()=>false);
 const originalFetch=globalThis.fetch;
 mock.method(globalThis,'fetch',async(url,options)=>{
  const parsed=new URL(url);if(parsed.hostname!=='graph.facebook.com')return originalFetch(url,options);metaCalls++;
  if(parsed.pathname.endsWith('/oauth/access_token')){assert.equal(parsed.searchParams.get('code'),'private-code');return new Response(JSON.stringify({access_token:token,expires_in:3600}));}
  assert.equal(options.headers.Authorization,'Bearer '+token);
  if(parsed.pathname.endsWith('/phone_numbers'))return new Response(JSON.stringify({data:[{id:'123456789',status:'CONNECTED',display_phone_number:'+1 202 555 0100',verified_name:'Demo'}]}));
  if(parsed.pathname.endsWith('/message_templates'))return new Response(JSON.stringify({data:[['real_estate_inquiry_received',4],['real_estate_visit_confirmed',8],['real_estate_follow_up',4]].map(([name,n])=>({name,status:'APPROVED',language:process.env.N8N_TEMPLATE_LANGUAGE||'en',parameter_format:'POSITIONAL',components:[{type:'BODY',text:Array.from({length:n},(_,i)=>'{{'+(i+1)+'}}').join(' ')}]}))}));
  assert(parsed.pathname.endsWith('/subscribed_apps'));assert.equal(options.method,'POST');return new Response(JSON.stringify({success:true}));
 });
 await session('owner',async(base,headers)=>{
  const response=await fetch(base+'/signup/finish',{method:'POST',headers,body:JSON.stringify({nonce:'n'.repeat(64),code:'private-code',wabaId:'987654321',phoneNumberId:'123456789'})});
  assert.equal(response.status,200);const text=await response.text();assert(!text.includes(token));assert(!text.includes('signupNonce'));assert.equal(JSON.parse(text).connection.status,'connected');
 });assert.equal(metaCalls,4);assert.equal(writes,2);
});
test('an expired or consumed signup nonce cannot reach Meta or save credentials',async()=>{
 activatePlatform();mock.method(WhatsAppConnection,'findOneAndUpdate',async()=>null);
 await session('owner',async(base,headers)=>{const response=await fetch(base+'/signup/finish',{method:'POST',headers,body:JSON.stringify({nonce:'n'.repeat(64),code:'private-code',wabaId:'987654321',phoneNumberId:'123456789'})});assert.equal(response.status,409)});
});
