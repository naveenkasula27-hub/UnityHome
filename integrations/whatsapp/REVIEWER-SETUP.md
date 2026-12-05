# UnityHome reviewer setup and click paths

Prepared 6 December 2026. These instructions describe the code in this change, not an already-deployed release. Push/deploy it and run the acceptance checks below before pasting instructions into Meta.

## 1. Create the ordinary account privately

In an operator-only environment, set REVIEWER_EMAIL and REVIEWER_PASSWORD. The password must be 12–128 characters. Do not paste it into chat, commit it, include it in a recording or put it in a browser-prefixed variable. The script reads server/.env (ignored by Git) and shell environment; shell values take precedence. It is not an HTTP endpoint and does not read Vercel variables automatically from your local machine.

Ensure MONGODB_URI and MONGODB_DB_NAME target the same database as the production Vercel service. The default database name is unityhome. Run from the repository root:

```powershell
npm --prefix server run create-reviewer
```

The script creates an agency owner and isolated review workspace by default. Rerunning it for that email updates the password with bcrypt cost 12 and preserves the agency. It refuses to promote an existing buyer or move an existing account to another agency. No reviewer-specific login bypass, account expiry, payment requirement, verification step or public password-reset endpoint is added. Normal sign-in sessions expire after eight hours; the account itself does not expire.

Optional: set REVIEWER_AGENCY_ID to an existing **demo-only agency** to create a normal admin in it. That grants ordinary admin access to all data in that workspace, including its WhatsApp connection. Verify it contains only review/test data. Do not use a real-client agency. The script never copies client tokens or duplicates a connected phone across agencies. A fresh isolated workspace needs its own authorized WhatsApp connection before listing or sending templates.

After provisioning, remove REVIEWER_PASSWORD from any persistent local env file when it is no longer needed. Keep the credential privately in a password manager and enter it only in Meta's reviewer-access field. Verify the account login before submission. No reviewer credential was invented or account provisioned as part of this code change.

## 2. Final URLs and exact paths

| Feature | URL | Click path / expected behavior |
| --- | --- | --- |
| Sign in | https://unityhomeservice.vercel.app/login | Enter supplied email and password; no Google, OTP or magic-link step. |
| Workspace | https://unityhomeservice.vercel.app/dashboard | Sign in, then open workspace. |
| Connect WhatsApp | https://unityhomeservice.vercel.app/dashboard/settings | Brand & integrations → Connect WhatsApp with Meta (or Reconnect WhatsApp for an existing connection). Complete Facebook Login for Business / Embedded Signup. Select authorized assets and Finish. Return to Connected state with business number. |
| Templates | https://unityhomeservice.vercel.app/dashboard/templates | WhatsApp templates → Refresh templates. Server reads the connected account's Graph API message_templates; shows names, language, category, status and body. |
| Send approved template | https://unityhomeservice.vercel.app/dashboard/inbox | WhatsApp inbox → select test contact → Send approved template → choose name/language → fill numbered body variables → Send approved template. |
| New test contact | https://unityhomeservice.vercel.app/dashboard/inbox | Owner/admin: Start a template conversation → name and country-code phone → confirm actual opt-in → Open contact → send using the template form. This does not override STOP. |
| Incoming and reply | https://unityhomeservice.vercel.app/dashboard/inbox | Send from the coordinated recipient's WhatsApp to the connected business number → Refresh inbox → select conversation → Reply to customer → Send WhatsApp reply. Free text requires the inbound 24-hour window. |
| Connection checks | https://unityhomeservice.vercel.app/dashboard/settings | Brand & integrations → Check template approvals; then Check webhook subscription. These are read checks, not message delivery tests. |
| Privacy | https://unityhomeservice.vercel.app/privacy | Public, signed out. |
| Data deletion | https://unityhomeservice.vercel.app/data-deletion | Public email-based deletion instructions; not an automatic callback endpoint. |
| Terms | https://unityhomeservice.vercel.app/terms | Public, signed out; requires this release's server route and Vercel rewrite. |
| Meta callback | https://unityhomeservice.vercel.app/api/whatsapp/webhook | Meta verification GET and signed event POST, not a reviewer login page. |

Facebook Login for Business is used only for WhatsApp Embedded Signup. It does not replace UnityHome's email/password sign-in. Reviewer access to the app does not grant a Facebook role or access to the company's WhatsApp assets. Coordinate the Meta app-role or authorized business-account setup needed during review; do not share the operator's personal Facebook password.

## 3. Vercel and Meta checklist

### Authentication and database

