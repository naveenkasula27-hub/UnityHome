import test,{mock,afterEach} from 'node:test';
import assert from 'node:assert/strict';
import {randomBytes} from 'node:crypto';
import mongoose from 'mongoose';
import bcrypt from 'bcryptjs';
import {User,Agency} from '../src/models/index.js';
import {reviewerSettings,provisionReviewer} from '../src/reviewer-account.js';
afterEach(()=>mock.restoreAll());
test('reviewer requires explicit env credentials and a valid optional agency',()=>{
 assert.throws(()=>reviewerSettings({}),/REVIEWER_EMAIL/);
 assert.throws(()=>reviewerSettings({REVIEWER_EMAIL:'review@example.test',REVIEWER_PASSWORD:'short'}),/12–128/);
 assert.throws(()=>reviewerSettings({REVIEWER_EMAIL:'review@example.test',REVIEWER_PASSWORD:randomBytes(24).toString('hex'),REVIEWER_AGENCY_ID:'invalid'}),/ObjectId/);
});
test('reviewer hashes the supplied password and preserves the same workspace on rerun',async()=>{
 const password=randomBytes(24).toString('hex'),settings=reviewerSettings({REVIEWER_EMAIL:'Review@Example.test',REVIEWER_PASSWORD:password});let record=null,creates=0;
 mock.method(mongoose.connection,'transaction',async work=>work({}));mock.method(User,'findOne',()=>({session:async()=>record}));mock.method(Agency,'create',async()=>{creates++});mock.method(Agency,'exists',()=>({session:async()=>true}));
 mock.method(User,'updateOne',async(q,u)=>{record={_id:q._id,...u.$set};assert.notEqual(record.passwordHash,password);assert(await bcrypt.compare(password,record.passwordHash));assert.equal(record.expiresAt,undefined);});
 const first=await provisionReviewer(settings),second=await provisionReviewer(settings);assert.equal(creates,1);assert.equal(first.agencyId,second.agencyId);assert.equal(second.role,'owner');assert.equal(second.email,'review@example.test');assert(!JSON.stringify(second).includes(password));
});
test('reviewer refuses buyer promotion and cross-agency reassignment',async()=>{
 const settings=reviewerSettings({REVIEWER_EMAIL:'review@example.test',REVIEWER_PASSWORD:randomBytes(24).toString('hex')});
 mock.method(mongoose.connection,'transaction',async work=>work({}));let existing={role:'buyer'};mock.method(User,'findOne',()=>({session:async()=>existing}));mock.method(User,'updateOne',()=>assert.fail());
 await assert.rejects(provisionReviewer(settings),/dedicated reviewer email/);existing={role:'admin',agency:'a'.repeat(24)};await assert.rejects(provisionReviewer({...settings,agencyId:'b'.repeat(24)}),/another agency/);
});
