import {AutomationEvent} from '../models/index.js';

export function extractStatuses(body) {
  const values = Array.isArray(body?.statuses) ? body.statuses :
    (Array.isArray(body?.entry) ? body.entry.flatMap(entry => (entry.changes || []).flatMap(change => change.value?.statuses || [])) : []);
  return values.slice(0,50).filter(item => typeof item?.id === 'string' && item.id.length <= 400 &&
    ['sent','delivered','read','failed'].includes(item.status) && Number.isFinite(Number(item.timestamp))).map(item => ({
    providerId: item.id, status: item.status, timestamp: Number(item.timestamp),
    eventId: /^[a-f0-9]{24}$/i.test(item.biz_opaque_callback_data || '') ? item.biz_opaque_callback_data : null,
    errorCode: Number.isInteger(item.errors?.[0]?.code) ? item.errors[0].code : null,
    errorMessage: String(item.errors?.[0]?.error_data?.details || item.errors?.[0]?.message || item.errors?.[0]?.title || '').slice(0,500)
  }));
}

export function protectedDeliveryStates(status) {
  return status === 'sent' ? ['delivered','read','failed'] : status === 'delivered' ? ['read'] : status === 'failed' ? ['delivered','read'] : [];
}

export async function recordStatuses(body,agency=null) {
  const statuses = extractStatuses(body);
  if(!agency)return {received:statuses.length,matched:0};
  let matched = 0;
  for (const item of statuses) {
    const lookup = item.eventId ? {$or: [{_id:item.eventId}, {'channels.whatsapp.providerId':item.providerId}]} : {'channels.whatsapp.providerId':item.providerId};
    lookup.agency=agency;
    const event = await AutomationEvent.findOne(lookup).select('_id').lean();
    if (!event) continue;
    const result = await AutomationEvent.updateOne({_id:event._id,
      'channels.whatsapp.deliveryStatus': {$nin:protectedDeliveryStates(item.status)},
      $or:[{'channels.whatsapp.deliveryTimestamp':{$exists:false}}, {'channels.whatsapp.deliveryTimestamp':{$lte:item.timestamp}}]
    }, {$set:{'channels.whatsapp.providerId':item.providerId,'channels.whatsapp.deliveryStatus':item.status,
      'channels.whatsapp.deliveryTimestamp':item.timestamp,'channels.whatsapp.deliveryErrorCode':item.errorCode,
      'channels.whatsapp.deliveryError':item.errorMessage}});
    matched += result.matchedCount || 0;
  }
  return {received:statuses.length, matched};
}
