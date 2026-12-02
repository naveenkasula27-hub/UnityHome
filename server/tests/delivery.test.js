import test,{mock,afterEach} from 'node:test';
import assert from 'node:assert/strict';
import {extractStatuses,protectedDeliveryStates,recordStatuses} from '../src/automation/delivery.js';
import {AutomationEvent} from '../src/models/index.js';
afterEach(()=>mock.restoreAll());

test('status parsing retains only delivery metadata, excluding contacts and message bodies',()=>{
 const input={entry:[{changes:[{value:{contacts:[{name:'Private contact'}],messages:[{text:{body:'Private message'}}],statuses:[{id:'wamid.test',status:'failed',timestamp:'1790000000',errors:[{code:131026,error_data:{details:'Delivery failed'}}]}]}}]}]};
 const result=extractStatuses(input);assert.equal(result.length,1);assert.equal(result[0].errorCode,131026);
 assert(!JSON.stringify(result).includes('Private'));assert.equal(result[0].status,'failed');
});
test('invalid statuses are ignored and a receipt batch is bounded',()=>{
 assert.deepEqual(extractStatuses({statuses:[{id:'x',status:'accepted',timestamp:'123'}]}),[]);
 assert.equal(extractStatuses({statuses:Array.from({length:100},()=>({id:'wamid.x',status:'sent',timestamp:'123'}))}).length,50);
});
test('late sent and failure updates cannot downgrade delivery/read confirmation',()=>{
 assert(protectedDeliveryStates('sent').includes('read'));
 assert(protectedDeliveryStates('failed').includes('delivered'));
 assert(protectedDeliveryStates('delivered').includes('read'));
});
test('matched delivery updates use the message ID and atomic ordering conditions',async()=>{
 const updates=[];
 mock.method(AutomationEvent,'findOne',()=>({select:()=>({lean:async()=>({_id:'event'})})}));
 mock.method(AutomationEvent,'updateOne',async(query,update)=>{updates.push({query,update});return {matchedCount:1};});
 const result=await recordStatuses({statuses:[{id:'wamid.x',status:'read',timestamp:'123'}]},'agency');
 assert.deepEqual(result,{received:1,matched:1});
 assert.equal(updates[0].update.$set['channels.whatsapp.deliveryStatus'],'read');
 assert(updates[0].query.$or.some(value=>value['channels.whatsapp.deliveryTimestamp']?.$lte===123));
});
test('delivery updates without an agency cannot access storage',async()=>{
 mock.method(AutomationEvent,'findOne',()=>assert.fail('No unscoped lookup allowed'));
 assert.deepEqual(await recordStatuses({statuses:[{id:'wamid.x',status:'read',timestamp:'123'}]}),{received:1,matched:0});
});
test('native delivery lookups are constrained to the callback account agency',async()=>{
 let lookup;
 mock.method(AutomationEvent,'findOne',q=>{lookup=q;return {select:()=>({lean:async()=>null})};});
 await recordStatuses({statuses:[{id:'wamid.other',status:'read',timestamp:'123'}]},'agency');
 assert.equal(lookup.agency,'agency');
});
