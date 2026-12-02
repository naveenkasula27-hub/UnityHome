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

The successful old-app WhatsApp tests do not establish that the dedicated SaaS app is ready. Verify actual messaging and template-management capabilities through this new app, then record the evidence Meta asks for. The current client connection feature checks approved templates; it does not implement creating templates. Do not record a fabricated or simulated production success or claim this capability is finished merely because the local signup/inbox tests passed. Follow the current instructions shown for each requested permission in this app's review panel.
