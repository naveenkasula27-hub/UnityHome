# Client-owned WhatsApp connections and inbox

UnityHome now includes **Brand & integrations > Connect your business WhatsApp** and a **WhatsApp inbox** dashboard tab. These are independent of the sales CRM. Client staff do not configure n8n or receive access to another agency's credentials. A successful local build does not prove Meta onboarding is activated.

## Platform owner: finish Meta activation once

Use a dedicated UnityHome Meta app. Do not edit the existing CRM app's callback. Follow Meta's current Embedded Signup v4 implementation and Tech Provider onboarding documentation:

- https://developers.facebook.com/documentation/business-messaging/whatsapp/embedded-signup/implementation
- https://developers.facebook.com/documentation/business-messaging/whatsapp/embedded-signup/onboarding-customers-as-a-tech-provider

Complete the applicable Tech Provider/business verification, permissions/App Review, app ownership, privacy/data handling and approved-domain setup in Meta. This code cannot complete those account actions or demonstrate approval. Configure Facebook Login for Business for WhatsApp Embedded Signup v4 and retain its Configuration ID. Add the HTTPS UnityHome production domain to Meta's allowed domains and valid redirect URIs. The SDK sends the code directly to UnityHome for server-side exchange; it is never logged. The normal Cloud API flow is supported here; WhatsApp Business mobile-app coexistence onboarding is not enabled by this implementation.

In **unityhome_service > Production environment variables**, configure these privately:

```dotenv
WHATSAPP_PLATFORM_APP_ID=DEDICATED_UNITYHOME_APP_ID
WHATSAPP_SIGNUP_CONFIG_ID=FACEBOOK_LOGIN_FOR_BUSINESS_CONFIGURATION_ID
WHATSAPP_WEBHOOK_APP_SECRET=DEDICATED_UNITYHOME_META_APP_SECRET
WHATSAPP_WEBHOOK_VERIFY_TOKEN=YOUR_NEW_RANDOM_VERIFY_TOKEN_AT_LEAST_32_CHARACTERS
WHATSAPP_CREDENTIAL_KEY=YOUR_NEW_RANDOM_64_CHARACTER_HEX_ENCRYPTION_KEY
META_GRAPH_API_VERSION=v27.0
WHATSAPP_CLIENT_CONNECTIONS_ENABLED=false
WHATSAPP_CLIENT_SIGNUP_ENABLED=false
WHATSAPP_PLATFORM_VERIFIED=false
```

Generate the encryption key once using `node -e "console.log(require('crypto').randomBytes(32).toString('hex'))"` in your private terminal. Keep a secure backup. Changing it makes stored tokens unreadable and requires reconnecting the accounts. Do not reuse the Meta access token or webhook/n8n secret as this key.

Deploy, then configure and verify the dedicated Meta app callback:

```text
https://unityhomeservice.vercel.app/api/whatsapp/webhook
```

Subscribe the app to the appropriate WhatsApp webhook fields, including messages and Meta's required onboarding events. Once the platform prerequisites and callback are verified, enable a controlled signup pilot with `WHATSAPP_CLIENT_SIGNUP_ENABLED=true` and `WHATSAPP_PLATFORM_VERIFIED=true`, keeping `WHATSAPP_CLIENT_CONNECTIONS_ENABLED=false` and `AUTOMATION_MODE=test`. Redeploy. This enables signup, account inspection and verified incoming inbox updates while preserving the existing n8n WhatsApp sender. Client-account automation remains disabled. Staff inbox replies can be enabled independently with `WHATSAPP_INBOX_REPLIES_ENABLED=true`; this preserves the current n8n automation sender. Restrict testing to Meta app-role users while App Review is pending; these operator flags do not grant Meta permissions or prove approval. For connected accounts, database account ownership supersedes the legacy static `WHATSAPP_WEBHOOK_ACCOUNTS` mapping; clients do not edit that JSON.

Only after a pilot agency has connected and its templates and messaging eligibility are ready, enable `WHATSAPP_CLIENT_CONNECTIONS_ENABLED=true` to switch sending. This remains a global sending switch: all agencies that need WhatsApp must have ready connections before migration. Existing deployments with that flag already true retain their signup behavior without requiring the new signup flag.

**Important migration:** client mode routes WhatsApp sends directly through each agency's encrypted credentials. The existing n8n workflow continues email handling and sees `whatsapp:null` for these events, so its existing WhatsApp branch is skipped. It never receives a client token. Confirm your published workflow retains the provided `Needs WhatsApp` boolean and skip path. With client mode disabled, the already tested shared demo sender continues unchanged. Do not enable client mode until the pilot agency is ready to connect; a missing client connection will fail only its WhatsApp channel rather than fall back to the demo number.

