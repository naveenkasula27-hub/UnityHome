import test, {afterEach, mock} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {automationConfig, publicAutomationStatus, eventSnapshot, deliveryPayload, interpretReceipt, eligibleForEvent} from '../src/automation/contract.js';
import {dispatchOne} from '../src/automation/outbox.js';
import {AutomationEvent, Lead} from '../src/models/index.js';

const settings = automationConfig({AUTOMATION_ENABLED:'true', N8N_WEBHOOK_URL:'https://engine.example.test/webhook/unityhome-events',
 N8N_WEBHOOK_SECRET:'x'.repeat(40), N8N_TEMPLATE_LANGUAGE:'en', AUTOMATION_TEST_PHONE:'919999999999', AUTOMATION_TEST_EMAIL:'test@example.test'});
const agency={_id:'agency', brand:'UnityHome', email:'owner@example.test', phone:'+919888888888'};
const lead={_id:'lead', name:'Test Buyer', phone:'+91 99999 99999', email:'test@example.test', reference:'UH-TEST', propertyName:'Test Home',
 propertyContext:{locality:'Kokapet',city:'Hyderabad'}, consent:true, communicationPreference:'both', stage:'New',date:'2027-01-10',time:'11:00',assigned:'Test Advisor',visitStatus:'Confirmed'};
afterEach(()=>mock.restoreAll());

