# UnityHome inquiry engine connection

## Configuration review — 5 December 2026

There are two independent paths: **outbound automation** calls n8n, while **incoming WhatsApp messages** go directly from Meta to UnityHome's `/api/whatsapp/webhook`. None of these n8n imports is an incoming-message receiver. A working n8n scheduler or provider send does not prove inbox delivery.

The existing sender/template checker below uses Messaging account `1477956534211932`. The connected UnityHome client account observed in the dashboard is `1389481326433681`, using the same phone number ID `1386787104521744`. These are separate Messaging accounts; template approval, language and payment readiness must be checked in the account actually used for a send. Do not change the checker URL to the client account or swap tokens simply because the phone number is shared.

For a legacy n8n token that can send from multiple Messaging accounts on this number, the backend now supports optional **`AUTOMATION_WHATSAPP_MESSAGING_ACCOUNT_ID`**. Set it only after confirming which account owns the intended templates and is authorized by the n8n credential. It adds `messaging_account_id` to the authorized `whatsapp` payload. The existing **Build Messages → Send Approved WhatsApp** path passes this object unchanged, so the sender node's JSON body must remain `={{ $json.whatsapp }}`. Do not hard-code the client account into this shared sender. With this setting unset, existing outbound behavior is preserved.

Direct client-account template sends and inbox replies now specify the connected agency's Messaging account explicitly, overriding any legacy sender account in the payload. This change does not enable client sending, grant Meta access, create templates, configure billing or change routing. `WHATSAPP_CLIENT_CONNECTIONS_ENABLED=false` still leaves client sending paused.

The manual template checker now rejects non-contiguous body placeholders and required dynamic header/button data. It fails explicitly when Meta does not return a template list instead of presenting an authorization error as missing templates. Reimporting this **manual checker only** is needed to use its updated checks in n8n; do not replace the published event workflow or its credentials as part of this review.

The source files contain no configured credential bindings and import as inactive intentionally. They cannot establish which credential, node edits or publication state are currently present in the user's live n8n instance. Compare an up-to-date, credential-value-free workflow export with these sources before treating the repository as proof of live configuration.

Meta references: https://developers.facebook.com/documentation/business-messaging/whatsapp/account-model-evolution/ and https://developers.facebook.com/documentation/business-messaging/whatsapp/account-model-evolution/messaging/.

These imports adapt the existing automation-engine contract to the approved real-estate templates. They do not modify the existing multi-product workflow or its credentials. All three exports are inactive, with no credentials embedded. Import them as separate workflows.

## Verified setup and current limit

The user’s Meta API output confirmed all three templates APPROVED, language `en`, POSITIONAL, with body counts 4/8/4. The selected WABA is `1477956534211932`, and the phone-number ID is `1386787104521744`. A user-run manual template send returned a message ID and `accepted`, but the user reported no delivery. The delivery failure has not been diagnosed.

Imports now contain the verified public sender/website URLs directly, rather than `$env` expressions. No credential or private recipient is embedded. The application integration must be deployed and n8n credentials selected before a real end-to-end test can pass. See SETUP-NOW.md for the immediate steps.

## 1. Verify Meta templates before sending

Import `verify-meta-templates.json` into n8n. Select your existing WhatsApp Cloud API **HTTP Header Auth** credential on `Read Meta Templates`. This credential has header name `Authorization` and value `Bearer <Meta access token>`; keep its value in n8n Credentials.

The current verification URL is fixed to `https://graph.facebook.com/v23.0/1477956534211932/message_templates`. For a different account, change these public URL components:

- `META_GRAPH_API_VERSION`: an API version supported by your Meta app, including the `v` prefix. The old engine export used v19.0; do not blindly reuse that outdated value.
- `WHATSAPP_BUSINESS_ACCOUNT_ID`: your WhatsApp Business Account ID, not your phone number ID.

If environment expressions are unavailable in your n8n hosting, replace the URL field with the complete Graph URL using your version and account ID. Do not put a token in the URL or code.

Run the manual verification workflow. It only reads template metadata and returns the three names, actual status, language and positional body-variable count. `APPROVED` is the API status expected for an approved template. If not all templates appear and a next-page notice is shown, follow Meta pagination before concluding that they are missing. Verify that the chosen language exists for all three.

Confirm this exact variable order against the template bodies in Meta:

| Event | Meta name | Positional body variables |
| --- | --- | --- |
| Inquiry | `real_estate_inquiry_received` | 1 customer name, 2 property name, 3 inquiry reference, 4 agency brand |
| Confirmed visit | `real_estate_visit_confirmed` | 1 customer name, 2 property name, 3 location, 4 date, 5 time (HH:mm; approved template adds IST), 6 advisor name, 7 advisor phone, 8 agency brand |
| Follow-up | `real_estate_follow_up` | 1 customer name, 2 property name, 3 inquiry reference, 4 agency brand |

These payloads support positional text variables in the BODY. Templates with required media headers, named parameters or dynamic buttons need an additional mapping before use. A matching count alone does not prove the order is correct.

## 2. Configure the new event workflow

Import `unityhome-events.json`. Leave the old engine workflow serving the other products unchanged.

Configure three kinds of credentials:

1. **UnityHome shared Header Auth**: name `Authorization`, value `Bearer <N8N_WEBHOOK_SECRET>`. Select the same shared credential for `UnityHome Webhook` and `Claim UnityHome Event`.
2. **Meta Header Auth**: select your existing Meta token credential for `Send Approved WhatsApp`. This is different from the UnityHome shared secret.
3. **Gmail OAuth**: select your existing Gmail credential for both `Email Customer` and `Email Owner`.

Verify the fixed URLs in the imported workflow:

- Claim: `https://unityhomeservice.vercel.app/api/automation/authorize`.
- Sender: `https://graph.facebook.com/v23.0/1386787104521744/messages`.
- Scheduler: `https://unityhomeservice.vercel.app/api/automation/dispatch`.

Alternatively enter the complete non-secret URL directly in each URL field. You do not need to weaken n8n's environment-access restrictions. Keep authentication in credentials.

Publish/activate the configured event workflow. Copy its **Production URL**, ending in `/webhook/unityhome-events`. A test webhook URL is temporary and is not the production connection.

The workflow claims an event from UnityHome before any send. A repeated execution with the same event ID is denied. It sends an approved WhatsApp template only if requested, then customer email if requested, then an owner email if configured. It returns per-channel provider IDs after those nodes finish. It does not send an unapproved plain-text WhatsApp owner alert.

## 3. Configure UnityHome privately

Use `server/.env` for local testing and Vercel project Environment Variables for the deployed API. Changing local `.env` does not change Vercel.

| Variable | Initial value |
| --- | --- |
| `N8N_WEBHOOK_URL` | The new workflow's Production HTTPS URL |
| `N8N_WEBHOOK_SECRET` | A random private value of at least 32 characters, matching the UnityHome Header Auth credential |
| `N8N_TEMPLATE_LANGUAGE` | The exact verified language code from step 1 |
| `AUTOMATION_ENABLED` | `false` while configuring; `true` only when the test workflow and recipients are ready |
| `AUTOMATION_MODE` | `test` |
| `AUTOMATION_TEST_PHONE` | Your test WhatsApp number including country code, for example 91 followed by the Indian mobile number |
| `AUTOMATION_TEST_EMAIL` | An inbox you control for the test |

Keep all secret values private and never prefix them with `VITE_`. Do not upload `.env` to GitHub. If a shared secret was already configured, retain it rather than silently replacing it.

In test mode the buyer phone/email must match the test allowlist for the requested channels. The owner alert is redirected to the same test inbox so real owners do not receive sample notifications. With both customer email and owner email enabled, that inbox receives two distinct emails.

Push the application integration changes and deploy them before activating production API calls. After saving Vercel environment changes, redeploy. The shared secret authorizes both the event claim and the due-event dispatcher; it belongs only to this trusted n8n setup.

## 4. Verify one new inquiry

1. Create/sign into the intended agency and check its real contact email/phone in brand settings.
2. Use a buyer account with the configured test phone/email.
3. Submit a new inquiry with the requested channels and communication consent checked. Sample leads created without consent never create outbound events.
4. Check the n8n execution and the dashboard's Message activity. The WhatsApp node should use `type: template` and one of the three exact names above.
5. Confirm the customer WhatsApp message and customer email arrived; check the separate owner alert email too when enabled.
6. Verify one event ID, one provider ID per requested channel and no duplicate send when the same event is submitted/executed again.

`Accepted by providers` means the sender returned provider IDs. It is not proof of inbox delivery, reading or opening. UnityHome has its own signature-verified Meta receiver; configure it using `integrations/whatsapp/SETUP.md`. It does not depend on a CRM. Email delivery/bounce integrations remain separate.

## 5. Verify visits and scheduled follow-ups