## Agency owner: connect and prepare notifications

Open Brand & integrations, then **Connect WhatsApp with Meta**. Complete Meta sign-in, grant the intended account access and finish the flow. For a newly registered Cloud API number provide a six-digit registration PIN; for a connected Cloud API number leave it empty. The server verifies that the selected number belongs to the authorized WABA before subscribing the app or storing an encrypted token. A phone number already linked to another agency cannot be reassigned through this screen.

The connection panel reports the number, incoming-update time, available expiry information and compatible approved templates. It checks the existing three exact template names and positional body counts. Required media headers, named variables or dynamic buttons are not treated as ready. Template approval, correct wording/order, billing and messaging eligibility still need validation in the client's own Meta account. **Check template approvals** refreshes that information; the app does not automatically create or approve templates.

If dashboard test webhooks succeed but real messages do not arrive, the owner can use **Check webhook subscription**. This performs a read-only Meta `GET /{WABA_ID}/subscribed_apps` using the agency's encrypted token on the server. It reports whether the configured platform app is subscribed, whether a custom callback override exists, and the last verified incoming update. It does not change subscriptions, send messages, expose other subscribed apps, or prove app publication, field subscriptions or actual delivery. A paginated list that does not include the app is reported as inconclusive rather than absent.

Tokens are AES-256-GCM encrypted with agency-bound authenticated data and omitted from all public responses. Owner/admin accounts can reconnect or disconnect their agency. Disconnect clears the local encrypted credential and stops processing incoming updates for that connection; it keeps the conversation history and does not revoke other apps' tokens or unsubscribe shared assets in Meta. Authorizations may expire or be revoked; reconnect when required.

## Inbox behavior

Staff can list their agency's inquiries and select a conversation. Agents see assigned or currently unassigned leads and the agencyâ€™s unassigned direct WhatsApp conversations. The thread shows inbound text, staff replies, automation update summaries and delivery states; summary rows are not literal rendered copies of approved Meta templates. Replies to website inquiries require a matching sender plus a quoted outbound message or an explicit inquiry reference. Other incoming chats on the dedicated, verified agency number open a separate inbox conversation without inventing a website customer or granting marketing consent. These conversations are scoped to the connected agency and phone; they do not import chats from the sales CRM.

Free-text replies require consent and an inbound message within the last 24 hours. Outside that window, the UI directs staff to approved inquiry/follow-up templates. Test mode still restricts sends to the configured test phone. Requests use stable send IDs and an atomic conversation lease. An ambiguous provider/network response remains unknown and blocks another inbox send until a verified delivery update resolves it or an administrator investigates; it is never blindly retried. A matched STOP cancels pending outreach and removes consent. Attachments are not downloaded. Polling refreshes the selected conversation every 15 seconds while visible.

## Live acceptance checklist

1. Confirm the CRM remains separate and its existing account behavior is unchanged.
2. Complete one actual Embedded Signup connection with the dedicated app, checking its app permissions, account subscription, phone registration and payment readiness.
3. Verify a client token is absent from API responses, browser storage, logs and n8n execution payloads.
4. Send a new test inquiry through that connected agency and verify exactly one WhatsApp message and expected emails.
5. Read the message, use WhatsApp's Reply action, then see that reply in the UnityHome inbox.
6. Send one staff response inside the customer-service window and confirm receipt and delivery status.
7. Verify another agency cannot read or send into this conversation; automated isolation checks are included.
8. Check opt-out and unknown-result handling using dedicated test contacts. Keep client live sending disabled until these tests and per-client template/billing prerequisites pass.

Local development tests do not establish production readiness. On 5 December 2026 the operator confirmed actual incoming messages and a staff reply arriving on the personal test phone through the connected SaaS app. Template automation, billing and external-client App Review remain separate acceptance checks; see LAUNCH-STATUS.md.

## Test inbox replies without switching automation

Set `WHATSAPP_CLIENT_SIGNUP_ENABLED=true`, `WHATSAPP_INBOX_REPLIES_ENABLED=true`, and keep `WHATSAPP_CLIENT_CONNECTIONS_ENABLED=false`. Redeploy after changing production configuration. Staff can reply within the customer reply window using the connected agency account; automation continues through its current n8n sender. Existing consent, agency access, test-recipient restrictions and uncertain-send protections still apply. Keep `AUTOMATION_MODE=test` and the intended test phone configured during testing. Template approvals are checked separately and this setting does not approve templates or Meta permissions. Setting the existing global client sending flag to true also enables inbox replies for backward compatibility.
