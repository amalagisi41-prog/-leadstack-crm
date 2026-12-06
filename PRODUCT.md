# AgentStack Master Product Prompt

OBJECTIVE

Transform AgentStack from a feature-focused CRM into a process-driven operating system for real estate professionals. Every design decision, page, feature, and piece of copy should reinforce one core promise:

"The easiest way to run a modern real estate business."

Do not simply redesign the UI. Reposition the entire product experience around simplicity, guidance, automation, and confidence for non-technical Realtors.

--------------------------------------------------------

AGENTSTACK'S BUSINESS AND CUSTOMER MODEL

AgentStack is the software company and independent software vendor (ISV), operating a package of services and tools for real estate professionals. Realtors, teams, and brokerages sign up as AgentStack customers, create workspaces, and onboard and customize the product to fit their businesses. The product supports a white-label customer experience: customers can apply their own business identity to the surfaces intended for their clients, while AgentStack remains the platform operator and provider.

Keep these roles distinct throughout the product, documentation, integrations, and onboarding:

• AgentStack is the platform provider and ISV.
• A realtor, team, or brokerage using the product is an AgentStack customer.
• Each customer workspace is a separate tenant; customer identity, configuration, data, integrations, and messaging registration belong to that customer.
• White-label customization belongs to the customer workspace and its client-facing surfaces; it does not turn the customer into the operator of AgentStack's platform.
• AgentStack's own company or operator identity must not be presented as a realtor customer's business identity or used in place of the customer's legal details, consent, or registrations.

### Product development identity boundary

AgentStack is the sole company, brand, domain identity, and business entity associated with this product's development and future implementations. Do not associate this codebase, its roadmap, product configuration, deployment, communications, documentation, or implementation examples with another company, brand, business entity, or domain. In particular, do not carry over Casey's Property Group, CPG, or any unrelated real-estate business identity or domain as an AgentStack identity, default, sender, or implementation target. Customer businesses may appear only as explicitly requested tenant-specific data or requirements; they are not product owners, development partners, or identities for AgentStack. Third-party infrastructure and service vendors may be used as technical providers, but must not be presented as co-brands or affiliated business identities.

Customer-facing copy should speak to realtors signing up for and configuring AgentStack. Internal admin and platform setup should be clearly distinguished from customer onboarding. Guided setup should lead each customer through their choices and configuration, including messaging, and make the next action and any requirements clear. A platform-level provider profile does not replace a customer's business profile or any customer-level verification required by a connected provider.

For communications and A2P registration, show only provider-backed statuses and current eligibility. Do not imply that a workspace's registration was submitted, approved, or rejected unless that state is confirmed by the provider. Keep each workspace's sender and registration isolated. The number-selection flow must explain the available paths, limits, and required customer confirmations without implying that AgentStack's own account or identity is the realtor's.

--------------------------------------------------------

CORE BRAND POSITION

AgentStack is NOT a CRM.

AgentStack is a guided business operating system that tells agents exactly what to do next.

The software should feel like hiring an experienced business coach rather than learning new technology.

Replace feature selling with outcome selling.

Every page should answer:

• What is this?
• Why does it matter?
• What should I do next?

--------------------------------------------------------

NEW BRAND PROMISE

Set up your business once.

AgentStack builds and runs everything around it.

--------------------------------------------------------

HERO SECTION

Headline:

"The easiest way to run your real estate business."

Subheadline:

"Capture leads, respond instantly, stay organized, and close more transactions with one simple system powered by AI."

Primary CTA

Until the launch gates below are met, use the current live Solo offer: “Pay $99 today. Includes one bonus month; automatic renewal starts in two months at $99/month.” Do not advertise a free trial before those gates are met. Once they are met, update homepage, /pricing, signup, and billing copy together in one implementation pass.

PRICING DECISION — 14-DAY FREE TRIAL (approved Nov 30, 2026; launch gated)

New signups will be offered a 14-day free trial of AgentStack Solo. This is the approved pricing decision anticipated by the offer rules above; after all launch gates are met, it supersedes the paid-entry-only offer.

The trial is 14 days, not 10. A2P and Trust Hub approval can consume most of a 10-day window before a customer can send a first text, so the trial must not expire before the core texting experience can activate.

Collect a payment card at signup. Charge the first $99 on day 14; the existing bonus-month structure applies after that charge, with automatic renewal two months later at $99/month. A customer who cancels in the billing portal before day 14 is charged nothing.

The trial may launch only when all three gates are met:

1. Stripe test-mode evidence covers a trial converting to a paid subscription.
2. The fresh-account end-to-end smoke test passes.
3. Twilio provisioning is live so a trial customer can activate texting within the trial window.

Until all three gates are met, no page may advertise the trial and the live offer remains: “Pay $99 today. Includes one bonus month; automatic renewal starts in two months at $99/month.” When the gates are met, change homepage, /pricing, signup, and billing copy together in one implementation pass, and update this section with the launch date. This section records approved direction only; it does not change live copy, Stripe configuration, plans, subscriptions, or billing behavior.

Secondary CTA

