import {AutomationEvent, Lead} from '../models/index.js';
import {automationConfig, eventSnapshot, deliveryPayload, interpretReceipt, eligibleForEvent} from './contract.js';
import {clientMessagingEnabled} from '../whatsapp/provider.js';
import {sendAgencyTemplate} from '../whatsapp/automation.js';

export async function enqueueAutomation(agency, lead, eventType, key, dueAt = new Date()) {
  if (!lead.consent) return null;
  const settings = automationConfig();
  const payload = eventSnapshot(agency, lead, eventType);
  let status = settings.enabled && !settings.missing.length ? 'queued' : 'draft';
  let error = '';
  try { deliveryPayload(payload, 'validation', settings); } catch (issue) {status = 'draft'; error = issue.message;}
  const event = await AutomationEvent.findOneAndUpdate({agency: agency._id, dedupeKey: key}, {$setOnInsert: {
    lead: lead._id, eventType, status, dueAt, payload, error
  }}, {upsert: true, returnDocument: 'after', setDefaultsOnInsert: true});
  if (event.status === 'queued' && new Date(event.dueAt) <= new Date()) await dispatchOne(event._id);
  return event;
}

export async function dispatchOne(id, {fetcher = fetch, settings = automationConfig()} = {}) {
  if (!settings.enabled || settings.missing.length) return false;
  const now = new Date();
  const event = await AutomationEvent.findOneAndUpdate({_id: id, status: 'queued', dueAt: {$lte: now}}, {
    $set: {status: 'sending', startedAt: now, error: '',whatsappDirect:false}, $inc: {attempts: 1}
  }, {returnDocument: 'after'});
  if (!event) return false;
  const lead = await Lead.findById(event.lead);
  if (!eligibleForEvent(lead, event)) {
    await AutomationEvent.updateOne({_id: event._id, status: 'sending'}, {$set: {status: 'cancelled', error: 'Lead no longer eligible for this message.'}});
    return false;
  }
  let payload;
  try {payload = deliveryPayload(event.payload, event._id, settings);} catch (issue) {
    await AutomationEvent.updateOne({_id: event._id, status: 'sending'}, {$set: {status: 'draft', error: issue.message}});
    return false;
  }
  let receipt;
  let direct=null;
  if(clientMessagingEnabled()&&payload.whatsapp){
    try{
      // Atomically claimed event; no replay once a provider send might have occurred.
      await AutomationEvent.updateOne({_id:event._id,status:'sending'},{$set:{whatsappDirect:true}});
      direct=await sendAgencyTemplate(event,payload,{fetcher});
      payload={...payload,whatsapp:null};
    }catch(issue){
      await AutomationEvent.updateOne({_id:event._id,status:'sending'},{$set:{status:'draft',error:issue.message}});return false;
    }
  }
  try {
    const response = await fetcher(settings.endpoint, {method: 'POST', redirect: 'error',
      headers: {'Content-Type': 'application/json', Authorization: 'Bearer ' + settings.secret, 'Idempotency-Key': String(event._id)},
      body: JSON.stringify(payload), signal: AbortSignal.timeout(25000)});
    if (!response.ok) throw new Error('Engine response requires review.');
    receipt = interpretReceipt(await response.json(), event._id, payload);
  } catch {
    // A timeout can happen after a provider has sent the message. Never blindly resend it.
    receipt = {status: 'unknown', channels: {}, error: 'Engine result is uncertain. Check the n8n execution before sending again.'};
  }
  if(direct){receipt.channels.whatsapp=direct;if(direct.status!=='accepted'||receipt.status==='failed'){receipt.status='unknown';receipt.error=direct.errorMessage||'One or more channels need review before retrying.';}}
  const update = {status: receipt.status, error: receipt.error, completedAt: new Date()};
  // Delivery webhooks may arrive before this request returns. Preserve their fields.
  for (const [channel, result] of Object.entries(receipt.channels)) {
    for (const [field, value] of Object.entries(result)){if(field==='providerId'&&!value)continue;update[`channels.${channel}.${field}`] = value;}
  }
  await AutomationEvent.updateOne({_id: event._id, status: 'sending'}, {$set: update});
  await Lead.updateOne({_id: lead._id}, {$set: {delivery: receipt.status === 'accepted' ? 'Accepted by providers' : 'Needs delivery review'}});
  return true;
}

export async function dispatchDue() {
  if (!automationConfig().enabled) return {processed: 0, paused: true};
  await AutomationEvent.updateMany({status: 'sending', startedAt: {$lt: new Date(Date.now() - 120000)}}, {
    $set: {status: 'unknown', error: 'Worker interrupted. Check n8n before retrying.'}
  });
  const due = await AutomationEvent.find({status: 'queued', dueAt: {$lte: new Date()}}).sort({dueAt: 1}).limit(3).select('_id').lean();
  const results = await Promise.all(due.map(event => dispatchOne(event._id)));
  return {processed: results.filter(Boolean).length};
}
