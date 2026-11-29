import test from 'node:test';
import assert from 'node:assert/strict';
import {checkEngineConnection} from '../src/automation/check.js';
const settings={missing:[],endpoint:'https://engine.example/webhook/unityhome-events',secret:'x'.repeat(40)};

test('connection check sends only a deliberately invalid diagnostic ID',async()=>{
 const result=await checkEngineConnection(settings,{fetcher:async(url,options)=>{
  const body=JSON.parse(options.body);assert.equal(body.diagnostic,true);assert(!/^[a-f0-9]{24}$/.test(body.event_id));
  assert.deepEqual(Object.keys(body).sort(),['diagnostic','event_id','source']);
  assert(!options.body.includes('customer'));assert.equal(options.headers.Authorization,'Bearer '+settings.secret);
  return new Response(JSON.stringify({event_id:body.event_id,status:'not_authorized_or_duplicate',channels:{}}));
 }});
 assert.equal(result.ok,true);assert.equal(result.reason,'connected');
});
test('connection check identifies webhook authentication failures without exposing secrets',async()=>{
 for(const status of [401,403]){
  const result=await checkEngineConnection(settings,{fetcher:async()=>new Response('',{status})});
  assert.equal(result.reason,'authentication_rejected');assert.equal(result.httpStatus,status);
  assert(!JSON.stringify(result).includes(settings.secret));
 }
});
test('connection check distinguishes missing webhooks, workflow errors and malformed replies',async()=>{
 assert.equal((await checkEngineConnection(settings,{fetcher:async()=>new Response('',{status:404})})).reason,'webhook_not_found');
 assert.equal((await checkEngineConnection(settings,{fetcher:async()=>new Response('',{status:500})})).reason,'workflow_error');
 assert.equal((await checkEngineConnection(settings,{fetcher:async()=>new Response('not JSON')})).reason,'unexpected_response');
 assert.equal((await checkEngineConnection(settings,{fetcher:async()=>new Response(JSON.stringify({ok:true}))})).reason,'unexpected_response');
});
test('connection check does not call incomplete setups and handles network errors',async()=>{
 let calls=0;assert.equal((await checkEngineConnection({...settings,missing:['Webhook URL']},{fetcher:async()=>{calls++;}})).reason,'setup_required');assert.equal(calls,0);
 assert.equal((await checkEngineConnection(settings,{fetcher:async()=>{throw Error('network');}})).reason,'network_error');
});
