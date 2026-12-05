import test,{mock} from 'node:test';
import assert from 'node:assert/strict';
import express from 'express';
import {once} from 'node:events';
import {createHmac} from 'node:crypto';
import {createWhatsAppWebhook,webhookConfig} from '../src/automation/whatsapp-webhook.js';
import {createApp} from '../src/app.js';
import {WhatsAppConnection} from '../src/whatsapp/models.js';
const agency='a'.repeat(24);
const settings={verifyToken:'v'.repeat(40),appSecret:'s'.repeat(32),accounts:[{agency,waba:'123456789',phone:'987654321'}]};
const payload=(waba='123456789',phone='987654321')=>({object:'whatsapp_business_account',entry:[{id:waba,changes:[{field:'messages',value:{metadata:{phone_number_id:phone},statuses:[{id:'wamid.sent',status:'read',timestamp:'123'}],messages:[{id:'wamid.reply',from:'919999999999',context:{id:'wamid.sent'},text:{body:'UH-1234ABCD Help'},timestamp:'123'}]}}]}]});
async function run(deps,work){
 const app=express();app.use(express.json({verify(req,res,b){req.rawBody=Buffer.from(b)}}));
 app.use('/hook',createWhatsAppWebhook({settings:()=>settings,...deps}));
 app.use((e,req,res,next)=>res.status(503).json({error:'Unavailable'}));
 const server=app.listen(0,'127.0.0.1');await once(server,'listening');
 try{await work('http://127.0.0.1:'+server.address().port+'/hook')}finally{server.closeAllConnections();await new Promise(r=>server.close(r))}
}
function post(url,body,secret=settings.appSecret){
 const raw=typeof body==='string'?body:JSON.stringify(body);
 return fetch(url,{method:'POST',headers:{'Content-Type':'application/json','x-hub-signature-256':'sha256='+createHmac('sha256',secret).update(raw).digest('hex')},body:raw});
}
test('dedicated callback challenge works independently of a database or CRM',async()=>{
 await run({prepareDatabase:()=>assert.fail()},async url=>{
  const query='?hub.mode=subscribe&hub.challenge=1234&hub.verify_token=';
  const r=await fetch(url+query+settings.verifyToken);assert.equal(r.status,200);assert.equal(await r.text(),'1234');
  assert.equal((await fetch(url+query+'wrong')).status,403);
 });
});

test('signup-only callbacks accept signed incoming messages only for the connected agency',async()=>{
 const keys=['WHATSAPP_CLIENT_SIGNUP_ENABLED','WHATSAPP_CLIENT_CONNECTIONS_ENABLED'],old=keys.map(k=>process.env[k]);
 process.env.WHATSAPP_CLIENT_SIGNUP_ENABLED='true';process.env.WHATSAPP_CLIENT_CONNECTIONS_ENABLED='false';
 const replies=[];
 mock.method(WhatsAppConnection,'findOne',async q=>q.wabaId==='123456789'?{_id:'connection',agency}:null);
 mock.method(WhatsAppConnection,'updateOne',async()=>({matchedCount:1}));
 try{
  await run({settings:()=>({...settings,accounts:[]}),prepareDatabase:async()=>{},reply:async(body,id)=>{replies.push(id);return {matched:true}}},async url=>{
   const incoming=payload();delete incoming.entry[0].changes[0].value.statuses;
   assert.equal((await post(url,incoming)).status,200);
   incoming.entry[0].id='111111111';assert.equal((await post(url,incoming)).status,200);
  });
  assert.deepEqual(replies,[agency]);
 }finally{mock.restoreAll();keys.forEach((k,i)=>old[i]===undefined?delete process.env[k]:process.env[k]=old[i]);}
});
test('invalid signatures and unknown client accounts cannot access storage',async()=>{
 await run({prepareDatabase:()=>assert.fail(),statuses:()=>assert.fail(),reply:()=>assert.fail()},async url=>{
  assert.equal((await post(url,payload(),'wrong secret')).status,401);
  assert.equal((await post(url,payload('other-account'))).status,200);
  assert.equal((await post(url,payload('123456789','other-number'))).status,200);
 });
});
test('verified account mapping scopes both deliveries and replies to the intended agency',async()=>{
 const calls=[];
 await run({prepareDatabase:async()=>calls.push('db'),statuses:async(body,id)=>calls.push({kind:'status',body,id}),reply:async(body,id)=>calls.push({kind:'reply',body,id})},async url=>{
  assert.equal((await post(url,payload())).status,200);
 });
 assert.equal(calls[0],'db');assert.equal(calls.length,3);
 assert(calls.slice(1).every(c=>c.id===agency));
 assert.equal(calls[2].body.reference,'UH-1234ABCD');assert.equal(calls[2].body.reply_to,'wamid.sent');
});
test('storage failures request Meta retry rather than acknowledging data loss',async()=>{
 await run({reply:async()=>{},statuses:async()=>{throw Error('private database URI')}},async url=>{
  const r=await post(url,payload());assert.equal(r.status,503);assert(!String(await r.text()).includes('private'));
 });
});
test('ambiguous or malformed account mapping fails closed',()=>{
 const entry={agency_id:agency,waba_id:'123456789',phone_number_id:'987654321'};
 assert.equal(webhookConfig({WHATSAPP_WEBHOOK_ACCOUNTS:JSON.stringify([entry])}).accounts.length,1);
 assert.equal(webhookConfig({WHATSAPP_WEBHOOK_ACCOUNTS:JSON.stringify([entry,entry])}).accounts.length,0);
 assert.equal(webhookConfig({WHATSAPP_WEBHOOK_ACCOUNTS:'invalid'}).accounts.length,0);
});
test('real app captures signed bytes and skips database startup for challenge verification',async()=>{
 const keys=['WHATSAPP_WEBHOOK_VERIFY_TOKEN','WHATSAPP_WEBHOOK_APP_SECRET','WHATSAPP_WEBHOOK_ACCOUNTS'];
 const old=keys.map(k=>process.env[k]);
 process.env[keys[0]]=settings.verifyToken;process.env[keys[1]]=settings.appSecret;
 process.env[keys[2]]=JSON.stringify([{agency_id:agency,waba_id:'123456789',phone_number_id:'987654321'}]);
 let calls=0;
 const server=createApp({serveClient:false,prepareDatabase:async()=>calls++}).listen(0,'127.0.0.1');await once(server,'listening');
 const url='http://127.0.0.1:'+server.address().port+'/api/whatsapp/webhook';
 try{
  for(const suffix of ['', '/']){
   assert.equal((await fetch(url+suffix+'?hub.mode=subscribe&hub.challenge=hello&hub.verify_token='+settings.verifyToken)).status,200);
   assert.equal(calls,0);
   assert.equal((await post(url+suffix,{object:'whatsapp_business_account',entry:[]})).status,200);
   assert.equal(calls,0);
   assert.equal((await post(url+suffix,{object:'whatsapp_business_account',entry:[]},'wrong')).status,401);
  }
 }finally{server.closeAllConnections();await new Promise(r=>server.close(r));keys.forEach((k,i)=>old[i]===undefined?delete process.env[k]:process.env[k]=old[i]);}
});