test('automation defaults paused and language is required rather than guessed',()=>{
 const defaults=automationConfig({});assert.equal(defaults.enabled,false);assert.equal(defaults.mode,'test');assert(defaults.missing.includes('Verified Meta template language code'));
 assert.equal(publicAutomationStatus(defaults).state,'paused');
 assert(!JSON.stringify(publicAutomationStatus(settings)).includes(settings.secret));
});
test('inquiry and follow-up map the four positional variables in order',()=>{
 for(const type of ['new_inquiry','follow_up']){
  const snapshot=eventSnapshot(agency,lead,type);
  assert.deepEqual(snapshot.body_variables,['Test Buyer','Test Home','UH-TEST','UnityHome']);
  const payload=deliveryPayload(snapshot,'event',settings);
  assert.equal(payload.whatsapp.type,'template');assert.equal(payload.whatsapp.template.language.code,'en');
  assert.equal(payload.whatsapp.template.components[0].parameters.length,4);
 }
});
test('visit template requires all eight ordered variables and an advisor contact',()=>{
 const snapshot=eventSnapshot(agency,lead,'site_visit_scheduled');
 assert.deepEqual(snapshot.body_variables,['Test Buyer','Test Home','Kokapet, Hyderabad','2027-01-10','11:00 IST','Test Advisor','+919888888888','UnityHome']);
 assert.throws(()=>eventSnapshot({...agency,phone:''},lead,'site_visit_scheduled'),/advisor phone/);
});
test('explicit language code is preserved, including en_US',()=>{
 const payload=deliveryPayload(eventSnapshot(agency,lead,'new_inquiry'),'event',{...settings,language:'en_US'});
 assert.equal(payload.whatsapp.template.language.code,'en_US');
});
test('test mode blocks other recipients and redirects owner alerts to the test inbox',()=>{
 const snapshot=eventSnapshot(agency,lead,'new_inquiry');
 assert.equal(deliveryPayload(snapshot,'event',settings).owner_email,settings.testEmail);
 assert.throws(()=>deliveryPayload({...snapshot,customer_phone:'919111111111'},'event',settings),/test phone/);
 assert.throws(()=>deliveryPayload({...snapshot,customer_email:'someone@example.test'},'event',settings),/test email/);
 assert.throws(()=>deliveryPayload({...snapshot,consent:false},'event',settings),/consent/);
});
test('contact channel preference excludes unrequested customer delivery channels',()=>{
 const snapshot=eventSnapshot(agency,lead,'new_inquiry');
 assert.equal(deliveryPayload({...snapshot,communication_preference:'email'},'event',settings).whatsapp,null);
 assert.equal(deliveryPayload({...snapshot,communication_preference:'whatsapp'},'event',settings).customer_email,'');
});
test('engine acknowledgement must match the event and include provider identifiers',()=>{
 const payload=deliveryPayload(eventSnapshot(agency,lead,'new_inquiry'),'event',settings);
 const channels=Object.fromEntries(['whatsapp','customer_email','owner_email'].map(name=>[name,{status:'accepted',provider_id:name+'-id'}]));
 assert.equal(interpretReceipt({event_id:'event',channels},'event',payload).status,'accepted');
 assert.equal(interpretReceipt({status:'ok'},'event',payload).status,'unknown');
 assert.equal(interpretReceipt({event_id:'other',channels},'event',payload).status,'unknown');
 assert.equal(interpretReceipt({event_id:'event',channels:{whatsapp:{status:'accepted'}}},'event',payload).status,'unknown');
 channels.customer_email={status:'failed'};
 assert.equal(interpretReceipt({event_id:'event',channels},'event',payload).status,'unknown');
});
test('closed leads, cancelled visits and rescheduled follow-ups cannot send stale events',()=>{
 const event={eventType:'new_inquiry'};
 assert.equal(eligibleForEvent({...lead,stage:'Won'},event),false);
 assert.equal(eligibleForEvent({...lead,consent:false},event),false);
 assert.equal(eligibleForEvent({...lead,visitStatus:'Cancelled'},{eventType:'site_visit_scheduled',payload:{}}),false);
 assert.equal(eligibleForEvent({...lead,followUpAt:'2027-01-10T12:00'},{eventType:'follow_up',dueAt:new Date('2027-01-10T11:00:00+05:30')}),false);
});
test('paused or already claimed events never call the engine',async()=>{
 let calls=0;const fetcher=async()=>{calls++;};
 assert.equal(await dispatchOne('event',{settings:{...settings,enabled:false},fetcher}),false);
 mock.method(AutomationEvent,'findOneAndUpdate',async()=>null);
 assert.equal(await dispatchOne('event',{settings,fetcher}),false);assert.equal(calls,0);
});
test('an ambiguous network failure is held for review without an automatic retry',async()=>{
 const payload=eventSnapshot(agency,lead,'new_inquiry');const updates=[];
 mock.method(AutomationEvent,'findOneAndUpdate',async()=>({_id:'event',lead:'lead',eventType:'new_inquiry',payload}));
 mock.method(Lead,'findById',async()=>lead);
 mock.method(AutomationEvent,'updateOne',async(query,update)=>{updates.push(update);});
 mock.method(Lead,'updateOne',async()=>{});
 let calls=0;await dispatchOne('event',{settings,fetcher:async()=>{calls++;throw Error('network timeout');}});
 assert.equal(calls,1);assert.equal(updates.at(-1).$set.status,'unknown');
});
test('n8n imports are inactive, use authenticated webhooks and contain valid code/connections',()=>{
 for(const name of ['unityhome-events','unityhome-schedule','verify-meta-templates','unityhome-assistant']){
  const workflow=JSON.parse(readFileSync(new URL('../../integrations/n8n/'+name+'.json',import.meta.url),'utf8'));
  assert.equal(workflow.active,false);const names=new Set(workflow.nodes.map(node=>node.name));
  for(const node of workflow.nodes){
   assert(!node.credentials,'Credentials must be selected privately in n8n.');
   if(node.type.endsWith('.code'))assert.doesNotThrow(()=>new Function('$input','$',node.parameters.jsCode));
   if(node.type.endsWith('.webhook'))assert.equal(node.parameters.authentication,'headerAuth');
  }
  for(const [from,connection] of Object.entries(workflow.connections)){assert(names.has(from));for(const output of connection.main)for(const target of output)assert(names.has(target.node));}
 }
});

