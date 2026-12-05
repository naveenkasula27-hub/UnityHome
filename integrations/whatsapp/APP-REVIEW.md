# Meta app review settings

App: **UnityWebWorks SaaS Messaging**, ID **1857698158873163**. Operator brand and public privacy/deletion contact confirmed by the operator: **UnityWebWorks**, **hello@unitywebworks.com**. This address forwards to the operator's Gmail; the public pages use only the brand address.

## Settings after deployment

- App contact email: `hello@unitywebworks.com`
- Icon: `server/public/app-icon.png` (1024×1024 PNG, generated from the editable app-icon.svg)
- Privacy Policy URL: `https://unityhomeservice.vercel.app/privacy`
- Data deletion: select the **instructions URL** option and enter `https://unityhomeservice.vercel.app/data-deletion`. Do not present this as an automated deletion callback API.
- Category: choose the available business/software category that describes the actual product, such as Business and Pages if shown.

The policy pages are public server-rendered HTML, require no login or database startup, and include `hello@unitywebworks.com`. The explicit Vercel rewrites keep these URLs out of the SPA fallback. The icon is an original UnityWebWorks-style monogram, without Meta/WhatsApp brand assets; the operator should review it before uploading and may use another brand-owned icon meeting Meta's size rules.

## Operator review before publishing

Read `server/src/legal.js` and confirm that the descriptions of current providers, retention, access restrictions, enabled features and request handling match actual practice. Future clinic/school/salon data processing is not automatically covered by this UnityHome notice; add accurate product-specific terms before collecting that data. The page describes a manually handled deletion request at the confirmed contact inbox, not an implemented automated erase endpoint. Ensure that inbox is monitored and legitimate requests are fulfilled. Published text and local tests do not guarantee Meta approval or completion of legal obligations.

After push and a Ready production deployment, open each public URL while signed out and check it loads the actual policy/instructions (not a login, 404 or application home page) before entering it in Meta. Review `https://unityhomeservice.vercel.app/app-icon.png` as well. Then complete the app's remaining review fields and evidence.

## Video evidence is still pending

The successful old-app WhatsApp tests do not establish that the dedicated SaaS app is ready. Verify actual messaging and template-management capabilities through this new app, then record the evidence Meta asks for. The client connection checks compatible automation templates, the WhatsApp templates page lists templates from Graph API, and the inbox can send supported approved templates. Creating templates is not implemented. Do not record a fabricated or simulated production success or claim this capability is finished merely because the local signup/inbox tests passed. Follow the current instructions shown for each requested permission in this app's review panel.


## Reviewer instructions draft — current UnityHome functionality

Use these instructions only after testing the provided reviewer login. Enter the temporary reviewer credentials privately in Meta's reviewer-access fields; never put them in Git, this document, a video, or chat. Use a dedicated test workspace and test contact, without real customer data. Verify the reviewer can complete the documented steps before submission.

1. Sign in to the UnityHome production dashboard at https://unityhomeservice.vercel.app using the supplied review account.
2. Open Brand & integrations to view the test workspace's connected WhatsApp number and template approval status.
3. Open WhatsApp inbox and select the designated test conversation. From the review team's WhatsApp test contact, send a new message to the connected number to open the reply window, then refresh the inbox.
4. Enter a reply in UnityHome and select Send WhatsApp reply. Show the same text arriving on the recipient's WhatsApp and inspect its delivery status. The deployment restricts sends to the configured test recipient while AUTOMATION_MODE=test; coordinate the recipient before recording or reviewer testing. Do not claim unrestricted reviewer phone access.
5. Open Brand & integrations and select Check template approvals. UnityHome reads approved templates from the agency's authorized Messaging account. This action does not create a template or prove message delivery.
6. Demonstrate an automated inquiry, visit confirmation and scheduled follow-up only after the connected account's templates are approved, billing is ready and the controlled migration tests pass. Existing n8n sender success is not evidence that connected-client template sending passed.

Messaging permission description draft: UnityHome allows authorized property agency staff to receive customer WhatsApp messages and reply inside their own workspace. Each agency connects its business number through Meta Embedded Signup. The messaging permission is used to send staff replies within the customer-service window and, when enabled and approved, inquiry acknowledgements, site-visit confirmations and follow-ups to contacts with applicable consent. Access is scoped to the agency; client tokens stay encrypted on the server.

Management permission description draft: UnityHome uses this permission to verify the agency's authorized WhatsApp account and phone number, inspect compatible message templates and subscribe the app to that account's webhooks during onboarding. Describe only the capabilities demonstrated by the submitted recording. The current product lists account templates and sends supported approved templates from the inbox; it does not have template creation, editing or deletion controls.

### Recording checklist

- Messaging: show the real UnityHome UI, the message action and the matching receipt in WhatsApp. Hide passwords, tokens, app secrets and unrelated customer conversations.
- Management: follow the exact instructions currently displayed by Meta. The operator's panel asks for a separate recording of template creation. A Manager-only recording or template-list refresh must not be presented as template creation through UnityHome. This requirement remains open until the applicable flow and evidence are implemented or Meta confirms alternative evidence is accepted.
- Show actual connected-account IDs where needed, without recording credentials. Do not use the Notifications app's old delivery as proof for SaaS Messaging.
- Complete the remaining Data handling and Reviewer instructions questions based on actual operations. Meta publication, business verification and permission approval are separate states.


For the current reviewer account script, final URLs, manual-template workflow and required configuration, use [REVIEWER-SETUP.md](REVIEWER-SETUP.md). Do not submit older instructions that omit the supported manual template sends.
