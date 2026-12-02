import test,{mock,afterEach} from 'node:test';
import assert from 'node:assert/strict';
import {dispatchOne} from '../src/automation/outbox.js';
import {AutomationEvent,Lead} from '../src/models/index.js';
import {WhatsAppConnection} from '../src/whatsapp/models.js';
import {encryptToken} from '../src/whatsapp/provider.js';
import {automationConfig,eventSnapshot} from '../src/automation/contract.js';
const original={enabled:process.env.WHATSAPP_CLIENT_CONNECTIONS_ENABLED,key:process.env.WHATSAPP_CREDENTIAL_KEY};
afterEach(()=>{mock.restoreAll();for(const [name,value]of [['WHATSAPP_CLIENT_CONNECTIONS_ENABLED',original.enabled],['WHATSAPP_CREDENTIAL_KEY',original.key]])value===undefined?delete process.env[name]:process.env[name]=value;});
const lead={_id:'lead',name:'Buyer',phone:'+919999999999',email:'buyer@example.test',reference:'UH-1234ABCD',propertyName:'Test property',consent:true,communicationPreference:'both',stage:'New'};
const settings=automationConfig({AUTOMATION_ENABLED:'true',N8N_WEBHOOK_URL:'https://engine.example/webhook/events',N8N_WEBHOOK_SECRET:'s'.repeat(40),N8N_TEMPLATE_LANGUAGE:'en',AUTOMATION_TEST_PHONE:lead.phone,AUTOMATION_TEST_EMAIL:lead.email});
function fixture({connected=true,approved=true}={}){
 process.env.WHATSAPP_CLIENT_CONNECTIONS_ENABLED='true';process.env.WHATSAPP_CREDENTIAL_KEY='a'.repeat(64);
 const event={_id:'event',agency:'agency-a',lead:'lead',eventType:'new_inquiry',payload:eventSnapshot({_id:'agency-a',brand:'Client',email:'owner@example.test'},lead,'new_inquiry')};
 const updates=[];
 mock.method(AutomationEvent,'findOneAndUpdate',async()=>event);
 mock.method(AutomationEvent,'updateOne',async(q,u)=>{updates.push(u);return {matchedCount:1};});
 mock.method(Lead,'findById',async()=>lead);mock.method(Lead,'updateOne',async()=>({matchedCount:1}));
 mock.method(WhatsAppConnection,'findOne',q=>{assert.equal(q.agency,'agency-a');return {select:async()=>connected?{phoneNumberId:'123456789',templates:approved?['real_estate_inquiry_received']:[],token:encryptToken('private-client-token','agency-a')}:null};});
 return {event,updates};
}
const emails={customer_email:{status:'accepted',provider_id:'email-c'},owner_email:{status:'accepted',provider_id:'email-o'},whatsapp:{status:'skipped'}};
test('client WhatsApp sends through the correct agency and n8n never receives the token or a duplicate WhatsApp payload',async()=>{
 const {updates}=fixture();let meta=0,engine=0;
 await dispatchOne('event',{settings,fetcher:async(url,options)=>{
  const target=new URL(url),body=JSON.parse(options.body);
  assert(!options.body.includes('private-client-token'));
  if(target.hostname==='graph.facebook.com'){meta++;assert.equal(options.headers.Authorization,'Bearer private-client-token');assert(updates.some(u=>u.$set?.whatsappDirect));return new Response(JSON.stringify({messages:[{id:'wamid.client'}]}));}
  engine++;assert.equal(body.whatsapp,null);return new Response(JSON.stringify({event_id:'event',channels:emails}));
 }});
 assert.equal(meta,1);assert.equal(engine,1);
 const completion=updates.find(u=>u.$set?.completedAt).$set;
 assert.equal(completion.status,'accepted');assert.equal(completion['channels.whatsapp.providerId'],'wamid.client');
});
test('a missing connection cannot fall back to the platform owner’s WhatsApp sender, while email can continue',async()=>{
 const {updates}=fixture({connected:false});
 await dispatchOne('event',{settings,fetcher:async(url,o)=>{assert.equal(new URL(url).hostname,'engine.example');assert.equal(JSON.parse(o.body).whatsapp,null);return new Response(JSON.stringify({event_id:'event',channels:emails}));}});
 assert.equal(updates.find(u=>u.$set?.completedAt).$set.status,'unknown');
});
test('an accepted WhatsApp send plus failed emails stays uncertain and cannot become a retryable failed event',async()=>{
 const {updates}=fixture();
 await dispatchOne('event',{settings,fetcher:async(url)=>new URL(url).hostname==='graph.facebook.com'?new Response(JSON.stringify({messages:[{id:'wamid.accepted'}]})):new Response(JSON.stringify({event_id:'event',channels:{customer_email:{status:'failed'},owner_email:{status:'failed'}}}))});
 assert.equal(updates.find(u=>u.$set?.completedAt).$set.status,'unknown');
});
test('unapproved client templates never make a provider send',async()=>{
 fixture({approved:false});let calls=0;
 await dispatchOne('event',{settings,fetcher:async(url)=>{calls++;assert.equal(new URL(url).hostname,'engine.example');return new Response(JSON.stringify({event_id:'event',channels:emails}));}});
 assert.equal(calls,1);
});
