import {Router} from 'express';
import {timingSafeEqual} from 'node:crypto';
import mongoose from 'mongoose';
import {AutomationEvent, Lead} from '../models/index.js';
import {optionalAuth, requireAuth, requireStaff, requireManager, requireDatabase} from '../middleware/auth.js';
import {automationConfig, publicAutomationStatus, deliveryPayload, eligibleForEvent} from '../automation/contract.js';
import {dispatchDue, dispatchOne} from '../automation/outbox.js';
import {recordStatuses} from '../automation/delivery.js';
import {checkEngineConnection} from '../automation/check.js';
import {resolveReply,recordReply} from '../automation/replies.js';
const router = Router();

function authorizeWorker(req,res,next) {
  const secret = automationConfig().secret;
  const token = String(req.headers.authorization || '');
  const expected = 'Bearer ' + secret;
  if (secret.length < 32 || Buffer.byteLength(token) !== Buffer.byteLength(expected) || !timingSafeEqual(Buffer.from(token), Buffer.from(expected))) {
    return res.status(401).json({error: 'Invalid worker authorization.'});
  }
  next();
}
router.post('/dispatch', authorizeWorker, requireDatabase, async (req,res) => res.json(await dispatchDue()));
// A trusted existing webhook/CRM forwards verified statuses here. Not a Meta callback replacement.
router.post('/receipts', authorizeWorker, requireDatabase, async (req,res) => res.json(await recordStatuses(req.body)));
router.post('/replies/resolve', authorizeWorker, requireDatabase, async (req,res) => res.json({matched:!!await resolveReply(req.body)}));
router.post('/replies', authorizeWorker, requireDatabase, async (req,res) => res.json(await recordReply(req.body)));
router.post('/authorize', authorizeWorker, requireDatabase, async (req,res) => {
  const settings = automationConfig();
  if (!settings.enabled || settings.missing.length || !mongoose.isValidObjectId(req.body.event_id)) return res.json({allowed:false});
  const event = await AutomationEvent.findOneAndUpdate({_id:req.body.event_id,status:'sending',engineClaimedAt:{$exists:false}},
    {$set:{engineClaimedAt:new Date()}},{returnDocument:'after'});
  if (!event) return res.json({allowed:false});
  if (!eligibleForEvent(await Lead.findById(event.lead), event)) return res.json({allowed:false});
  try {res.json({allowed:true,event:deliveryPayload(event.payload,event._id,settings)});} catch {res.json({allowed:false});}
});

router.use(optionalAuth, requireAuth, requireStaff, requireDatabase);
router.post('/check', requireManager, async (req,res) => res.json(await checkEngineConnection(automationConfig())));
router.get('/', requireManager, async (req,res) => {
  const events = await AutomationEvent.find({agency: req.user.agency}).sort({createdAt: -1}).limit(30).lean();
  res.json({settings: publicAutomationStatus(), events: events.map(event => ({id: String(event._id), eventType: event.eventType,
    reference: event.payload?.inquiry_id || '', status: event.status, error: event.error, dueAt: event.dueAt,
    attempts: event.attempts || 0, channels: event.channels || {}, createdAt: event.createdAt}))});
});
router.post('/:id/retry', requireManager, async (req,res) => {
  if (!mongoose.isValidObjectId(req.params.id) || req.body.confirm !== true) return res.status(400).json({error: 'Review and confirm this individual event.'});
  const event = await AutomationEvent.findOne({_id: req.params.id, agency: req.user.agency});
  if (!event) return res.status(404).json({error: 'Event not found.'});
  if (!['draft', 'failed'].includes(event.status)) return res.status(409).json({error: 'This event cannot be retried automatically. Review n8n for uncertain results.'});
  const settings = automationConfig();
  if (!settings.enabled) return res.status(409).json({error: 'Automation is paused.'});
  try {deliveryPayload(event.payload, event._id, settings);} catch (error) {return res.status(409).json({error: error.message});}
  await AutomationEvent.updateOne({_id: event._id, status: event.status}, {$set: {status: 'queued', error: ''}, $unset: {engineClaimedAt:1}});
  await dispatchOne(event._id);
  res.json({ok: true});
});
export default router;
