import test,{after,before} from 'node:test';
import assert from 'node:assert/strict';
import {once} from 'node:events';
import {createApp} from '../src/app.js';
import mongoose from 'mongoose';
import jwt from 'jsonwebtoken';
import {User,Agency} from '../src/models/index.js';
import {mock} from 'node:test';
let server,base;
before(async()=>{server=createApp().listen(0,'127.0.0.1');await once(server,'listening');base='http://127.0.0.1:'+server.address().port});
after(async()=>{server.closeAllConnections();await new Promise(resolve=>server.close(resolve))});
test('health works before a MongoDB connection is established',async()=>{const r=await fetch(base+'/api/health');assert.equal(r.status,200);const d=await r.json();assert.equal(d.service,'unityhome-api');assert.equal(d.database.ready,false);assert(!JSON.stringify(d).includes('mongodb+srv://'))});
test('Meta privacy and deletion pages are public HTML without login, JavaScript or database startup',async()=>{
 const instance=createApp({serveClient:false,prepareDatabase:()=>assert.fail('Policy pages must not need a database')}).listen(0,'127.0.0.1');await once(instance,'listening');
 try{const origin='http://127.0.0.1:'+instance.address().port;
  for(const route of ['/privacy','/data-deletion','/terms']){const r=await fetch(origin+route);assert.equal(r.status,200);assert.match(r.headers.get('content-type'),/text\/html/);assert.equal(r.headers.get('set-cookie'),null);const body=await r.text();assert(body.includes('hello@unitywebworks.com'));assert(body.includes('UnityWebWorks SaaS Messaging'));assert(!body.includes('<script'));}
  const icon=await fetch(origin+'/app-icon.png');assert.equal(icon.status,200);assert.match(icon.headers.get('content-type'),/image\/png/);const bytes=Buffer.from(await icon.arrayBuffer());assert.equal(bytes.readUInt32BE(16),1024);assert.equal(bytes.readUInt32BE(20),1024);assert(bytes.length<5*1024*1024);
 }finally{instance.closeAllConnections();await new Promise(r=>instance.close(r));}
});
test('readiness remains unavailable until MongoDB is connected',async()=>{const r=await fetch(base+'/api/ready');assert.equal(r.status,503);assert.deepEqual(await r.json(),{ready:false})});
test('anonymous visitors cannot access staff data or create leads',async()=>{assert.equal((await fetch(base+'/api/state?view=staff')).status,401);assert.equal((await fetch(base+'/api/state',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({kind:'lead',data:{}})})).status,401)});
test('public catalog fallback does not expose agency customer data',async()=>{const r=await fetch(base+'/api/state?view=buyer');assert.equal(r.status,200);const d=await r.json();assert.equal(d.identity,null);assert(d.records.every(x=>x.kind==='settings'))});
test('cross-origin cookie writes are blocked',async()=>{const r=await fetch(base+'/api/auth/logout',{method:'POST',headers:{Origin:'https://untrusted.example'}});assert.equal(r.status,403)});

test('automation activity and scheduler routes reject unauthenticated callers',async()=>{
 assert.equal((await fetch(base+'/api/automation')).status,401);
 assert.equal((await fetch(base+'/api/automation/check',{method:'POST',headers:{'Content-Type':'application/json'},body:'{}'})).status,401);
 for(const path of ['/api/automation/dispatch','/api/automation/authorize'])assert.equal((await fetch(base+path,{method:'POST',headers:{'Content-Type':'application/json'},body:'{}'})).status,401);
});

test('signed-in buyers cannot read the agency dashboard or run owner connection checks',async()=>{
 const originalState=mongoose.connection.readyState;
 try{
  mongoose.connection.readyState=1;
  mock.method(jwt,'verify',()=>({sub:'buyer'}));
  mock.method(User,'findById',async()=>({_id:'buyer',role:'buyer',agency:null}));
  mock.method(Agency,'findOne',()=>({sort:async()=>({_id:'agency'})}));
  const headers={Cookie:'unityhome_session=test-token'};
  const response=await fetch(base+'/api/state?view=staff',{headers});
  assert.equal(response.status,403);assert.equal((await response.json()).records,undefined);
  assert.equal((await fetch(base+'/api/automation/check',{method:'POST',headers:{...headers,'Content-Type':'application/json'},body:'{}'})).status,403);
 }finally{mock.restoreAll();mongoose.connection.readyState=originalState;}
});
test('malformed JSON is rejected and API routes do not fall through to the SPA',async()=>{const r=await fetch(base+'/api/auth/login',{method:'POST',headers:{'Content-Type':'application/json'},body:'{'});assert.equal(r.status,400);assert.equal((await fetch(base+'/api/does-not-exist')).status,404)});

test('serverless API waits for database preparation, while health stays available', async () => {
  let calls = 0;
  let release;
  const gate = new Promise(resolve => {release = resolve;});
  const instance = createApp({serveClient: false, prepareDatabase: async () => {calls++; await gate;}}).listen(0, '127.0.0.1');
  await once(instance, 'listening');
  const url = 'http://127.0.0.1:' + instance.address().port;
  try {
    assert.equal((await fetch(url + '/api/health')).status, 200);
    assert.equal(calls, 0);
    const pending = fetch(url + '/api/state?view=staff');
    // Health is responsive even while a data request is initializing.
    assert.equal((await fetch(url + '/api/health')).status, 200);
    release();
    assert.equal((await pending).status, 401);
    assert.equal(calls, 1);
    assert.equal((await fetch(url + '/dashboard')).status, 404);
  } finally {
    release();
    instance.closeAllConnections();
    await new Promise(resolve => instance.close(resolve));
  }
});
