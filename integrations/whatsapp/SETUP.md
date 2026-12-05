# UnityHome's independent WhatsApp receiver

For the integrated client connection screen, encrypted agency credentials and staff inbox, follow [CLIENT-CONNECTIONS.md](CLIENT-CONNECTIONS.md). The static mapping below is a platform-managed legacy receiver option; client mode instead resolves verified database connections by agency.

The sales CRM is not a UnityHome dependency. Its bridge has been reverted. Keep its existing Meta callback, App Secret, verification token, access token and database unchanged. If the optional `UNITYHOME_BASE_URL` / `UNITYHOME_WEBHOOK_SECRET` variables were previously added to the CRM, remove only those two optional variables when deploying the revert; the reverted CRM code no longer reads them.

UnityHome callback URL:

```text
https://unityhomeservice.vercel.app/api/whatsapp/webhook
```

## Platform setup

Use a dedicated Meta app for UnityHome before attaching live clients. Do **not** replace the existing CRM app's callback URL with this URL. The current shared-number outgoing tests remain useful, but do not prove this separate app receives its callbacks. Authorize the intended WhatsApp business account for the dedicated app using Meta's onboarding/subscription flow. A dedicated app may require additional permissions, business verification or onboarding setup; creating this endpoint does not complete those steps.

Set these private server-side Production settings in **unityhome_service**, then redeploy:

```dotenv
WHATSAPP_WEBHOOK_VERIFY_TOKEN=YOUR_NEW_RANDOM_SECRET_WITH_AT_LEAST_32_CHARACTERS
WHATSAPP_WEBHOOK_APP_SECRET=APP_SECRET_FROM_THE_DEDICATED_UNITYHOME_META_APP
WHATSAPP_WEBHOOK_ACCOUNTS=[{"agency_id":"YOUR_24_CHARACTER_AGENCY_ID","waba_id":"CLIENT_WHATSAPP_BUSINESS_ACCOUNT_ID","phone_number_id":"CLIENT_PHONE_NUMBER_ID"}]
```

These are separate from the existing n8n shared secret and the outgoing Meta access token. Do not paste a Bearer token into any of these three settings. The agency ID must belong to the client's actual UnityHome agency. A platform administrator must verify ownership before adding a mapping. Do not guess it or use a customer/lead ID. Add one object per authorized client account; duplicate WABA/phone pairs or malformed mappings disable processing. The app secret authenticates the dedicated Meta app, and the mapping scopes each receipt and reply to an agency.

In the dedicated Meta app, configure the callback URL and the same verification token, then subscribe to WhatsApp **messages** events for authorized accounts. Verify a challenge request, an invalid-signature rejection, and one live callback before considering it connected. Do not post sample signed payloads with real customer information from chat.

## Staff behavior and verification

Delivery metadata is matched to an outbound event/message ID within the mapped agency. Earlier statuses cannot replace newer read/delivery confirmation. Unknown message IDs and foreign accounts are ignored. Customers use WhatsApp's **Reply** action on a UnityHome message, or include their `UH-XXXXXXXX` inquiry reference. The sender and mapped agency must match; plain chats are never assigned by phone alone. Matched replies appear once in **Manage lead > Activity timeline**. A matched STOP/UNSUBSCRIBE/OPT OUT withdraws consent and cancels queued outreach for that lead. Attachments are not downloaded. This receiver does not send automatic replies or provide a two-way inbox composer.

Keep test mode on for the first end-to-end test. Send one inquiry through the authorized UnityHome app/account, read the message, refresh Message activity and verify the WhatsApp delivery status. Reply to that specific message and confirm exactly one timeline entry. Confirm the sales CRM still works independently. Do not claim live receipt/reply tracking until this test passes.

## Client onboarding scope

The existing demo sender remains unchanged while client mode is disabled. The integrated connection feature supports agency-owned outbound credentials and inbox replies when enabled, but Meta platform approval, real onboarding, templates and billing must be configured and tested before live client use. See CLIENT-CONNECTIONS.md.
# Review note — 5 December 2026

For UnityHome SaaS Messaging app `1857698158873163`, the callback is `https://unityhomeservice.vercel.app/api/whatsapp/webhook`. A callback beginning `https://unity-crm.vercel.app/` belongs to the separate sales CRM; verify the selected app ID before changing either app's callback. Do not move the Notifications app's callback merely because the SaaS app has moved business portfolios.

The receiver accepts the callback path with or without a trailing slash and verifies the exact raw request bytes before database work in either case. Previously, the slash variant passed the GET challenge but failed signed POST verification because the raw body was not captured. This is fixed in source; it does not explain a lack of POST requests on a correctly configured slash-free callback.

See `../n8n/README.md` for the two Messaging accounts observed on the same phone number and outbound account-selection settings. Webhook account IDs and provider message IDs must match the connected agency exactly; do not weaken that check or route by phone number alone to hide missing-message symptoms.