- MONGODB_URI, MONGODB_DB_NAME, JWT_SECRET (32+ characters) and CLIENT_ORIGIN=https://unityhomeservice.vercel.app.
- Reviewer credentials are provisioning inputs only. They are not required in Vercel's running application after the account exists.

### WhatsApp platform

- WHATSAPP_PLATFORM_APP_ID=1857698158873163
- WHATSAPP_SIGNUP_CONFIG_ID=1138825352518320 (confirm still the selected configuration)
- META_GRAPH_API_VERSION=v27.0
- WHATSAPP_PLATFORM_VERIFIED=true (operator setup flag, not Meta approval)
- WHATSAPP_CLIENT_SIGNUP_ENABLED=true
- WHATSAPP_INBOX_REPLIES_ENABLED=true (enables manual text/template inbox sends)
- WHATSAPP_CLIENT_CONNECTIONS_ENABLED=false until the separate automation rollout is ready. Manual template sends do not switch n8n automation to client accounts.
- WHATSAPP_WEBHOOK_APP_SECRET: the SaaS app's secret, privately configured.
- WHATSAPP_WEBHOOK_VERIFY_TOKEN: privately configured, matching Meta's verification token.
- WHATSAPP_CREDENTIAL_KEY: existing backed-up 64-hex encryption key. Do not rotate it for this rollout.
- AUTOMATION_MODE=test and AUTOMATION_TEST_PHONE: restrict all manual sends to the configured recipient. Provide that restriction in reviewer instructions and coordinate the recipient. A reviewer cannot send to arbitrary phones while this mode is set. Do not silently switch to live to bypass it.

### Meta dashboard and account

- Keep SaaS app 1857698158873163 under Unitywebworks Technologies. Confirm required permissions and Tech Provider review status independently of Published.
- Facebook Login for Business: approved HTTPS domain and exact redirect URIs for the connection page, JavaScript SDK enabled and applicable OAuth toggles configured per current Meta instructions. Use the WhatsApp Embedded Signup configuration.
- Callback above; subscribe messages and account_update. Embedded Signup saves authorized Messaging account/WABA ID and phone number ID, exchanges authorization code server-side, subscribes account and encrypts credentials. Signature verification is HMAC-SHA256 over raw body bytes using the app secret; invalid signatures are rejected before database work. GET challenge checks the configured verify token.
- Correct connected account must contain supported APPROVED templates in the selected language and have a valid payment method for charged delivery. Pending/rejected templates cannot be sent. Supported manual sends: positional body variables with optional static text header/footer; media, buttons and named-variable templates are listed but not sent by this composer.
- Use contact hello@unitywebworks.com and the public policy URLs above. Confirm data-handling processor disclosures match enabled features. Current code uses Vercel, MongoDB Atlas/Mongoose and n8n hosted on Hostinger; it does not use Prisma. The privacy notice states that distinction rather than claiming Prisma receives data.
- Retain accurate permission descriptions and recordings. The product still does not create/edit/delete templates. If Meta requires template-creation evidence, listing and sending existing templates do not satisfy that specific requirement.

## 4. Post-deployment acceptance

1. Check signed-out /login, /privacy, /data-deletion and /terms. Confirm /terms is an actual policy, not the SPA fallback.
2. Log in with the provisioned review account and visit all dashboard URLs above. An unconnected isolated workspace should report connection required; it must not see another agency's data.
3. Use the connected demo workspace or complete authorized Embedded Signup. Show real connected number/account and current templates.
4. Send exactly one approved template to the configured opted-in test contact. Confirm actual WhatsApp arrival and delivery metadata, not merely accepted status.
5. Send one incoming test message and confirm it appears in the correct workspace. Reply inside the service window and confirm arrival.
6. Check opt-out, duplicate-send and access controls using designated test data. Local mocked-provider tests are not evidence of a live Meta send.
7. Paste the tested click paths and coordinated test-recipient restriction into Meta reviewer instructions. Finish data handling truthfully, then submit when the actual required evidence is complete.


## Validation for this change

- 89 server tests passed, including reviewer password hashing/idempotency, account isolation, template approval/parameter checks, duplicate-send protection, opt-out and webhook verification/signatures.
- Production client build passed. Headless Chrome checked email/password login fields, the template page, approved-template submission and inbox rendering on desktop/mobile, and all public policy routes against the built app with mocked API responses.
- Deployed /login returned HTTP 200 and its SPA entry; deployed /privacy and /data-deletion returned actual public policy HTML. Deployed /terms still returned the SPA at the time of this check; the new route requires deployment.
- Reviewer credentials were not configured, so the script was not run against a database and no reviewer account was created. No live Meta message, Embedded Signup change, Vercel setting change or n8n workflow activation was performed.
