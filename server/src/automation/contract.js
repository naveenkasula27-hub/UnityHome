export const templates = {
  new_inquiry: 'real_estate_inquiry_received',
  site_visit_scheduled: 'real_estate_visit_confirmed',
  follow_up: 'real_estate_follow_up'
};

export function phoneDigits(value) {
  const digits = String(value || '').replace(/\D/g, '');
  if (!/^[1-9]\d{7,14}$/.test(digits) || (!String(value).trim().startsWith('+') && digits.length < 11)) throw new Error('Use a phone number with country code.');
  return digits;
}

export function automationConfig(env = process.env) {
  const endpoint = String(env.N8N_WEBHOOK_URL || '').trim();
  const secret = String(env.N8N_WEBHOOK_SECRET || '');
  const language = String(env.N8N_TEMPLATE_LANGUAGE || '').trim();
  const messagingAccountId = String(env.AUTOMATION_WHATSAPP_MESSAGING_ACCOUNT_ID || '').trim();
  let validEndpoint = false;
  try { const url = new URL(endpoint); validEndpoint = url.protocol === 'https:' && !url.username && !url.password; } catch {}
  const mode = env.AUTOMATION_MODE === 'live' ? 'live' : 'test';
  const missing = [];
  if (!validEndpoint) missing.push('Production HTTPS webhook');
  if (secret.length < 32) missing.push('Shared webhook secret (32+ characters)');
  if (!/^[a-z]{2}(?:_[A-Z]{2})?$/.test(language)) missing.push('Verified Meta template language code');
  if (messagingAccountId && !/^\d{6,30}$/.test(messagingAccountId)) missing.push('Valid automation Messaging account ID');
  if (mode === 'test') {
    try {phoneDigits(env.AUTOMATION_TEST_PHONE);} catch {missing.push('Test phone with country code');}
    if (!/^\S+@\S+\.\S+$/.test(env.AUTOMATION_TEST_EMAIL || '')) missing.push('Test email');
  }
  return {endpoint, secret, language, messagingAccountId, mode, enabled: env.AUTOMATION_ENABLED === 'true', missing,
    testPhone: env.AUTOMATION_TEST_PHONE || '', testEmail: String(env.AUTOMATION_TEST_EMAIL || '').trim().toLowerCase()};
}

export function publicAutomationStatus(settings = automationConfig()) {
  return {enabled: settings.enabled, configured: settings.missing.length === 0, mode: settings.mode,
    state: !settings.enabled ? 'paused' : settings.missing.length ? 'setup_required' : settings.mode,
    missing: settings.missing};
}

export function eventSnapshot(agency, lead, eventType) {
  if (!templates[eventType]) throw new Error('Unsupported automation event.');
  const brand = agency.brand || agency.name || 'UnityHome';
  const property = lead.propertyName || 'Matching homes';
  const variables = [lead.name, property, lead.reference, brand];
  const location = [lead.propertyContext?.locality, lead.propertyContext?.city].filter(Boolean).join(', ') || lead.requirements?.locality || '';
  if (eventType === 'site_visit_scheduled') {
    const contact = lead.advisorPhone || agency.phone;
    if (!lead.date || !lead.time || !location || !lead.assigned || lead.assigned === 'Unassigned' || !contact) {
      throw Object.assign(new Error('Set visit date, time, location, advisor name and advisor phone before confirming.'), {status: 400});
    }
    phoneDigits(contact);
    variables.splice(0, variables.length, lead.name, property, location, lead.date, lead.time, lead.assigned, contact, brand);
  }
  return {schema_version: 1, source: 'unityhome', business_type: 'real_estate', event_type: eventType,
    business_name: brand, agency_id: String(agency._id), lead_id: String(lead._id), inquiry_id: lead.reference,
    customer_name: lead.name, customer_phone: lead.phone, customer_email: lead.email,
    owner_email: agency.email || '', communication_preference: lead.communicationPreference || 'both',
    consent: lead.consent === true, property_name: property, property_context: lead.propertyContext || null,
    requirements: lead.requirements || {}, notes: lead.notes || '', action: lead.action,
    visit_date: lead.date || '', visit_time: lead.date ? `${lead.date} ${lead.time} IST` : '',
    visit_location: location, advisor_name: lead.assigned || '', advisor_phone: lead.advisorPhone || agency.phone || '',
    template_name: templates[eventType], body_variables: variables.map(value => String(value || ''))};
}

