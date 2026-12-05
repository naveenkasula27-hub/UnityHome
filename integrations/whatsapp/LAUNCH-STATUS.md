# UnityHome launch status — 5 December 2026

## Confirmed by operator live testing

- UnityWebWorks SaaS Messaging app: 1857698158873163, under Unitywebworks Technologies (2611090232643326).
- UnityHome's connected Messaging account: 1389481326433681; phone ID 1386787104521744, +91 79894 69137.
- Real incoming messages reached the UnityHome inbox.
- A staff reply from UnityHome arrived on the operator's personal WhatsApp.
- All three required templates were submitted for review in this account. Their approval is pending, not confirmed.

## Keep these controls during review

- WHATSAPP_CLIENT_SIGNUP_ENABLED=true
- WHATSAPP_INBOX_REPLIES_ENABLED=true
- WHATSAPP_CLIENT_CONNECTIONS_ENABLED=false
- AUTOMATION_MODE=test
- Keep the existing test phone/email configured privately. Keep encryption keys and working credentials unchanged.

The false client sending flag preserves the current n8n automation sender. Turning it true is a global migration for all agencies that need WhatsApp, not a per-template switch. Inventory every affected workspace before migration. Do not change the old CRM callback or remove the Notifications app or Legacy portfolio assets as part of these steps.

## Remaining account-side checks

1. Add and verify a valid payment method for Messaging account 1389481326433681 before paid delivery tests. Production test mode does not waive Meta charges.
2. Wait for approval of real_estate_inquiry_received (4 positional body variables), real_estate_visit_confirmed (8), real_estate_follow_up (4), language en. Refresh approvals in UnityHome and confirm 3 of 3 compatible templates. Meta determines the category.
3. Recheck the detailed App Review submission status; do not infer approval from Published or the Tech Provider overview badge.
4. Check app contact email hello@unitywebworks.com, brand-owned icon, public privacy/data-deletion instructions, authorized domains and redirect settings. A signed-out production check of the two policy URLs is still required; the web tool could not retrieve them during this audit.
5. Prepare and test temporary reviewer access privately. Complete truthful data handling answers and recordings using APP-REVIEW.md. Template-creation evidence remains an implementation/review gap.

## Controlled automation acceptance after account readiness

- Review the actual published n8n event workflow: authorization claim first, Needs WhatsApp branch and skip path, customer/owner email receipts, correct private credentials, production webhook URL. Local workflow JSON checks are not a live n8n inspection.
- Ensure every affected agency has a valid connection before enabling the global client sending flag. Keep test mode on. Deploy the change only after these prerequisites are met.
- Submit one new inquiry using the configured test phone/email and consent. Confirm one WhatsApp message and the intended email receipts.
- Confirm one future site visit with location, IST date/time, advisor and advisor phone. Confirm receipt and correct variable placement.
- Schedule one future follow-up and verify the published minute-based dispatcher processes it once. Confirm a real handset receipt and recorded delivery metadata; accepted alone is not delivery.
- Confirm n8n receives whatsapp:null for direct-client events, sends only the requested email channels and never receives client tokens.
- Verify opt-out/cancellation and cross-agency restrictions with designated test data. Do not send marketing tests to unrelated customers.
- Only after these tests pass, approve a deliberate live-mode rollout for onboarded agencies. Independent inbox reply success does not establish full automated delivery or external-customer onboarding readiness.

## Optional features, separate from WhatsApp activation

- AI property assistant currently has an inventory fallback. Generative answers require its actual configured provider, workflow and acceptance test; not required for WhatsApp activation.
- Consolidating other Messaging accounts, moving the Legacy pixel and retiring Notifications are separate dependency audits.

## Local audit scope

Repository source, exported workflows and automated tests can be checked locally. Current Meta payment/review status, live Vercel settings, published n8n nodes and reviewer access are not independently verified by a repository audit. No external messages, account changes, workflow activation or production deployment are performed by this checklist.