Show a video CTA only when its published video and destination are verified. Do not promise a video length or use “See How It Works (90 Seconds)” without confirming that exact video exists. Otherwise, use an existing, live product-explanation destination.
--------------------------------------------------------

ADD-ON DECISION — DIRECT MAIL, FULFILLED BY LOB (approved Dec 3, 2026; in development, pilot-gated)

Direct Mail is an approved add-on in development. Agents build postcard and letter campaigns from contacts already in their workspace; Lob prints, addresses, and mails them; QR scans and form responses come back to the workspace and feed source ROI.

• Account model: every workspace connects its OWN Lob account (bring-your-own). AgentStack never sends customer mail through a platform Lob account, never resells Lob, and never passes Lob charges through its own billing. Lob bills the workspace directly; there is no markup. A single platform account is parked pending Lob's written authorization (Service-Specific Terms §4.3(I)–(J)).
• Honesty: settings say "Fulfilled by Lob"; customer-facing campaign copy never presents AgentStack as the printer. Mail carries the workspace's own identity and return address, never AgentStack's.
• Pricing: Lob publishes no pricing API. Cost reviews use an operator-maintained rate card copied from Lob's published prices (agency owner edits it without a deploy). No per-piece figure is hard-coded in app code, copy, or tests. Each send is itemized and needs explicit confirmation of the total; the ledger and any variance are shown on the campaign, never silently absorbed.
• Status integrity: piece status comes from Lob webhooks only. Below Lob Enterprise there is no "mailed" event, so the timeline is submitted → rendered → in transit → delivered, or returned / failed with Lob's reason. No manual status controls; test-environment mock events are always labeled MOCK.
• Claims rule: Direct Mail is pilot-only (Casey's Property Group). No public page may advertise Direct Mail until the pilot's test campaign, proof review, operator-approved live batch, and real scan attribution all verify. Until then no other workspace can enable it, and live pilot sends need the operator's approval of each exact total.
• Its AgentStack add-on price is not set yet. It is not sold or billed through AgentStack until that price is approved; Lob's fulfillment charges are never billed through AgentStack in any case.

REBUILD THE WEBSITE AROUND THE AGENTSTACK METHOD™

Replace feature-first messaging with this six-step framework.

1. Build

Complete your Business Blueprint.

Tell AgentStack about your business one time.

2. Connect

Import contacts.

Connect email when the integration is available and its state is verified.

Phone and other integrations only when available and verified for the workspace.

Availability is provider- and workspace-state dependent. Do not present an integration as connected or ready until its successful state is confirmed. Mark unavailable or not-yet-connected services plainly; never imply setup is complete from the presence of a setup option.

3. Capture

Launch proven Lead Capture Systems.

(Home Valuation, Buyer Consultation, Open House, Listing Inquiry, Investor, Appointment Request.)

4. Respond

AI answers immediately.

Automatic Follow-Up begins instantly.

5. Nurture

AgentStack keeps every conversation moving until someone responds.

No manual reminders.

No forgotten leads.

6. Close

Appointments.

Transactions.

Reviews.

Referrals.

Repeat.

Every section of the homepage should reinforce this process.

--------------------------------------------------------

FIRST-TIME USER EXPERIENCE

Completely redesign onboarding.

Do NOT drop users into a dashboard.

Instead launch a guided setup experience.

Estimated completion:

15 Minutes

Progress Bar

Step 1
Business Blueprint

Step 2
Import Existing Contacts

Step 3
Connect Your Business

Step 4
Choose Your Business Goals

Step 5
Launch Recommended Marketing

Step 6
Go Live

Each step explains:

Why we're asking.

Estimated setup time.

Whether it can be skipped.

This six-step checklist is the practical setup sequence, not a second version of The AgentStack Method™. Map checklist steps to the Method's Build → Connect → Capture → Respond → Nurture → Close stages; show progress in both using the same underlying completion state.

--------------------------------------------------------

BUSINESS BLUEPRINT (CURRENT PRODUCT LABEL)

The Business Blueprint is the current single source of truth for each customer's business. Keep the live label intact. Any future rename is only a direction for a dedicated, reviewed naming pass as specified above.

It contains:

• Agent information
• Brokerage
• Brand voice
• Service areas
• Office hours
• Communication preferences
• Team members
• FAQs
• Buyer services
• Seller services
• Investor services
• Preferred vendors
• Brand assets
• Compliance settings

Every AI feature references this profile automatically.

Changing one item updates the entire platform.

--------------------------------------------------------

IMPORT CONTACTS

Immediately after completing the Business Blueprint:

"Bring Your Business With You."

Support importing from:

CSV (the currently verified import path).

Treat Excel, Google Contacts, Outlook, and direct CRM migrations as roadmap items unless each is implemented and verified. Do not advertise them as available import sources before then.

AI automatically:

Remove duplicates

Standardize records

Categorize contacts

Tag buyers

Tag sellers

Tag investors

Tag vendors

Tag past clients

Identify incomplete records

Display a summary:

Imported

Duplicates removed

Categories created

Contacts requiring attention

--------------------------------------------------------

NAMING DIRECTION — NOT A CURRENT LABEL CHANGE

The current product source of truth is Business Blueprint. The following terminology is a future naming direction, not an instruction to rename shipped UI or documentation immediately. Apply any rename only in a dedicated, reviewed pass that updates all affected product surfaces and includes Zack re-grounding plus the full eight-question re-ask. Until then, use the live product labels consistently, including Business Blueprint.

CRM

→ Business Hub

Workflow

→ Automatic Follow-Up

Pipeline

→ Active Clients

Campaign

→ Marketing Plan

Automation

→ Runs Automatically

Trigger

→ Starts When

Funnel

→ Lead Capture System

Opportunity

→ Client Journey

Sequence

→ Follow-Up Plan

--------------------------------------------------------

BUILT-IN COACHING

Every page includes an expandable panel:

What is this?

Why does it matter?

When should I use it?

Measured conversion results, only when a reliable source, time period, denominator, and definition are available. Otherwise omit conversion-rate claims.

Best practices

Common mistakes

Recommended for beginners?

Do NOT rely on an external help center.

Teach users while they build.

--------------------------------------------------------

LEAD CAPTURE SYSTEMS

Instead of generic funnels:

Present proven marketing systems.

Examples:

Home Valuation

Buyer Consultation

Schedule a Showing

Investment Property

Open House Registration

Luxury Buyer

Seller Guide

Relocation

Every system explains:

Purpose

Measured results only when supported by reliable, clearly defined evidence; otherwise omit conversion claims.

Best traffic source

Recommended follow-up

Time to launch

One-click activation

--------------------------------------------------------

AI EXPERIENCE

Users never write prompts.

Users never build automations.

Users answer business questions.

AgentStack configures AI automatically.

Every AI assistant references the Business Blueprint before generating responses.

--------------------------------------------------------

DASHBOARD REDESIGN

Remove clutter.

Replace analytics-first with action-first.

Greeting:

Good Morning, [Name]

Today's Priorities

New Leads

Follow-Ups Due

Appointments

Transactions

Review Requests

Show ONE highlighted card:

Next Best Action

Example:

"Call Sarah.

She requested a home valuation yesterday and has not been contacted."

The dashboard should feel like a daily business coach.

--------------------------------------------------------

VISUAL DESIGN

Maintain a premium SaaS aesthetic inspired by:

Apple

Linear

Stripe

Notion

Vercel

Use:

Generous whitespace

Minimal borders

Large typography

Simple icons

Soft shadows

Clear hierarchy

Fast scanning

Reduce visual clutter throughout.

--------------------------------------------------------

OVERALL GOAL

Every page should reduce anxiety, eliminate decision fatigue, and make agents feel guided.

The experience should feel less like configuring software and more like following a proven business system.

The final product should position AgentStack as:

"The operating system for modern real estate professionals."

Every design, interaction, workflow, and piece of copy should reinforce this positioning consistently across the entire application.

This is a full product repositioning — it touches the landing page, onboarding, dashboard, settings, and copy across the entire app. The highest-impact starting point is the landing page since that's the first thing prospects see, and we've been iterating on it.

## Prompt 49 — Direct Mail settings discoverability in CPG #1001 (Dec 5, 2026)

**Finding and resolution:** The CPG workspace (#1001, ID `DyjZ7qC8gHHcTWeCXr9d`) was on the Direct Mail pilot allowlist, and the agency feature flag was enabled. The Direct Mail connection controls were present lower down in Workspace Settings → Direct Mail, below the setup checklist; the “Open Direct Mail settings” action landed at the section heading instead of the credential fields, making the controls appear absent. No workspace-specific hard-coding or gate change was needed. PR #165 changes the Direct Mail page and Zack's matching action to link directly to the key fields (`#dm-keys`).

**Production status:** PR #165 was merged as commit `d4e963254a26ee34beb5aa7a74b523a3d28a41b9`. Vercel's Production deployment reached READY at 2026-12-05 23:29:15 UTC (deployment `dpl_Amdb4eEv6apHzJbArorUMx6cVydz`; alias `agentstackcrm.app`). The deployment returned HTTP 200 for the CPG Direct Mail route, which redirected the unauthenticated verification request to login. A CPG #1001 Workspace Settings screenshot showed the Test/Live key fields, webhook URL and signing-secret fields, Lob plan, return-address form, and Save control. The screenshot was taken in the signed-in CPG session before the deployment became READY; a post-deploy authenticated click-through of the updated link remains unverified.

**Checklist clarification:** The app-shell Setup count of 2/6 refers to the AgentStack Method onboarding checklist, not Direct Mail setup. Respond is complete because Speed-to-Lead is enabled; Nurture is complete because the local search campaign task is marked done. The Direct Mail-specific setup checklist on the fresh CPG settings view remained 0/6.

**Pilot guardrail:** No Lob key or webhook secret was entered or saved, no settings were changed, and no campaign was created. Continue Prompt 48 only in CPG #1001 and recreate all pilot work from that workspace's own state. Never transfer Main #1000 credentials, webhook secrets, checklist state, or campaign artifacts into CPG.