test('WhatsApp result keeps provider errors for diagnosis',()=>{
 const workflow=JSON.parse(readFileSync(new URL('../../integrations/n8n/unityhome-events.json',import.meta.url),'utf8'));
 const source=workflow.nodes.find(node=>node.name==='WhatsApp Result').parameters.jsCode;
 const output=new Function('$input','$',source)({first:()=>({json:{statusCode:400,body:{error:{code:132000,error_data:{details:'Parameter count mismatch'}}}}})},()=>({first:()=>({json:{results:{}}})}));
 assert.equal(output[0].json.results.whatsapp.status,'failed');assert.equal(output[0].json.results.whatsapp.error_code,132000);
});

test('AI import excludes personal inventory fields, extracts model output and has no sending tools',()=>{
 const workflow=JSON.parse(readFileSync(new URL('../../integrations/n8n/unityhome-assistant.json',import.meta.url),'utf8'));
 const prepare=workflow.nodes.find(node=>node.name==='Prepare Inventory Question').parameters.jsCode;
 const result=new Function('$input',prepare)({first:()=>({json:{body:{message:'What homes are available?',inventory:[{id:'home',name:'Test Home',customer_phone:'private',owner_email:'private'}]}}})});
 assert.equal(result[0].json.request.store,false);assert(!result[0].json.request.input.includes('private'));
 const extract=workflow.nodes.find(node=>node.name==='Return Answer').parameters.jsCode;
 assert.equal(new Function('$input',extract)({first:()=>({json:{output:[{type:'message',content:[{type:'output_text',text:'Test reply'}]}]}})})[0].json.text,'Test reply');
 assert(workflow.nodes.every(node=>!node.type.endsWith('.gmail')&&!node.type.endsWith('.whatsApp')));
});

test('the Meta verification import reads actual language and variable count',()=>{
 const workflow=JSON.parse(readFileSync(new URL('../../integrations/n8n/verify-meta-templates.json',import.meta.url),'utf8'));
 const source=workflow.nodes.find(node=>node.name==='Check Required Templates').parameters.jsCode;
 const data=Object.entries({real_estate_inquiry_received:4,real_estate_visit_confirmed:8,real_estate_follow_up:4}).map(([name,count])=>({name,status:'APPROVED',language:'en',parameter_format:'POSITIONAL',components:[{type:'BODY',text:Array.from({length:count},(_,i)=>'{{'+(i+1)+'}}').join(' ')}]}));
 const result=new Function('$input',source)({first:()=>({json:{data}})});
 assert.equal(result.length,3);assert(result.every(item=>item.json.ready&&item.json.language==='en'));
 data[0].status='PENDING';assert.equal(new Function('$input',source)({first:()=>({json:{data}})})[0].json.ready,false);
});

test('a valid n8n receipt records acceptance without claiming delivery',async()=>{
 const payload=eventSnapshot(agency,lead,'new_inquiry');const updates=[];
 mock.method(AutomationEvent,'findOneAndUpdate',async()=>({_id:'event',lead:'lead',eventType:'new_inquiry',payload}));
 mock.method(Lead,'findById',async()=>lead);
 mock.method(AutomationEvent,'updateOne',async(query,update)=>{updates.push(update);});
 mock.method(Lead,'updateOne',async()=>{});
 const channels=Object.fromEntries(['whatsapp','customer_email','owner_email'].map(name=>[name,{status:'accepted',provider_id:name+'-id'}]));
 await dispatchOne('event',{settings,fetcher:async(url,options)=>{
  assert.equal(url,settings.endpoint);assert.equal(options.headers.Authorization,'Bearer '+settings.secret);
  assert.equal(JSON.parse(options.body).whatsapp.template.name,'real_estate_inquiry_received');
  return new Response(JSON.stringify({event_id:'event',channels}),{status:200});
 }});
 assert.equal(updates.at(-1).$set.status,'accepted');assert.notEqual(updates.at(-1).$set.status,'delivered');
});
