import {reviewerSettings,provisionReviewer} from '../src/reviewer-account.js';
import {connectDatabase,closeDatabase} from '../src/config/database.js';
try{
 const settings=reviewerSettings();
 if(!await connectDatabase())throw Error('Database unavailable. Check server/.env and Atlas access.');
 const result=await provisionReviewer(settings);
 console.log(JSON.stringify({message:'Reviewer account ready. No account expiry, verification or payment requirement.',...result}));
}catch(error){
 const safe=['Set REVIEWER_EMAIL and REVIEWER_PASSWORD (12–128 characters).','REVIEWER_AGENCY_ID must be an existing agency ObjectId.','Existing email is not an owner/admin. Use a dedicated reviewer email.','Existing account belongs to another agency. No account moved.','Reviewer agency does not exist.','Database unavailable. Check server/.env and Atlas access.'];
 console.error(safe.includes(error.message)?error.message:'Reviewer setup failed. No credentials are logged.');process.exitCode=1;
}finally{await closeDatabase();}
