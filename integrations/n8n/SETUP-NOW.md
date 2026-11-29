# Finish the UnityHome connection

The application code and account-side configuration are different steps. The imports are prepared; publishing this Git update does not automatically select n8n credentials or enable messaging.

## 1. Vercel private settings

The local `.runtime/vercel-automation.env` file contains only the seven integration variables and the private shared secret. It is excluded from Git and deployment uploads. Import it privately into the UnityHome project's Vercel Environment Variables, retaining the existing MongoDB and session settings. Apply to Production and Preview if both should use this test engine. Redeploy after environment changes.

Keep `AUTOMATION_ENABLED=false` until the n8n event workflow below is configured and published. Keep `AUTOMATION_MODE=test`. The actual language is `en`. The private file has the user-selected test phone and recipient inbox; do not paste its contents into chat or GitHub.

## 2. Configure the workflow already imported in n8n

Keep your existing CRM/SaaS workflows unchanged. Use the new UnityHome workflow. You do not need to re-import it and lose your selected credentials; update these fields in place:

| Node | Setting |
| --- | --- |
| UnityHome Webhook | POST; path `unityhome-events`; respond using Respond to Webhook; Header Auth credential `UnityHome Engine Auth` |
| Claim UnityHome Event | POST `https://unityhomeservice.vercel.app/api/automation/authorize`; same `UnityHome Engine Auth` credential |
| Claim UnityHome Event JSON | Expression: `{{ {event_id: $('UnityHome Webhook').first().json.body.event_id} }}` |
| Send Approved WhatsApp | POST `https://graph.facebook.com/v23.0/1386787104521744/messages`; select the Meta credential that read the 22 templates |
| Send Approved WhatsApp JSON | Expression: `{{ $json.whatsapp }}`; remove the static personal-recipient JSON used for the isolated manual test |
| Email Customer | Select the existing Gmail credential |
| Email Owner | Select the same existing Gmail credential |

For both HTTP POST nodes, Body Content Type must be the fixed dropdown **JSON**, Specify Body the fixed dropdown **Using JSON**, and only the separate JSON body field should contain the expression. Query parameters are off.

Create a NEW credential named `UnityHome Engine Auth`: header Name `Authorization`, Value `Bearer ` plus the private `N8N_WEBHOOK_SECRET` from local `server/.env` or the Vercel private settings. This is different from the Meta token. Select it on the webhook and claim node; do not replace your existing shared Meta credential's value.

Save/publish the configured event workflow. Verify that its Production URL is `https://n8n.srv2114397.hstgr.cloud/webhook/unityhome-events`. If n8n displays a different Production URL, update Vercel's `N8N_WEBHOOK_URL` accordingly. Do not use `/webhook-test/` for the application connection.

## 3. Enable one test inquiry

After publishing, set `AUTOMATION_ENABLED=true` in Vercel, leave `AUTOMATION_MODE=test`, and redeploy. Sign into an agency and then submit a NEW inquiry using the configured test contact details, selected email channel, and explicit communication consent.

Check the new n8n execution, the test inbox (including Spam) and Dashboard > Settings > Message activity. Customer and owner email are separate messages, redirected to the test inbox in test mode. First verify the email branch so that WhatsApp delivery troubleshooting does not hold up the website connection.

Then test one WhatsApp inquiry. A provider message ID/`accepted` is not proof of handset delivery. The earlier isolated WhatsApp test was accepted but was reported undelivered. Do not repeatedly resend it or assume another n8n node fixes that failure.

## 4. Schedule follow-ups

Import `unityhome-schedule.json` into a separate workflow. Select `UnityHome Engine Auth` on its HTTP node, verify the fixed dispatcher URL, then publish it. Set a future follow-up in the dashboard and verify that the minute-based worker processes it once it is due. Confirm a visit with future IST date/time, advisor name and contact to test the eight-variable visit template.

## 5. AI assistant

Import `unityhome-assistant.json` into a separate workflow. Select `UnityHome Engine Auth` on the webhook and an OpenAI API credential on Ask OpenAI. Verify model access, save and publish. Only then set `ASSISTANT_WEBHOOK_URL=https://n8n.srv2114397.hstgr.cloud/webhook/unityhome-assistant` in Vercel and redeploy. Test property facts and an agent handoff; it cannot book/confirm visits. Without a configured model credential the inventory fallback remains available.

## 6. Actual WhatsApp delivery monitoring

Keep the current Meta callback pointing at the existing CRM. The optional helper in `integrations/crm` can forward verified status metadata from that existing handler to `https://unityhomeservice.vercel.app/api/automation/receipts`, authenticated with the UnityHome shared secret. That helper still needs to be reviewed and installed in the CRM before this receiver gets real callbacks. It does not change the running CRM merely by existing in this repository.

The owner activity panel can then show actual sent/delivered/read/failed statuses and error codes. Email provider acceptance is recorded; email bounce/open tracking is not connected.

## Completion evidence required

- API `/api/automation` exists and requires owner/admin sign-in.
- A new consented website inquiry appears in the correct dashboard and triggers one n8n event.
- Customer and owner test emails arrive.
- WhatsApp arrives or a concrete provider delivery error is identified and resolved.
- A confirmed visit and a due follow-up each produce the correct event once.
- AI answers use inventory facts when the optional API credential is configured, and fall back cleanly otherwise.

Passing local tests or publishing n8n without completing these checks does not establish that the whole product is connected.

## Troubleshoot before creating another inquiry

A buyer account can submit inquiries but cannot open the sales dashboard. Sign in with the existing agency owner/team account to inspect the workspace. The client clears stale staff records and shows an access explanation when authorization fails; it does not change a buyer's role.

In the owner workspace, open Activity & delivery (or Brand & integrations > Message activity) and select **Check connection without sending**. This sends only a diagnostic marker, deliberately not a valid event ID, through the published webhook. The Claim node must deny it and route it to Reject Duplicate. No customer, property or inquiry data is included and no message should be sent.

- HTTP 401/403: check the shared Header Auth credential and published webhook. The Vercel secret is the raw random value; the n8n credential header is `Authorization: Bearer <that value>`. Such an early rejection may not create an execution entry.
- HTTP 404: check the Production URL and workflow publication.
- HTTP 5xx: check the n8n workflow, particularly Claim UnityHome Event and its credential.
- Unexpected JSON/HTML: check the workflow's response mode and Reject Duplicate response.
- Successful diagnostic: webhook authentication and the safe claim/reject path worked; this does not yet verify Gmail/WhatsApp sending.

Do not retry existing Unknown events or create repeated inquiries while diagnosing the connection. After rotating a shared secret in Vercel/n8n, older local environment snapshots may be stale; do not re-import an old snapshot over the newly rotated production secret.
