---
title: A2P registration
description: Understand what A2P 10DLC is, why carriers require it, and what you need before you start.
category: Messaging & AI
order: 2
---

Prepare your real estate business's texting registration. AgentStack is the ISV software provider; each realtor workspace is a separate customer brand and campaign.

The current A2P wizard saves registration details only. It does not submit to Twilio or carriers, and it does not let you set carrier status. Do not treat a saved draft as submitted, approved, or ready to text. AgentStack's own Trust Hub profile is separate and does not replace your business registration.

## Before you start

Choose the legal business that will send the texts. Use the realtor customer's own legal name, address, and tax identity, never AgentStack's or another workspace's. A sole proprietor without an EIN follows the Low-Volume Sole Proprietor track (one number per brand); a business with an EIN follows the applicable standard track. Track eligibility and customer identity verification are determined for each customer.

## Numbered setup steps

1. Open the correct workspace, then its messaging settings and A2P registration section. Check the workspace name first, particularly if you help administer another agent’s account. Navigation wording can vary with your access; the section is in **Workspace Settings**. You should see fields including Business legal name, Business type, Support email, Support phone, and Website URL.
2. Enter Business legal name and select Business type. The screen offers Sole proprietor, LLC, Corporation, Partnership, and Nonprofit. Use the identity that matches the actual sender’s registration records. A brand nickname on your yard signs may differ from the legal entity; resolve that difference before proceeding instead of guessing which name a reviewer expects.
3. Complete Support email, Support phone, and Website URL. Use contact details your practice monitors and a public site representing the same business. Open the website yourself and check that a buyer can understand who is contacting them. Do not paste an authenticated CRM page or a draft page that a reviewer cannot access.
4. Write the Messaging use-case summary. Explain what the buyer or seller requested and what follow-up they receive: for example, a showing request followed by scheduling messages. Keep this specific to your actual process. Do not describe purchased-list prospecting as requested follow-up, and do not promise messages your current workflow cannot deliver.
5. Fill in Sample message 1, Sample message 2, and Sample message 3. Use fictional buyer names and addresses. Keep the examples consistent with the summary: a showing response, a requested listing update, and an appointment reminder are different from unrelated promotional blasts. Review consent and opt-out wording with your messaging provider. Your messaging provider can tell you the carrier’s current wording requirements.
6. Save your draft. The wizard stores an EIN securely when supplied and shows only a masked suffix after saving. Do not put tax details in free-text notes.
7. Check the number, legal identity, website, summary, consent process, and samples together. Save again after changes. Submission, live carrier status, and fee confirmation are not available in this version.

## Choosing a number path

Text registration attaches to a Twilio-hosted number. A number already connected in this workspace can be used for the saved draft. AgentStack-managed number provisioning and number port-in are not live yet, so the wizard will not create, purchase, or port a number on your behalf. You do not need to create a Twilio account to use AgentStack; managed texting is the intended customer path once it is available. If you already control a Twilio account, the current advanced connection screen accepts your own account and number. Never connect a sender used by another workspace. If your number is with a mobile carrier, landline provider, or other VoIP service, it cannot be registered until it has been ported to Twilio; the app does not yet submit or track port requests. Keep your existing provider service active until a future port completes.

Before enabling customer messaging, retain consent evidence for each recipient and honor opt-out requests promptly. The examples in the wizard should describe the messages you actually send after a person asks about a property, requests a showing, or opts into updates. Do not use a sample to describe a campaign you do not run, and do not send marketing texts to a purchased or scraped contact list. Keep the sender identity and opt-in explanation consistent across your public website, privacy policy, form, and campaign description.

## Common mistakes

**Brand/campaign mismatch:** the legal sender, website, campaign description, consent process, and sample texts should describe the same realtor customer business and use case. AgentStack's ISV profile is a separate parent profile, not the customer's brand.

Keep your existing follow-up process covered while the draft is being prepared. A connected Twilio number alone does not mean A2P registration is complete.

Next: [review your AI persona and human handoff](/help/ai-persona-setup).
