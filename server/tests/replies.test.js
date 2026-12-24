import test,{mock,afterEach} from 'node:test';
import assert from 'node:assert/strict';
import {resolveReply,recordReply} from '../src/automation/replies.js';
import {AutomationEvent,Lead} from '../src/models/index.js';
afterEach(()=>mock.restoreAll());
const body={id:'wamid.reply',phone:'919999999999',reply_to:'wamid.sent',text:'Can we reschedule?',timestamp:'1700000000'};
function fixture(events=[{lead:'lead',payload:{customer_phone:'+91 99999 99999'}}]){
 const updates=[];
 mock.method(AutomationEvent,'find',query=>{updates.push({lookup:query});return {limit:()=>({lean:async()=>events})};});
 mock.method(Lead,'findById',async()=>({_id:'lead',phone:'+919999999999',agency:'agency'}));
 mock.method(Lead,'updateOne',async(query,update)=>{updates.push({query,update});return {modifiedCount:1};});
 mock.method(AutomationEvent,'updateMany',async(query,update)=>{updates.push({cancel:query,update});});
 return updates;
}
test('unmarked or different-sender replies cannot access or modify a UnityHome lead',async()=>{
 fixture();assert.equal(await resolveReply({...body,reply_to:''},'agency'),null);
 assert.equal(await resolveReply({...body,phone:'918888888888'},'agency'),null);
 assert.equal(await resolveReply({...body,phone:'invalid'},'agency'),null);
});
test('direct replies match outbound message identity; explicit references never guess between leads',async()=>{
 let updates=fixture();assert(await resolveReply(body,'agency'));assert.equal(updates[0].lookup['channels.whatsapp.providerId'],'wamid.sent');
 assert(await resolveReply({...body,reply_to:'',reference:'UH-1234ABCD'},'agency'));
 mock.restoreAll();fixture([{lead:'a',payload:{customer_phone:body.phone}},{lead:'b',payload:{customer_phone:body.phone}}]);
 assert.equal(await resolveReply({...body,reply_to:'',reference:'UH-1234ABCD'},'agency'),null);
});
test('replies use an atomic message-ID dedupe filter and retain text in the staff timeline',async()=>{
 const updates=fixture();assert.deepEqual(await recordReply(body,'agency'),{matched:true,stored:true});
 const item=updates.find(x=>x.query);
 assert.equal(item.query['events.providerMessageId'].$ne,body.id);
 assert.equal(item.update.$push.events.providerMessageId,body.id);
 assert.equal(item.update.$push.events.text,'WhatsApp reply: Can we reschedule?');
});
test('matched STOP withdraws consent and cancels queued outreach without sending',async()=>{
 const updates=fixture();await recordReply({...body,text:'STOP'},'agency');
 assert.equal(updates.find(x=>x.query).update.$set.consent,false);
 assert.equal(updates.find(x=>x.cancel).update.$set.status,'cancelled');
});
test('a truncated routing search cannot claim that a lead is unique',async()=>{
 fixture(Array.from({length:20},()=>({lead:'lead',payload:{customer_phone:body.phone}})));
 assert.equal(await resolveReply(body,'agency'),null);
});
test('a plain message from a booked customer joins their most recent enquiry',async()=>{
 const updates=fixture();
 mock.method(Lead,'find',query=>({select:()=>({lean:async()=>[
  {_id:'old',phone:'+91 99999 99999',updatedAt:new Date('2026-12-01')},
  {_id:'new',phone:'9999999999',updatedAt:new Date('2026-12-24')},
  {_id:'other',phone:'+91 88888 88888',updatedAt:new Date('2026-12-25')},
 ]})}));
 const found=[];mock.method(Lead,'findById',async id=>{found.push(id);return {_id:id,phone:'+919999999999',agency:'agency'};});
 assert.deepEqual(await recordReply({...body,reply_to:''},'agency'),{matched:true,stored:true});
 assert.equal(found.at(-1),'new');
 assert.equal(updates.find(x=>x.query).query._id,'new');
 // Nobody with this phone: it stays an unmatched direct chat.
 assert.deepEqual(await recordReply({...body,reply_to:'',phone:'917777777777'},'agency'),{matched:false});
});
test('reply routing requires an explicit agency and enforces it on the lead lookup',async()=>{
 const updates=fixture();assert.equal(await resolveReply(body),null);
 assert.equal(await resolveReply(body,'different-agency'),null);
 assert.equal(updates[0].lookup.agency,'different-agency');
});
