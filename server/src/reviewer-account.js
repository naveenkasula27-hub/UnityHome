import bcrypt from 'bcryptjs';
import mongoose from 'mongoose';
import {User,Agency} from './models/index.js';

export function reviewerSettings(env=process.env){
 const email=String(env.REVIEWER_EMAIL||'').trim().toLowerCase(),password=env.REVIEWER_PASSWORD;
 if(!/^\S+@\S+\.\S+$/.test(email)||email.length>200||typeof password!=='string'||password.length<12||password.length>128)throw Error('Set REVIEWER_EMAIL and REVIEWER_PASSWORD (12–128 characters).');
 const agencyId=String(env.REVIEWER_AGENCY_ID||'').trim();
 if(agencyId&&!/^[a-f0-9]{24}$/i.test(agencyId))throw Error('REVIEWER_AGENCY_ID must be an existing agency ObjectId.');
 return {email,password,agencyId,name:String(env.REVIEWER_NAME||'App Reviewer').trim().slice(0,100),agencyName:String(env.REVIEWER_AGENCY_NAME||'UnityHome Review Workspace').trim().slice(0,100)};
}
export async function provisionReviewer(settings){
 const passwordHash=await bcrypt.hash(settings.password,12);
 let result;
 await mongoose.connection.transaction(async session=>{
  const existing=await User.findOne({email:settings.email}).session(session);
  if(existing&&!['owner','admin'].includes(existing.role))throw Error('Existing email is not an owner/admin. Use a dedicated reviewer email.');
  if(existing&&settings.agencyId&&String(existing.agency)!==settings.agencyId)throw Error('Existing account belongs to another agency. No account moved.');
  let agencyId=settings.agencyId||existing?.agency;
  const userId=existing?existing._id:new mongoose.Types.ObjectId();
  if(agencyId){if(!await Agency.exists({_id:agencyId}).session(session))throw Error('Reviewer agency does not exist.');}
  else {agencyId=new mongoose.Types.ObjectId();await Agency.create([{_id:agencyId,name:settings.agencyName,brand:settings.agencyName.slice(0,30),owner:userId,email:settings.email}],{session});}
  const role=existing?.role||(settings.agencyId?'admin':'owner');
  await User.updateOne({_id:userId},{$set:{name:settings.name,email:settings.email,passwordHash,role,agency:agencyId}},{upsert:true,runValidators:true,session});
  result={email:settings.email,role,agencyId:String(agencyId)};
 });
 return result;
}
