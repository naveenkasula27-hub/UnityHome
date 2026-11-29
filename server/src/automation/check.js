import {randomUUID} from 'node:crypto';

// Deliberately not a MongoDB ObjectId: the claim endpoint must deny it before any send.
export async function checkEngineConnection(settings, {fetcher=fetch}={}) {
  if (settings.missing.length) return {ok:false,reason:'setup_required',message:'Complete the missing connection settings first.',missing:settings.missing};
  const eventId='unityhome-connection-check-'+randomUUID();
  try {
    const response=await fetcher(settings.endpoint,{method:'POST',redirect:'error',
      headers:{'Content-Type':'application/json',Authorization:'Bearer '+settings.secret},
      body:JSON.stringify({source:'unityhome',diagnostic:true,event_id:eventId}),signal:AbortSignal.timeout(15000)});
    if ([401,403].includes(response.status)) return {ok:false,reason:'authentication_rejected',httpStatus:response.status,
      message:'n8n rejected the connection. Check that the webhook uses the same UnityHome Engine Auth secret as this deployed website.'};
    if (response.status===404) return {ok:false,reason:'webhook_not_found',httpStatus:404,
      message:'Production webhook not found. Check the Production URL and publish the workflow.'};
    if (!response.ok) return {ok:false,reason:'workflow_error',httpStatus:response.status,
      message:'n8n returned an error. Open its failed execution, especially Claim UnityHome Event.'};
    let data;try{data=await response.json()}catch{return {ok:false,reason:'unexpected_response',httpStatus:response.status,message:'The webhook did not return the expected JSON response.'};}
    if(data.event_id===eventId&&data.status==='not_authorized_or_duplicate')return {ok:true,reason:'connected',httpStatus:response.status,
      message:'Webhook authentication and the safe claim/reject path worked. No inquiry or message was created.'};
    return {ok:false,reason:'unexpected_response',httpStatus:response.status,message:'The webhook responded, but not with the expected UnityHome connection-check response. Check workflow routing.'};
  } catch(error) {
    return {ok:false,reason:error.name==='TimeoutError'?'timeout':'network_error',message:'The deployed server could not complete the webhook check. Check the production URL, HTTPS and workflow response path.'};
  }
}