export function deliveryPayload(snapshot, eventId, settings) {
  if (!snapshot.consent) throw new Error('Communication consent is required.');
  if (settings.missing.length) throw new Error('Automation setup is incomplete.');
  const wantsWhatsApp = snapshot.communication_preference !== 'email';
  const wantsEmail = snapshot.communication_preference !== 'whatsapp';
  const phone = phoneDigits(snapshot.customer_phone);
  const email = String(snapshot.customer_email || '').toLowerCase();
  if (settings.mode === 'test') {
    if (wantsWhatsApp && phone !== phoneDigits(settings.testPhone)) throw new Error('Recipient is not the configured test phone.');
    if (wantsEmail && email !== settings.testEmail) throw new Error('Recipient is not the configured test email.');
  }
  const whatsapp = wantsWhatsApp ? {messaging_product: 'whatsapp', to: phone, type: 'template', biz_opaque_callback_data: String(eventId),
    ...(settings.messagingAccountId ? {messaging_account_id: settings.messagingAccountId} : {}),
    template: {name: snapshot.template_name, language: {code: settings.language}, components: [
      {type: 'body', parameters: snapshot.body_variables.map(text => ({type: 'text', text}))}
    ]}} : null;
  return {...snapshot, event_id: String(eventId), idempotency_key: String(eventId), mode: settings.mode,
    customer_phone: phone, customer_email: wantsEmail ? email : '',
    owner_email: settings.mode === 'test' ? settings.testEmail : snapshot.owner_email,
    whatsapp};
}

export function interpretReceipt(body, eventId, payload) {
  if (!body || body.event_id !== String(eventId) || !body.channels || typeof body.channels !== 'object') {
    return {status: 'unknown', error: 'Engine acknowledgement was missing or did not match the event.', channels: {}};
  }
  const expected = ['whatsapp', 'customer_email', 'owner_email'].filter(channel =>
    channel === 'whatsapp' ? !!payload.whatsapp : channel === 'customer_email' ? !!payload.customer_email : !!payload.owner_email);
  const channels = {};
  for (const channel of expected) {
    const item = body.channels[channel];
    channels[channel] = {status: item?.status === 'accepted' && typeof item.provider_id === 'string' && item.provider_id ? 'accepted' : item?.status === 'failed' ? 'failed' : 'unknown',
      providerId: typeof item?.provider_id === 'string' ? item.provider_id.slice(0,300) : '',
      errorCode: Number.isInteger(item?.error_code) ? item.error_code : null,
      errorMessage: typeof item?.error_message === 'string' ? item.error_message.slice(0,500) : ''};
  }
  const states = Object.values(channels).map(item => item.status);
  const status = states.length && states.every(state => state === 'accepted') ? 'accepted' : states.some(state => state === 'unknown' || state === 'accepted') ? 'unknown' : 'failed';
  return {status, channels, error: status === 'accepted' ? '' : 'One or more channels need review in n8n. Accepted does not mean delivered.'};
}

export function eligibleForEvent(lead, event) {
  if (!lead?.consent || ['Won', 'Lost'].includes(lead.stage)) return false;
  if (event.eventType === 'site_visit_scheduled') return lead.visitStatus === 'Confirmed' &&
    lead.date === event.payload.visit_date && `${lead.date} ${lead.time} IST` === event.payload.visit_time &&
    Date.parse(lead.date + 'T' + lead.time + ':00+05:30') > Date.now();
  if (event.eventType === 'follow_up') return !!lead.followUpAt &&
    Date.parse(lead.followUpAt + ':00+05:30') === new Date(event.dueAt).getTime();
  return event.eventType === 'new_inquiry';
}