Create a site-visit request. It initially receives an inquiry acknowledgement; it is not a confirmed visit. In the owner dashboard set a future date/time in IST, location/property context, advisor name and advisor phone (or the agency phone), then confirm the visit. Only that confirmation creates the eight-variable visit event.

Set a future follow-up date/time in IST. Import `unityhome-schedule.json`, configure the `Dispatch Due Events` node with the same UnityHome shared Header Auth credential and correct base URL, then activate it. The workflow calls the protected dispatcher every minute. Each call processes at most three due events; no in-memory timer is used on Vercel.

Changing/clearing follow-up time cancels earlier unsent follow-up events. Closing a lead Won/Lost cancels its unsent events. Events are checked again before sending; already accepted messages cannot be recalled. This release schedules the explicit follow-up event; it does not add an automatic separate visit-reminder template.

## 6. Failure handling and retries

Queued events are durable and claimed atomically so multiple dispatcher calls do not send the same queued event. n8n must also claim the event before provider calls. Do not add automatic retry-on-fail to the message nodes or re-run them individually after a send without checking the provider result.

- Draft: paused, setup incomplete or recipient outside the test allowlist. Historical drafts are not released in bulk.
- Queued: waiting for its due time/worker.
- Sending: a worker claimed it.
- Accepted: all requested channels returned provider IDs.
- Failed: explicit rejected results, with no accepted/uncertain channel. An owner may review and send that individual event again after correcting the cause.
- Unknown: timeout, partial success, missing/mismatched acknowledgement or interrupted worker. No automatic resend; review the n8n execution and provider status first.
- Cancelled: no longer eligible.

The owner-only Review & send button validates the current test/live settings before releasing one draft/failed event. Unknown events cannot be released by this button. Old drafts from before this contract lack a complete recipient snapshot; create a new consented test inquiry rather than releasing legacy sample events.

## 7. Enable live use after approval

After the test inquiry, visit and scheduled follow-up all pass, explicitly approve live messaging, set `AUTOMATION_MODE=live` and redeploy. Only opted-in message events are eligible. Customer channel preferences still apply. Do not use the live mode for fictional/sample contacts.

## Still separate

The optional `unityhome-assistant.json` import prepares generative answers through OpenAI, but needs a private API credential and activation. Saved-search matching alerts, visit reminders beyond the three templates, cancellation/reschedule templates and email bounce tracking remain separate. WhatsApp delivery monitoring requires the separate UnityHome Meta app receiver to be configured and verified. The inventory assistant remains the fallback.

References: https://docs.n8n.io/integrations/builtin/core-nodes/n8n-nodes-base.webhook/ and https://developers.facebook.com/docs/whatsapp/cloud-api/guides/send-message-templates/

## Implementation validation — 25 November 2026

The client production build passed. Automated checks cover template order, consent, channel preferences, test-recipient restrictions, acknowledgement matching, uncertain-result handling and the inactive n8n imports. A live Atlas check with temporary records verified inquiry idempotency, the 8-variable visit snapshot, A-to-B-to-A follow-up rescheduling, closed-lead cancellation and the one-time engine claim. The engine response in that test was simulated: no real n8n, Meta or email endpoint was called. Temporary accounts and records were removed. The template status/language and actual provider delivery remain unverified until the imports are configured in the user’s n8n account.

## Optional AI assistant

Import `unityhome-assistant.json` as a separate inactive workflow. Select the UnityHome Header Auth credential on its webhook and an OpenAI credential on `Ask OpenAI` (Predefined Credential Type: OpenAI). This uses the Responses API with `gpt-5-mini`, `store:false`, no action tools and a filtered inventory context. Check API/model access in your account before activation; the API credential has not been configured or tested here. A ChatGPT login alone does not demonstrate that this request is configured.

Once the assistant workflow is configured and published, set `ASSISTANT_WEBHOOK_URL=https://n8n.srv2114397.hstgr.cloud/webhook/unityhome-assistant` in Vercel and redeploy. It uses the shared Header Auth secret. The application has a per-client-IP assistant rate limit and falls back to inventory answers if the endpoint is unavailable. It does not book visits or send messages.

## Independent WhatsApp replies and delivery updates

UnityHome receives Meta callbacks at `/api/whatsapp/webhook`. See `integrations/whatsapp/SETUP.md`. Each callback is signature-verified and routed through a server-controlled WABA/phone-to-agency mapping. Replies require a matching sender plus an outbound message ID or inquiry reference; staff can read them in **Manage lead > Activity timeline**. The sales CRM is not part of this flow. Deploying this receiver alone does not subscribe it to Meta or change an existing callback.
