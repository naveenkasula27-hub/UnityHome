// Optional adapter for the EXISTING CRM webhook, after it verifies Meta's signature.
// Adding this file to UnityHome does not install it in or change that CRM.
export async function forwardWhatsAppStatuses({payload, endpoint, secret, fetcher=fetch}) {
  const statuses = (payload?.entry || []).flatMap(entry => (entry.changes || []).flatMap(change => change.value?.statuses || []));
  if (!statuses.length) return {ok:true,skipped:true};
  try {
    const target = new URL(endpoint);
    if (target.protocol !== 'https:' || !secret || secret.length < 32) return {ok:false};
    const response = await fetcher(target, {method:'POST',redirect:'error',headers:{'Content-Type':'application/json',Authorization:'Bearer '+secret},
      body:JSON.stringify({statuses:statuses.map(item => ({id:item.id,status:item.status,timestamp:item.timestamp,biz_opaque_callback_data:item.biz_opaque_callback_data,errors:item.errors}))}),
      signal:AbortSignal.timeout(5000)});
    return {ok:response.ok};
  } catch {return {ok:false};}
}
