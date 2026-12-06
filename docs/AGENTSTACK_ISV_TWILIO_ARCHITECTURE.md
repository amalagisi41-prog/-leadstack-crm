# AgentStack ISV and Twilio customer model

## Master prompt correction

AgentStack is a software provider (ISV) serving independent realtor customers. A realtor workspace is a Twilio customer tenant. The platform's Trust Hub Primary Customer Profile represents AgentStack as an **ISV Reseller or Partner**; it is a parent ISV profile and is not the brand identity for any realtor workspace. Each workspace registers its own customer profile, brand, campaign, and Twilio-hosted sender using that customer's legal identity and eligibility. AgentStack's operator identity, EIN, Persona verification, and Trust Hub approval must never be substituted for a customer's information.

The operator must complete the platform's own identity and compliance steps. Customer onboarding and A2P registration are separate: a customer must provide their own legal business details and complete any customer-level verification required by Twilio/TCR. A customer without an EIN may qualify for the Low-Volume Sole Proprietor track (one number per brand); an EIN-bearing customer follows the applicable standard track. Do not assume every EIN customer is eligible for the same standard sub-track; use current Twilio/TCR eligibility and fee data at submission time.

Each customer workspace must use a separate Twilio subaccount, sender number, Messaging Service, profile, brand, and campaign. Never send customer traffic through the platform root account or share a sender across workspaces. Provisioning, purchases, carrier submissions, and fees require truthful product state and the confirmations defined in the Twilio provisioning prompt. BYO Twilio credentials are an advanced customer-owned alternative, not the default onboarding path. Store credentials only in the server-side secret store.

## Current implementation truth

- The A2P wizard collects and saves a customer workspace draft; it does not create Twilio subaccounts, buy numbers, submit profiles/brands/campaigns, fetch fees, or sync carrier status.
- Managed provisioning and carrier submission must remain clearly marked unavailable until their end-to-end integration is implemented and verified.
- Workspace SMS sends now require that workspace's own configured Twilio credentials and sender. Platform environment credentials do not count as a workspace sender.
- This document is the repository-local correction because a matching Master Prompt document was not found in the connected Drive search. Incorporate this text into the external master prompt when that file is located.

## Product guardrails

- Never claim a customer is submitted, in review, approved, or rejected without a live Twilio/TCR state for that customer's registration.
- Derive A2P eligibility and track from the realtor customer's own business identity and current provider rules, not the ISV parent profile.
- For Sole Proprietor track, enforce the one-number-per-brand limit across provision, port-in, and BYO connection paths.
- Keep number choices explicit: AgentStack-managed new number, advanced customer-owned Twilio number, port from another carrier, or continue without SMS. A non-Twilio-hosted number cannot be registered until ported.
- Do not represent an external/manual status as authoritative provider status.
- Keep Review Requests Log only and preserve existing pricing, plans, and subscriptions.
