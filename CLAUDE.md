# AgentStack CRM

> **Product vision:** see [PRODUCT.md](PRODUCT.md) for the AgentStack Master Product Prompt — the north-star design principles, navigation vocabulary, onboarding philosophy, and success criteria that every feature should align with.
>
> **IDX strategy:** see [IDX-STRATEGY.md](IDX-STRATEGY.md) for the IDX compliance model (why every sub-account must connect its own IDX Broker key — never a shared feed), the "done-for-you" IDX concierge onboarding opportunity, and IDX-related positioning against competitors.

## Audience for this document

This file is written for **the buyer who just generated their own repo from the AgentStack template** (`Claude-Code-Pro-Camp/agentstack-agency` → "Use this template"; see SETUP.md Phase 1) and is setting it up — usually with Claude Code's help. Their repo is a standalone copy in their own GitHub account, with no upstream link back to the template. The landing page is a white-label CRM template the buyer brands as their own (via `CUSTOM_BRAND` in `src/config/landing.ts`). The buyer's deployment becomes their product, not "AgentStack".

Everywhere you see `AgentStack` referenced below, that's just the name of the repo + codebase you're working with — substitute the buyer's brand wherever it appears.

## Project Overview
A production-ready, all-in-one CRM styled after GoHighLevel and HubSpot, scoped for small teams. Buyers self-host, brand it as their own, and sell to their clients however they like.

The codebase ships with every core surface already functional: contacts, pipeline, calendar, tasks, forms (with public hosted pages + iframe embed), reports, global search, shared-sender email + SMS, plus AI Agents — one persona per client sub-account answering across **Web Chat, SMS, WhatsApp, and Voice (inbound)**, and proactively dialing out via **Outbound Voice** (single click-to-call + bulk campaigns). All external dependencies are user-provided credentials; the repo contains no embedded secrets.

## Auth & Tenancy Model

AgentStack is a **GHL-style multi-tenant CRM**: an agency operator owns one or more **sub-accounts**, each an isolated workspace with its own contacts, deals, pipeline, etc. Sub-accounts are URL-scoped at `/sa/[subAccountId]/...`.

### Hierarchy

- **Agency** (`agencies/{agencyId}`): top-level tenant. One per deployment in v1. Owner is the first signup.
- **Sub-account** (`subAccounts/{subAccountId}`): a workspace inside an agency. Holds the per-client data.
- **Membership**: `subAccounts/{saId}/subAccountMembers/{uid}` rows track who can access each sub-account and at what role.

### Roles

- **agencyOwner** — the bootstrap user. Implicit `admin` inside every sub-account in their agency. Manages billing.
- **subAccountAdmin** — manages members + settings of one sub-account. Full read/write inside it.
- **subAccountCollaborator** — read/write data inside one sub-account. No member management.

### Claims & rules

- Custom claims (set by `/api/auth/signup` and `/api/auth/refresh-claims`): `{ role, status, agencyId, agencyRole }`. All scalars — JWT size cap forbids per-sub-account membership lists.
- Per-sub-account memberships live in Firestore. Rules read them via `get()` once per request.
- Agency-owner shortcut: rule passes on claim comparison (0 `get()`s) when `agencyRole == "owner"` and `agencyId` matches the doc's agency.

### First signup → agency owner

`/api/auth/signup` runs a transaction on `appConfig/main`. If it doesn't exist, the signing-up user (gated by `BOOTSTRAP_ADMIN_EMAIL`) becomes the agency owner; the route mints an agency, a default "Main" sub-account, owner+admin memberships, and the user's claims. Subsequent signups must match an unrevoked, unaccepted `invites/{auto}` doc that names a specific sub-account + role.

### Tenancy keys on every doc

Every doc in `contacts`, `deals`, `tasks`, `events`, `forms`, `usage` carries:
- `agencyId` (for the agency-owner shortcut in rules)
- `subAccountId` (the primary tenancy key, used in client `where()` queries)
- `createdByUid` (audit only)

Subcollections (`contacts/{id}/notes`, `forms/{id}/submissions`, etc.) inherit tenancy via the parent — rules read the parent's `subAccountId`.

### Removal

Removing a member from a sub-account sets the membership doc's status to `removed` and drops the user's `userMemberships` index entry. If the user has no other active memberships and no agency role, their `users/{uid}.status` flips to `removed`, custom claims update to `status: "removed"`, and the Firebase Auth user is disabled. AuthContext force-signs-out on next page load.

### Routing

- `/agency` — agency landing page with sub-account picker.
- `/agency/sub-accounts` — list + create.
- `/agency/sub-accounts/new` — create form.
- `/sa/[subAccountId]/dashboard` etc. — per-sub-account CRM pages, mounted under `<SubAccountProvider/>`.
- Legacy `/contacts`, `/dashboard`, etc. are stub pages that redirect to the user's first-membership sub-account (kept so external links like the landing nav still work).

### `useAuth()` and `useSubAccount()`

- `useAuth()` exposes `user`, `agencyId`, `agencyRole`, `memberships[]`, plus a legacy `adminUid` that is still populated for back-compat with components that haven't migrated.
- `useSubAccount()` (only mounted inside `/sa/[subAccountId]/`) exposes the active sub-account, the caller's effective role (`isAdmin`), and `saPath(path)` for templating internal links.

## Agency feature gates

A small set of optional booleans on `SubAccountDoc` that **only the agency owner can flip**. Sub-account admins can do everything else in their workspace, but features that consume agency resources (Resend slots, API keys, mass-mail reputation) are gated so a tenant can't accidentally turn them on. Today's gates:

| Gate field | What it controls | Default | Tear-down on disable? |
|---|---|---|---|
| `emailDomainEnabledByAgency` | Sub-account can register + verify a dedicated Resend sending domain | `false` (legacy `undefined` reads as off) | **Yes** — the live Resend domain is removed and `resendConfig` cleared so the agency doesn't keep paying for an unused slot. `tenantFrom()` short-circuits the moment the gate flips off so sends fall back to the shared `EMAIL_FROM` even before the cleanup write lands. |
| `apiAccessEnabledByAgency` | All `/api/v1/*` traffic from this sub-account's keys + new key/webhook minting | `false` | No — keys + webhook subscriptions are PRESERVED so re-enabling resumes integrations without forcing the tenant to re-rotate Zapier-style consumers. The API auth middleware (`lib/api/auth.ts`) just refuses requests while the gate is off. |
| `broadcastsEnabledByAgency` | Bulk-email broadcasts (the Send route + the sidebar entry) | `false` | No — historical broadcast docs + in-flight QStash messages are untouched. The send route 403s while off; re-enable for instant restoration. |
| `quotesEnabledByAgency` | Quotes, Invoices and the Products catalog (the Broker-package add-on) — the `/quotes` + `/products` sidebar entries and the quote/product create routes | `false` | No — existing quotes, invoices and products are preserved. While off: the sidebar entries are hidden and `POST /api/sub-accounts/[id]/quotes` + `/products` 403 (via `lib/quotes/gate.ts`). Payments is no longer a setup step; the PayPal link is set from Settings. |
| `whatsappEnabledByAgency` | The WhatsApp AI channel (Twilio-delivered) — enabling the channel, the inbound WhatsApp webhook, and the contact-profile WhatsApp thread | `false` | No — the sub-account's Twilio creds + WhatsApp sender number (shared with SMS) are preserved. While off: the channel-enable route 403s, the inbound webhook (`/api/webhooks/twilio/whatsapp/inbound`) ignores the sub-account, and the channel settings card shows a "Locked by your agency" state. Re-enable resumes instantly. |
| `outboundVoiceEnabledByAgency` | The Outbound Voice channel — operator-initiated AI calls: the contact-profile click-to-call button, the test-call, and bulk voice campaigns (`/api/comms/voice/call`, `/api/comms/voice/test-call`, `/api/comms/voice/campaign/*`) | `false` | No — the sub-account's voice channel config + provisioned Vapi assistant/number (shared with inbound Voice) are preserved. While off: the call + campaign routes 403, the contact-profile call button + AI Agents → Outbound Voice section show a "Locked by your agency" state. Re-enable resumes instantly. Inbound Voice is unaffected — outbound is independently gated because it spends Vapi minutes proactively and carries dialing-compliance risk. |
| `metaInboxEnabledByAgency` | **Preview master switch** for the Facebook Messenger + Instagram DM unified-inbox channels (both ride one Meta connection, so they flip together) | `false` | No tear-down — while off the inbox surface is **inert and invisible** everywhere. Ships off so an agency lights it up only for a sub-account that has a connected Meta account and opts into preview access. Re-enabling resumes instantly. |
| `socialPlannerEnabledByAgency` | **Preview master switch** for the Social Planner (schedule + auto-publish posts to the connected Facebook Page / Instagram Business) — the sidebar entry, the connect/create/publish routes, and posting scopes at connect time | `false` | No tear-down — scheduled posts + the Meta connection are preserved. While off: the Social Planner sidebar entry renders a "Locked by your agency" state and the connect/create/publish routes 403. **Shares the same `metaConfig` connection as the inbox** — it does NOT add a second connection (see "Social Planner v1"). Re-enabling resumes instantly. |
| `websiteEnabledByAgency` | The Website Builder feature — the `/website` sidebar entry, all site-create/build/poll/delete routes under `/api/sub-accounts/[id]/website` | `false` | No — existing `subAccounts/{id}/website/*` docs are preserved. While off: the Website sidebar entry shows a "Locked by your agency" state (or is hidden if `websiteHiddenWhenDisabled` is set on the sub-account) and all build/poll routes 403. Re-enabling resumes instantly. |
| `communityEnabledByAgency` | The Community + Courses feature (Skool-style member portal) — the `/community` sidebar entry, all community group/post/comment/lesson/member routes | `false` | No tear-down — existing community groups + member data are preserved. While off: the Community sidebar entry is hidden/locked and the community API routes 403. Re-enabling resumes instantly. |
| `directMailEnabledByAgency` | **PILOT-GATED** Direct Mail add-on (postcards + letters fulfilled by Lob on the sub-account's OWN Lob account) — the Marketing → Direct Mail sidebar entry, the Settings card, and every `/api/sub-accounts/[id]/direct-mail/*` route | `false` | No tear-down — the Lob connection, campaigns/ledger, and do-not-mail list are preserved. While off the sidebar entry is hidden (not padlocked) and every route 403s. **Pilot rule:** the feature-gates PATCH refuses to turn it ON unless the sub-account id is in `DIRECT_MAIL_PILOT_SUB_ACCOUNT_IDS` or `DIRECT_MAIL_LIVE=1` (see "Direct Mail (Lob, pilot)"). |

**Hide-instead-of-lock overrides.** Some gates support a per-sub-account `*HiddenWhenDisabled` field (optional boolean on `SubAccountDoc`): `broadcastsHiddenWhenDisabled`, `websiteHiddenWhenDisabled`, `socialPlannerHiddenWhenDisabled`, `communityHiddenWhenDisabled`. When `true`, the sidebar entry is removed entirely rather than showing a padlock state. Agencies use this for sub-accounts where the feature is permanently off and the padlock UI would confuse the client.

**Wiring pattern (same shape for every gate):**
1. **Schema** — optional boolean on `SubAccountDoc` (`*EnabledByAgency`). Read `=== true` so legacy docs missing the field default to off.
2. **Default at creation** — both sub-account creation sites (`/api/auth/signup` + `/api/agency/sub-accounts`) write `false` explicitly. Existing-deployment legacy docs inherit the "undefined = off" treatment via the strict-equality reads.
3. **Agency-only PATCH** — `PATCH /api/agency/sub-accounts/[id]/feature-gates` accepts any subset of `{emailDomainEnabled, apiAccessEnabled, broadcastsEnabled, outboundVoiceEnabled, whatsappEnabled, metaInboxEnabled, websiteEnabled, socialPlannerEnabled}` (only fields you send get applied). Auth-gated to `subAccountRole === "agencyOwner"`.
4. **Runtime enforcement** — each consumer route checks the matching field and returns 403 with a friendly "ask your agency owner" message when off. Tenant-facing UI (settings card, sidebar entry) shows a Lock state instead of the feature.
5. **Agency-side UI** — the `SubAccountManageDialog` (opened from the agency's `/agency/sub-accounts` list via the per-row Manage button) renders one checkbox per gate. Email's disable shows a destructive-action warning when there's a live domain; API + Broadcasts disable is silent (no destructive side-effect).

Adding a new gate: add the field to `SubAccountDoc`, write the default at the two creation sites, add the runtime check in the consumer, add a `wantsX` branch to the PATCH route, add a checkbox to the manage dialog. The dialog `payload` shape is deliberately additive — sending only the dirty fields keeps the PATCH minimal.

## Landing page (white-label)

`src/config/landing.ts` exports `CUSTOM_BRAND`. The root `app/page.tsx` renders a generic agency-CRM landing the buyer brands as their own product. All copy is pulled from `CUSTOM_BRAND` (`name`, `tagline`, `shortDescription`, `supportEmail`, `primaryDomain`, `pricing.{starter, pro, scale}`). The page renders 5 sections (hero, features, pricing, FAQ, CTA) wrapped in navbar + footer. Edit `CUSTOM_BRAND` before deploy so signups land on the buyer's brand.

## Tech Stack
- **Framework:** Next.js 15 (App Router, Turbopack) with TypeScript
- **Auth:** Firebase Authentication (email/password) + `next-firebase-auth-edge` session cookies + custom claims (`role`, `status`)
- **Database:** Cloud Firestore (owner-scoped security rules)
- **Payments:** Stripe Checkout + Billing Portal + Webhooks
- **Email:** Resend (shared-sender, AgentStack owns the account; cost baked into plan price)
- **SMS:** Twilio (same shared-sender model)
- **AI replies:** OpenRouter as the model gateway (one key, any model). Default to Claude Haiku 4.5 for cost/quality; per-channel override possible.
- **Website KB scrape:** Firecrawl (`/v1/scrape`, agency-level key). Powers the optional homepage knowledge base on the AI Agent profile.
- **Kanban:** `@dnd-kit/core` (draggable deals across stages)
- **Tables:** `@tanstack/react-table` (contacts list)
- **Styling:** Tailwind CSS v4 + shadcn/ui + Geist Sans + Instrument Serif (display accents)
- **Theming:** next-themes (light / dark / system)
- **Toasts:** sonner
- **Marketing tracking:** Meta Pixel + Google Tag Manager (script tags conditional on env vars, identical pattern to Crisp)
- **Live chat / support:** Crisp Chat (widget loaded site-wide when configured; used as the primary support channel in place of mailto)
- **Rich text:** `@tiptap/*` (community posts, lesson content, course descriptions)
- **PDF generation:** `@react-pdf/renderer` (quotes/invoice PDF download, rendered server-side via Next.js route)
- **Accessible primitives:** `@base-ui/react` (supplements shadcn/ui for complex accessible components)
- **Icons:** `react-icons` (supplemental icon set alongside lucide-react)
- **Deployment:** Vercel

## Core Features (all shipped)
- **Contacts** — list + search, add/edit modal, profile with notes + unified activity timeline, CSV import/export
- **Pipeline / Kanban** — `@dnd-kit` 6-stage board (New → Contacted → Qualified → Proposal → Won / Lost), deal cards with value + days-in-stage, lost-reason prompt
- **Calendar** — manual events, month grid with click-to-add, optional contact linking, activity write on create
- **Tasks** — Today / Overdue / Upcoming / Done, due-today badge in sidebar, linkable to contacts
- **Forms** — drag-order field builder, 6 field types, `mapsTo` contact fields, public page at `/f/[id]`, iframe embed, auto-creates contact + optional deal on submit
- **Quotes** — GHL-style estimates: build line-itemed quote with discount/tax/terms/validity, send via branded email, recipient views + accepts (or declines with reason picker) on a public `/q/[token]` page. Year-prefixed numbering (`Q-2026-0001`), multi-currency, lifecycle states (Draft → Sent → Viewed → Accepted/Declined/Expired → Paid). Auto-creates a Won-stage Deal on accept (per-quote toggle). Mark-paid is manual — v1 has no payment collection. Operator views from the sidebar Quotes tab OR the contact profile section.
- **Reports** — date-range KPIs, pipeline funnel, won-revenue area chart, leads-by-source donut, inline SVG (no chart library)
- **Cmd+K search** — global palette across contacts, deals, tasks, events, forms
- **Leads map** — Mapbox-powered world map on the sub-account dashboard with clustered pins. Location captured server-side at form submit (ipapi.co + phone country-code fallback). Renders graceful empty / "not configured" states when no token or no located contacts.
- **Email + SMS** — from a contact profile, shared AgentStack sender with user's email on `Reply-To` so replies bypass the app. Each sub-account can OPT IN to a **dedicated email sending domain** (Resend's Domains API) so outbound sends from that tenant come from their own brand (e.g. `hello@mail.acmeplumbing.com`); gated by the agency owner per sub-account, falls back cleanly to the shared sender otherwise.
- **Booking pages** — public `/b/[saId]/[slug]` slot picker per sub-account. Recipient picks an available slot, the server transactionally re-verifies availability + reconciles a contact, then mints an Event + sends ICS-attached confirmation emails. Reschedule + cancel + reminder + paid-or-expire lifecycle steps are all queued through QStash. Lifecycle helpers fire the same activity-log + automation triggers other features use.
- **Public API (v1)** — REST endpoints under `/api/v1/*` for contacts / deals / tasks / events / form submissions plus signed outbound webhooks. Per-sub-account API keys (`lsk_live_*` / `lsk_test_*`), idempotency-key support, response envelope versioning, per-key rate limits, and an `apiAccessEnabledByAgency` agency gate that disables a tenant's keys without rotating them. Operator surfaces include API Keys, Webhooks, and API Recipes sections in sub-account settings.
- **AI Agents** — one persona (system prompt + business hours + escalation keywords + optional Firecrawl-scraped website KB) shared across every active channel. Five live channels: **Web Chat** (embeddable iframe widget with inline lead-capture form), **SMS** (auto-replies to inbound SMS on the sub-account's dedicated Twilio number), **WhatsApp** (auto-replies on the Twilio WhatsApp sender — preview; agency-gated), **Voice** (Vapi-powered AI answering inbound calls on the same Twilio number — qualifies the lead + books a callback), and **Outbound Voice** (the AI proactively dials contacts — single click-to-call from a contact, or a bulk campaign over a filtered audience — behind a native dialing-compliance gate; agency-gated). Captures across all channels trigger an automatic Task + escalation email. Operator consoles: Web Chat → Sessions (transcripts), Voice → Calls (call summaries + transcripts), Outbound Voice → Campaigns (per-recipient status). Email + Google Business Profile are scaffolded as hidden "coming soon" placeholders.
- **Social Planner** — schedule + auto-publish posts to a sub-account's connected Facebook Page / Instagram Business account. Gated `/social` sidebar entry with a content calendar + post list + composer (caption + pasted image URL + FB/IG targets + schedule). Posts queue through QStash and publish via the Graph API at the scheduled time. **Rides the same one `metaConfig` Meta connection as the inbox** (no second connection) — agency-gated via `socialPlannerEnabledByAgency`. v1 is Meta-only, single-image-URL (no upload). See "Social Planner v1".
- **Workflows (v2 automation engine)** — a general-purpose visual trigger → node graph replacing the v1 recipe system. Triggers: `contact.created`, `contact.tag.added`, `form.submitted`, `pipeline.stage.changed`, `booking.created`, `quote.accepted`. Nodes: `send_email`, `send_sms`, `whatsapp_template`, `wait`, `if_else`, `goal`, `add_tag`, `remove_tag`, `move_stage`, `update_field`, `create_task`, `notify`, `webhook`. Live execution log at `/sa/[id]/workflows/[workflowId]/runs`. See "Workflows (builder engine v2)".
- **Community + Courses** — Skool-style member portal per sub-account: discussion feed, group management, Tiptap-powered courses with sections + lessons (video + rich text), member leaderboard, DMs, magic-link auth (members are NOT Firebase Auth users). Agency-gated via `communityEnabledByAgency`. See "Community + Courses".
- **Custom Fields** — operator-defined fields on contacts and deals (GHL parity). Field types: text, number, date, dropdown, multiselect, checkbox, url, phone, email. Definitions stored at `subAccounts/{id}/customFields/{key}`; values stored inline on the entity doc as `customFields: { [key]: value }`. See "Custom Fields".
- **Ad Spend & Billing** — Marketing → Ad Spend & Billing tracks a client's monthly retainer (what they pay the agency) next to their ad platform accounts' monthly spend (what the agency spends running their ads), one client per page. v1 is manual entry — live Meta Ads / Google Ads sync is a real follow-on gated on each platform's own external approval process. See "Ad Spend & Billing (v1, manual entry)".
- **Conversations / Unified Inbox** — cross-channel conversation list merging SMS, WhatsApp, Facebook Messenger, and Instagram DM threads. Thin index doc at `conversations/{contactId}` (channel, last message, unread count, bot mode). Operator views the thread at `/sa/[id]/conversations/[contactId]`. Bot mode toggles: `off` (manual only), `suggest` (drafts shown to operator), `auto` (AI replies automatically). See "Conversations (Unified Inbox)".
- **Territory Scoping** — optional collaborator-level access restriction. When `territoryScopingEnabled === true` on the sub-account, collaborators only see contacts/deals/tasks/events tagged with their assigned territory (`territoryId`). Admins see everything. Indexes cover the `(subAccountId, territoryId)` composite for all scoped collections. See "Territory Scoping".
- **Review Requests** — Grow My Business → Review Requests (`/sa/[id]/review-requests`). Sends a "leave us a review" message with the workspace's pasted Google review link (`googleReviewConfig.reviewUrl`) over SMS or WhatsApp — no Google OAuth / GBP API. Every send path (manual button, post-closing automation, legacy quote-paid / deal-completed / workflow triggers) goes through `lib/reviews/log.ts` and writes a `reviewRequests/{id}` row with a full event log, so nothing fails silently. **Post-closing automation:** a deal moved INTO Closed (won) via `updateDealServerSide` creates `reviewRequests/deal_<dealId>` (idempotent), queued via QStash for `googleReviewConfig.delayDaysAfterClosing` (default 3) and run by `/api/reviews/requests/step`. `googleReviewConfig.automationMode` is `off` | `log_only` | `live`; **undefined = `log_only`** (every step logged, nothing sent — the step runs all pre-flight checks as a dry run). The mode is re-read at send time. Manual sends skip the delay/mode and return a 422 with the exact reason when they can't send. Legacy `enabled` + `triggerOnQuotePaid`/`triggerOnDealCompleted` auto-triggers are separate and unchanged. Cmd+K finds the page via `lib/search/pages.ts`.
- **RPR deep link** — a "View on RPR" button on the property workspace that opens **that property** inside the agent's own RPR (Realtors Property Resource) account, through their MLS sign-in. `SubAccountDoc.rprOrgId` is RPR's public per-MLS-board code (e.g. `ctconnm-n` for SmartMLS/connectMLS), set once by the admin under Settings → RPR ([sub-account-rpr-section.tsx](src/components/settings/sub-account-rpr-section.tsx)) via `POST/DELETE /api/sub-accounts/[id]/rpr-integration`. Not a credential — it's a fixed constant visible in RPR's own URLs once signed in, not stored in the secrets subcollection. The link goes through RPR's **Deep Links** endpoint (`narrpr.com/deep-link`), keyed by the listing's `mlsId` (`listingid=`) where there is one and its full address (`query=` + `searchtype=Properties`) otherwise; it falls back to the MLS-SSO home entry (`www.narrpr.com/home?cbcode={rprOrgId}`) when the property has neither. **This replaced an earlier belief that RPR could not be linked per-property at all.** That belief came from RPR resolving property pages through an internal id (`/properties/details/info/{rprInternalId}`) that we cannot obtain — true, and verified live that a fabricated id 404s — but RPR's deep-link endpoint resolves that id itself from an MLS number or address. **Verified live against a signed-in RPR session on both paths:** an MLS-number link resolved to `/properties/details/info/78456398` and an address-only link to `/properties/details/info/78501778`, each the correct property. An earlier clipboard-copy hedge (added while the destination was unconfirmed) has been removed — it clobbered whatever the agent had copied and bought nothing once the link was shown to land. Requires an address carrying city + state (a bare street line would resolve to the wrong town, so it returns null instead). `narrpr.com` is egress-blocked from CI and the build environment, so this cannot be re-checked automatically; re-verifying takes a signed-in browser and one click per path. The button self-locks (shows "Set your RPR org code in Settings" instead of a dead link) until `rprOrgId` is set. See [src/lib/rpr/link.ts](src/lib/rpr/link.ts).
- **Sub-account Branding** — each sub-account can upload a `logoUrl` (stored on `SubAccountDoc.logoUrl`, updated via `PATCH /api/sub-accounts/[id]/branding`). Shown in the sidebar header and outbound email templates.
- **Pipeline Stage Customization** — `SubAccountDoc.pipelineStages` overrides the default 6-stage array (`New → Contacted → Qualified → Proposal → Won / Lost`) with a custom ordered stage list. The pipeline board reads `pipelineStages` first, falls back to defaults. Managed from dashboard settings.
- **Calendar ICS Feed** — per-sub-account ICS export at `/api/sub-accounts/[id]/calendar.ics` (auth-protected). Consumers can subscribe this URL in Apple Calendar / Google Calendar / Outlook for live sync. Returns all Events for the sub-account serialized as RFC 5545 VCALENDAR.
- **Affiliate Program** — AgentStack-variant only (`LANDING_VARIANT === "agentstack"`). 40% recurring commission, 30-day cookie, last-click attribution. `affiliates/{code}` + `clicks/{clickId}` + `referrals/{referralId}` top-level collections. Affiliate dashboard at `/affiliate` (magic-link auth). See "Affiliate Program".
- **Billing** — Stripe checkout + customer portal + webhooks, Free / Pro / Scale plans. Optional Founders cohort pricing via `STRIPE_FOUNDERS_PRICE_ID`.
- **Marketing attribution** — every public form submission captures `utm_source`, `utm_medium`, `utm_campaign`, `utm_content`, `utm_term`, `fbclid`, `gclid`, document referrer, and landing-page URL from the visitor's browser, then stores them on the contact's `attribution` field. `source` falls back to `utm_source` when present. Fires Meta Pixel `Lead` event client-side on successful submit.
- **Settings** — profile edit, theme, subscription, CSV export, sign-out

## Project Structure
```
src/
  app/
    (auth)/                       Login + Signup pages
    (legal)/                      Terms of Service + Privacy Policy
    (embed)/                      Iframe-able routes that bypass dashboard chrome
      embed/chat/[subAccountId]/  AI Agents Web Chat widget iframe target
    (dashboard)/                  Protected pages
      agency/                     Agency landing + sub-account picker
        get-started/              First-run onboarding (after agency owner signup)
        sub-accounts/             List + create new sub-account
      sa/[subAccountId]/          Per-sub-account CRM (the working surface)
        dashboard/                Home: KPI summary + pipeline snapshot + activity
        dashboard/settings/       Profile, theme, subscription, members, SMS, send-window
        contacts/                 List + [id] profile (notes, activities, send email/SMS)
        pipeline/                 6-stage Kanban (drag-drop deals)
        calendar/                 Month grid + events
        tasks/                    Today / Overdue / Upcoming / Done
        forms/                    Builder list + [id] editor (drag-order fields, mapsTo)
        quotes/                   List + new + [id] detail/edit (operator-facing quote flow)
        reports/                  Date-range KPIs + funnel + charts
        automations/              Recipe list + activity logs + settings + templates
        workflows/                Workflow list + [workflowId] visual builder + [workflowId]/runs execution log
        broadcasts/               Bulk-email list + [id] detail (live status)
        conversations/            Unified inbox list + [contactId] cross-channel thread
        social/                   Social Planner — content calendar + post list + composer + Connections tab (agency-gated)
        community/                Community group list + [groupId] (feed, classroom, members) (agency-gated)
        website/                  gitpage.site builder (long sectioned form)
        products/                 Product catalog (list + add/edit)
        logs/                     Automation + webhook delivery logs viewer
        templates/                Shared email/SMS template library
        ai-agents/                Shared persona + KB (Overview) + per-channel pages
          (page.tsx)              Overview: AgentProfileSection + channel status grid
          web-chat/               Web Chat settings (toggle, theme, allowed domains, snippet)
          web-chat/sessions/      Live operator console — list + [sessionId] transcript
          sms/                    SMS channel settings (toggle, model, escalation)
          whatsapp/               WhatsApp channel settings (toggle, escalation)
          whatsapp/templates/     WhatsApp template manager (gallery + builder + approval status)
          voice/                  Inbound Voice channel settings (Vapi number mode, greeting, voice)
          voice/calls/            Voice operator console — list + [callId] call summary + transcript
          outbound/               Outbound Voice — click-to-call config + campaign launcher
          outbound/campaigns/     Campaign list + [campaignId] per-recipient status
          email/ google-business/ Hidden coming-soon placeholders (pages resolve if hit directly)
      contacts/ dashboard/ ...    Legacy flat routes — redirect to the first sub-account
    f/[formId]/                   Public hosted form (unauthenticated)
    q/[token]/                    Public quote view + accept/decline landing (unauthenticated, HMAC-token-gated)
    u/[token]/                    Public unsubscribe landing (unauthenticated)
    thank-you/                    Post-signup landing
    api/
      auth/signup/                Create user; first-signup bootstrap mints agency + Main SA
      auth/refresh-claims/        Re-mint custom claims after membership changes
      agency/                     PATCH agency, list/create sub-accounts, gitpage-status refresh
      sub-accounts/[id]/
        invite/                   Create + accept member invites
        members/[uid]/            Update role / revoke access
        twilio/                   Save dedicated Twilio creds (auto-wires inbound webhook)
        website/                  POST create-site (cap-enforced); [siteId]/build|poll|
        website/[siteId]/...      poll-now|DELETE (reset via ?reset=1, else remove)
      contacts/[id]/              DELETE contact + subcollections + referencing deals/tasks
      forms/[id]/submit/          Public form submission (unauthenticated; admin SDK)
      comms/email/send/           Send email (Resend, shared-sender)
      comms/sms/send/             Send SMS (Twilio, env-var or per-SA dedicated)
      automations/step/           QStash callback — executes one Speed-to-Lead step
      broadcasts/email/send/      Initiate bulk email (validate + fan out to QStash)
      broadcasts/email/step/      QStash callback — sends one recipient's email
      u/[token]/                  POST unsubscribe (flips contact.emailOptedOut)
      cron/gitpage-heartbeat/     Daily QStash-scheduled telemetry + status cache
      webhooks/stripe/            Stripe subscription webhook
      webhooks/twilio/inbound/    Inbound SMS (STOP/START opt-out + chat-thread writes + AI auto-reply)
      sub-accounts/[id]/
        ai-agent/profile/         GET/PATCH shared agent profile (persona, hours, KB)
        ai-agent/profile/         POST refresh-kb → Firecrawl scrape of websiteUrl
          refresh-kb/
        ai-agent/channels/        GET/PATCH per-channel config (enabled, model, overrides)
          [channel]/
        ai-agent/test/            POST dry-run the persona against a test message
      web-chat/config/            GET widget config (theme + welcome). Origin-gated.
      web-chat/message/           POST visitor message → bot reply. Rate-limited.
      web-chat/capture/           POST inline-form submit → Contact + Task + escalation email
      sub-accounts/[id]/
        quotes/                   POST create draft quote (issues atomic per-SA sequence number)
        quotes/[quoteId]/send/    POST send/re-send quote (issues fresh HMAC token, sends email)
        quotes/[quoteId]/mark-paid/  POST flip accepted → paid (manual; no payment collection in v1)
      quotes/[token]/respond/     POST anonymous accept/decline (HMAC-token-gated, txn-wrapped)
      sub-accounts/[id]/
        workflows/                GET list + POST create workflow
        workflows/[workflowId]/   PATCH update + DELETE
        workflows/[workflowId]/   POST enable/disable
          toggle/
        workflows/[workflowId]/   GET execution run list
          runs/
        custom-fields/            GET list + POST create field definition
        custom-fields/[key]/      PATCH update + DELETE definition
        conversations/            GET conversation index list + PATCH status/bot-mode
        branding/                 PATCH logoUrl (upload URL handled client-side)
        calendar.ics              GET RFC-5545 ICS feed (auth-protected)
        import/jobs/              GET list + POST create a bulk-import job (public API v1)
        import/jobs/[jobId]/      POST write one chunk of records
          chunk/
        import/jobs/[jobId]/      POST mark a job finished
          finish/
        community/                GET list + POST create community group
        community/[groupId]/      GET/PATCH/DELETE community group
        community/[groupId]/      GET/POST community posts
          posts/
        community/[groupId]/      GET/POST course catalog
          courses/
        community/[groupId]/      POST invite + revoke members
          members/
        reviews/send/             POST send Google review request (email or SMS)
        territories/              GET list + POST create/update/delete territory
      workflows/[workflowId]/     POST trigger test run (dry-run against a contact)
        test/
      social/publish/step/        POST QStash callback — publish one scheduled social post
      community/[groupId]/        POST public magic-link sign-in for community members
        auth/
      dev-only/seed-demo/         Demo-data seeder (agentstack variant + agency owner only).
                                  The old danger-wipe-everything endpoint was removed from the tree.
  components/
    ui/                  shadcn/ui primitives
    auth/                Login + signup forms
    landing-custom/      White-label marketing page (navbar, hero, features, pricing, FAQ, CTA, footer)
    brand/               Brand mark / logo components
    agency/              Agency landing + sub-account picker UI
    dashboard/           Sidebar + Header (dynamic title + Cmd+K trigger + SA switcher)
    contacts/            Table, profile, activity timeline, send-email/sms + bulk-email dialogs
    pipeline/            Board, deal card, new-deal + lost-reason dialogs
    calendar/            Month view + event dialog
    tasks/               Task item + task dialog
    forms/               Public form renderer + builder pieces
    quotes/              quote-builder (line-item editor + live totals), quote-list (filter chips + search), quote-detail (view/edit + Send/Mark-paid/Delete), quote-status-badge, public-quote-view (recipient accept/decline + reason picker)
    reports/             SVG chart primitives
    automations/         Recipe attach UI, template editor, history viewer
    ai-agents/           Channel nav tabs + AgentProfileSection (persona+KB) + SMS/WebChat channel sections + WebChatSessionsList + WebChatSessionThread
    web-chat/            ChatWindow component rendered inside the embed iframe (self-contained, immune to host CSS)
    social/              Social Planner: social-content-calendar (month grid of posts), social-post-composer (caption + image URL + FB/IG targets + schedule dialog), social-connections (read-only status + deep link to Settings)
    analytics-scripts.tsx  Crisp/GTM/Pixel loader — skips on /embed/* so the chat iframe doesn't render a nested support widget
    search/              Cmd+K command palette
    settings/            Sub-account members + per-SA Twilio config sections
    workflows/           Workflow canvas (node graph builder), trigger-picker, node-config panels, run-history
    conversations/       Unified inbox: conversation-list, conversation-thread, channel-badge, bot-mode-toggle, composer
    community/           Group-list, post-feed, lesson-viewer (Tiptap renderer), member-leaderboard, DM thread
    custom-fields/       Field-definition list + editor, value-renderer (contact/deal profile inline)
  config/
    landing.ts           CUSTOM_BRAND fields (white-label config)
  lib/
    firebase/            Client + admin SDK (admin uses "server-only" guard) + auth helpers
    stripe/              Checkout + portal + webhooks + client/server helpers
    comms/               Resend + Twilio wrappers, route-auth, usage counter, SMS segments, per-SA config; meta.ts (server-only Graph API: OAuth, scopes, granted-scope read, send + Social Planner publish helpers), meta-capabilities.ts (client-safe metaCanInbox/metaCanPublish/deriveMetaCapabilities)
    comms/ai/            AI Agents: agent.ts (profile + per-channel resolver + lazy migration), respond.ts (SMS orchestrator), prompt.ts (channel-aware system prompt + KB injection), context.ts (contact context block), escalation.ts (keyword match + email notify), openrouter.ts (LLM client)
    comms/web-chat/      Web Chat: session.ts (get-or-create + history + capture-state), respond.ts (orchestrator returning reply over HTTP), capture.ts (parse [[form]] + [[capture]] markers, Contact reconciliation), follow-up.ts (post-capture Task + escalation email), origin.ts (Origin allowlist), rate-limit.ts (in-memory IP + session caps)
    firecrawl/           client.ts — agency-level scrape wrapper (/v1/scrape, 30s timeout, FirecrawlError)
    firestore/           CRUD helpers per collection (contacts, deals, tasks, events, forms, quotes, activities, users, mail, web-chat-sessions, social-posts, conversations, workflows, community)
    quotes/              calc.ts (pure money math + isQuoteExpired), token.ts (HMAC + nonce public-share token, only SHA-256 hash persisted), number.ts (atomic Q-YYYY-NNNN sequence per sub-account), email.ts (recipient email subject + text + html), lifecycle.ts (recordQuoteActivity + fireQuoteTrigger + autoCreateDealForAcceptedQuote — side-effects swallow errors so they can't break the primary write)
    automations/         triggers, executor, qstash, merge-tags, unsubscribe-token, seed-templates, template-presets
    workflows/           builder-tree.ts (node graph helpers), catalog.ts (trigger/node definitions), conditions.ts (evaluator), engine.ts (step runner — QStash fan-out)
    broadcasts/          audience.ts (filter resolution for bulk email recipients)
    contacts/            location.ts (IP geo via ipapi.co + phone country-code parsing + country centroids)
    custom-fields/       load-defs.ts (per-SA field definition loader), validation.ts (value coercion + type checking)
    community/           member-auth.ts (magic-link token mint + verify), member-session.ts (cookie helper), member-context.ts (read active member), member-account.ts (profile helpers), gate.ts (community access guard), lesson-html.ts (server-side Tiptap HTML sanitizer), staff-guard.ts (operator-only guard for community admin routes), upload-image.ts, video-embed.ts, dm-hooks.ts
    import/              bulk-write.ts (batched Firestore writer), job-progress.ts (progress tracker per job)
    landing/             resolve-brand.ts (server-side: merges agency doc over CUSTOM_BRAND for the custom landing)
    gitpage/             client.ts (gitpage REST SDK) + heartbeat.ts (telemetry + status cache)
    website/             gitpage-values.ts (curated dropdown values), niches.ts, validation.ts
    forms/               Form appearance/styling helpers
    auth/                require-admin, require-tenancy guards
    health/              Liveness checks (incl. OpenRouter + Firecrawl checks under the ai-agents category)
    reviews/             Google review request helpers (build review URL from placeId, send via Resend/Twilio)
    affiliate/           account.ts, admin-data.ts, buyers-data.ts, clicks.ts, codes.ts, dashboard-data.ts, magic-link.ts, ref-cookie.ts, referrals.ts, session.ts — AgentStack-variant only
    paypal/              payment-link.ts — buildPaypalInvoiceUrl() pure URL builder (no API call)
    server/              Service layer: conversations-service.ts, community-service.ts, contacts-service.ts, community-classroom-service.ts, community-dm-service.ts, community-feed-service.ts, community-leaderboard-service.ts, community-purchase-service.ts, deals-service.ts, events-service.ts
    qstash/              register-schedules.ts — auto-registers named QStash schedules on cold start (production only); idempotent via 24h Firestore marker at `system/scheduleRegistration`
    attribution.ts       readAttributionFromBrowser() + trackLeadEvent() — captures UTM/fbclid/gclid/referrer/landing-page from URL params and fires Meta Pixel Lead event on form submit
    crisp.ts             openCrispChat() — typed wrapper around the global $crisp queue; safe no-op when the widget isn't loaded
    csv.ts               CSV parse + serialize + contact-field fuzzy matcher
    format.ts            Date / relative-time / currency formatters
    utils.ts             cn() class merger
  hooks/                 useAuth, useSubAccount, useDueTodayCount, etc.
  context/               AuthContext + SubAccountContext providers
  types/                 Per-domain TypeScript types (contacts, deals, workflows, community, custom-fields, conversations, affiliate, tenancy, etc.)
  middleware.ts          Auth gating (next-firebase-auth-edge); PUBLIC_PATHS + PUBLIC_PATH_PATTERNS (includes /api/web-chat + /embed + /widget.js + /api/community/*/auth)
public/widget.js         Vanilla JS widget loader (~4KB). Snippet on the buyer's clients' sites pulls this file; it injects a floating bubble + lazy-loads the iframe pointing at /embed/chat/[saId].
next.config.ts           Headers config — CSP frame-ancestors * for /embed/* so the chat iframe loads cross-origin; CORS + cache-control on /widget.js.
instrumentation.ts       Cold-start gitpage heartbeat ping + schedule auto-registration (calls lib/qstash/register-schedules.ts::ensureSchedulesRegistered() in production)
firestore.rules          Tenancy + role-based security rules (covers contacts, deals, tasks, events, forms, quotes, conversations, socialPosts, workflows, community, customFields, territories)
firebase.json            Deploys firestore.rules only
```

## Firestore Collections
| Collection | Scope | Notes |
|---|---|---|
| `agencies/{agencyId}` | agency-read | Agency profile + Stripe billing (one per deployment in v1) |
| `agencies/{agencyId}/agencyMembers/{uid}` | agency-read | Owner / staff list |
| `subAccounts/{subAccountId}` | members + agency owner | Workspace metadata; reserved fields for Workflow-Recipes Twilio/Resend/booking/sendWindow |
| `subAccounts/{subAccountId}/subAccountMembers/{uid}` | admins | Per-sub-account membership rows |
| `userMemberships/{uid}/subAccounts/{saId}` | self-read | Denormalized index powering the sub-account switcher |
| `userMemberships/{uid}/agencies/{agencyId}` | self-read | Denormalized index for agency-level access |
| `users/{uid}` | self only | Slim profile (display name, photoURL, primaryAgencyId) |
| `appConfig/main` | active members | Bootstrap singleton: `firstAgencyId`, `firstAgencyOwnerUid` |
| `system/heartbeat` | server-only | Instance id + last-heartbeat timestamp (anonymous telemetry) |
| `system/gitpageStatus` | active members read | Cached gitpage subscription state; drives the activate-banner UI |
| `invites/{auto}` | agency owner / sub-account admin | Typed invites (carry `subAccountId` + `subAccountRole`) |
| `contacts/{id}` | sub-account | Carries `agencyId`, `subAccountId`, `createdByUid` |
| `contacts/{id}/notes/{id}` | inherits | Free-text notes |
| `contacts/{id}/activities/{id}` | inherits | Typed events |
| `deals/{id}` | sub-account | One contact → many deals |
| `events/{id}` | sub-account | Calendar events |
| `tasks/{id}` | sub-account | Todos |
| `forms/{id}` | sub-account | Form config |
| `forms/{id}/submissions/{id}` | sub-account read, server-write | Inbound submissions; route stamps tenancy from the form doc |
| `usage/{subAccountId}/users/{uid}` | self/owner read | Email + SMS quotas |
| `mail/{id}` | server-only | Trigger-Email extension queue |
| `automations/{id}` | sub-account; admin-write | Recipe configs (one per attached form). Carries `agencyId`, `subAccountId`, `recipeType`, `trigger`, `config`, `enabled` |
| `message_templates/{id}` | sub-account; admin-write | Reusable email + SMS bodies with merge tags |
| `automation_executions/{id}` | sub-account read; server-only write | Per-firing run rows; the QStash callback executor mutates these |
| `contacts/{id}/messages/{id}` | sub-account read; server-only create/delete; client `readAt`-only update | SMS chat thread when the sub-account has dedicated Twilio enabled. Doc id = Twilio MessageSid for natural dedupe on retries. |
| `contacts/{id}/whatsappMessages/{id}` | sub-account read; server-only create/delete; client `readAt`-only update | WhatsApp chat thread (same model as `messages`). Populated by the WhatsApp inbound webhook + `/api/comms/whatsapp/send` + `/api/comms/whatsapp/send-template`. Doc id = Twilio MessageSid. |
| `subAccounts/{id}/whatsappTemplates/{id}` | members read; server-only write | WhatsApp message templates (v2). Carries the body + positional variables, Twilio `contentSid`, and the Meta approval `status`. Written by the `whatsapp-templates/*` Admin-SDK routes; status synced live by the QStash approval poll. |
| `broadcasts/{id}` | sub-account read; server-only write | Bulk-email batch metadata (template, audience filter, totals, status). One per "Send bulk email" action. |
| `broadcasts/{id}/sends/{contactId}` | sub-account read; server-only write | Per-recipient delivery row. Doc id = contactId for natural dedup. Status: queued/sent/skipped/failed. Carries Resend message id + error string. |
| `subAccounts/{id}/aiAgent/profile` | sub-account read; server-only write | Shared AI Agent identity. `systemPrompt`, `businessName`, `hoursStart/End`, `timezone`, `escalationKeywords`, `escalationNotifyEmail`, plus optional `websiteUrl` + `websiteKb` (Firecrawl snapshot, ≤6000 chars) + `websiteKbFetchedAt`. One per sub-account. |
| `subAccounts/{id}/aiAgent/{channelId}` | sub-account read; server-only write | Per-channel operational config. Channels today: `sms`, `web-chat`, `whatsapp`, `voice`. Carries `enabled`, `contextMessageCount`, `modelOverride`, `escalationKeywordsOverride`, `escalationNotifyEmailOverride`, `totalTokensUsed`. The `web-chat` doc nests a `webChat` block (`allowedDomains`, `welcomeMessage`, `accentColor`, `position`); the `whatsapp` doc nests `whatsapp` (`sessionWindowHours`); the `voice` doc nests `voice` (Vapi linkage + render prefs + the **Outbound** block: `outboundEnabled`, `outboundFirstMessage`, `outboundSystemPrompt`, `outboundWindow`, the per-minute/daily/per-number caps, `allowedCountries`). Outbound has no separate channel doc — it rides the `voice` doc. |
| `subAccounts/{id}/aiConfig/main` | sub-account read; server-only write | **Legacy.** Pre-refactor combined config. Kept readable so `lib/comms/ai/agent.ts::maybeMigrateLegacy()` can lazily split it into the new `aiAgent/profile` + `aiAgent/sms` shape on first read. Safe to remove after every sub-account has been migrated. |
| `subAccounts/{id}/webChatSessions/{sessionId}` | sub-account read; server-only write | One row per Web Chat thread. Anonymous-first — `contactId: null` until the bot captures identity. Carries `pageUrl`, `referrer`, `origin`, `visitorIp`, `visitorUserAgent`, `status` (active/closed/escalated), `messageCount`, `tokensUsed`, `capturedName/Email/Phone`, `capturePromptShownAt`, `captureSkipped`, `pendingFollowUpTaskId`. Session id = a UUID generated client-side and stored in localStorage. |
| `subAccounts/{id}/webChatSessions/{id}/messages/{id}` | sub-account read; server-only write | Per-turn transcript. `direction` inbound/outbound, `body`, `tokens`, `aiGenerated`. Visitor sees the body with any `[[capture …]]` / `[[form …]]` markers stripped. |
| `subAccounts/{id}/voiceCalls/{callId}` | sub-account read; server-only write | One summary doc per voice call (doc id = Vapi `call.id` for retry-dedup). Carries `direction` (`inbound` \| `outbound`), `callerPhone`, `toPhone`, `durationSec`, `summary`, `endedReason`, `contactId`, captured fields, `callbackRequested`, `taskId`, inline `transcript[]`, and live-status fields. Written by the Vapi end-of-call + status webhooks. |
| `voiceCampaigns/{campaignId}` | sub-account read; server-only write | Bulk Outbound Voice campaign (top-level, like `quotes`). Carries tenancy, `code` (`VC-YYYY-NNNN`), `name`, `audienceFilter` (reuses `BroadcastAudienceFilter`), `suppression`, `consentAck`, `status` (queued → calling → completed/cancelled/failed), and `totals` (audienceSize/queued/called/skipped/failed/interested). |
| `voiceCampaigns/{campaignId}/recipients/{contactId}` | sub-account read; server-only write | Per-recipient row — the QStash fan-out unit. Doc id = contactId. Carries `toPhone`/`toName` snapshot, `status` (queued/called/skipped/failed), `skippedReason`, `callId`, `callControlUrl` (for the stop-all kill switch), `outcome`, `callDurationSec`, `endedReason`, `callSummary`, `taskId`, `attempts`. Mirrors the bulk-email `broadcasts/{id}/sends` model. |
| `subAccounts/{id}/counters/voiceCampaignNumbers` | server-only | Per-sub-account sequence counter for the `VC-YYYY-NNNN` campaign code generator. Same atomic-increment shape as `quoteNumbers`. |
| `subAccounts/{id}/counters/quoteNumbers` | server-only | Per-sub-account sequence counter for the year-prefixed `Q-YYYY-NNNN` quote number generator. `{ year: number, seq: number, updatedAt }`. Atomic increment via Firestore transaction in `lib/quotes/number.ts::issueQuoteNumber()`. Never touched by clients — the resulting number returns in the create-quote API response. |
| `quotes/{id}` | sub-account read/create/update/delete | Operator-built quote. Carries tenancy (`agencyId`, `subAccountId`, `createdByUid`), `contactId`, `quoteNumber` (e.g. `Q-2026-0001`), `status` (draft → sent → viewed → accepted/declined/expired → paid), `currency`, `lineItems[]`, `globalDiscount`, `globalTaxPercent`, `termsAndNotes`, `billedToOrganization`, `validUntil`, `autoCreateDealOnAccept`, lifecycle stamps (`sentAt`, `viewedAt`, `acceptedAt`, `declinedAt`, `declineReason`, `declineNote`, `paidAt`), and `publicTokenHash` (SHA-256 of the most recent HMAC-signed public token — raw token never persisted). Edits allowed on sent quotes per v1 spec. |
| `reviewRequests/{id}` | sub-account read; server-only write | Review Requests log (see "Review Requests"). Tenancy keys, `contactId`/`contactName`, `dealId`/`dealTitle`, `trigger` (deal_won/manual/quote_paid/deal_completed/workflow), `mode`, `channel`, `status` (queued/would_send/sent/failed/skipped/cancelled), `scheduledFor`, `sentAt`, `reason`, `reviewLinkSet`, `events[]`. Post-closing rows use id `deal_<dealId>`. Run `firebase deploy --only firestore:rules,firestore:indexes` after pulling. |
| `mailCampaigns/{id}` (+ `pieces/{contactId}`, `lobEvents/{eventId}`, `scans/{id}`) | server-only | Direct Mail campaign + per-piece ledger. See "Direct Mail (Lob, pilot)". |
| `subAccounts/{id}/mailSuppression/{addressHash}` | server-only | Direct Mail do-not-mail list. |
| `agencies/{id}/settings/directMailRateCard` + `system/directMailRateCard` | server-only | Lob rate card per agency, with a deployment default. |
| `socialPosts/{id}` | sub-account read; server-only write | Social Planner post (top-level, like `quotes`). Carries tenancy (`agencyId`, `subAccountId`, `createdByUid`), `caption`, `imageUrl`, `targets` (`("facebook"\|"instagram")[]`), `status` (draft → scheduled → publishing → published/failed), `scheduledAt`, `publishedAt`, per-target `results[]` (`{platform, status, externalId, error}`), and `qstashMessageId`. Reads stream to the content calendar via `subscribeToSocialPosts`; all writes go through Admin-SDK routes (rules are read-only for members, mirrors `products`). |
| `adAccounts/{id}` | sub-account read; server-only write | "Ad Spend & Billing" ad platform account row (top-level, like `products`). Carries tenancy, `platform` (`meta`\|`google`\|`other`), `label`, `monthlySpendCents`, `currency`, `source` (always `"manual"` in v1), `externalAccountId` (reserved for a future live-sync pass), `notes`. See "Ad Spend & Billing (v1, manual entry)". |
| `conversations/{contactId}` | sub-account read; server-only write | Unified inbox index — one doc per contact that has any message thread. Carries `subAccountId`, `agencyId`, `contactId`, `channel` (most-recent), `channelsSeen[]`, `lastMessageAt`, `lastMessageBody`, `unreadCount`, `status` (open/closed/snoozed), `snoozedUntil`, `botMode` (off/suggest/auto), `draft` (suggest-mode pending bot reply). Doc id = contactId for O(1) lookups. Written by all inbound message webhooks (Twilio, WhatsApp, Meta). |
| `contacts/{id}/metaMessages/{id}` | sub-account read; server-only create/delete; client `readAt`-only update | Facebook Messenger + Instagram DM messages. `channel` field discriminates (`facebook`/`instagram`). Doc id = Meta message id. |
| `subAccounts/{id}/customFields/{key}` | admins write; members read | Custom field definitions. `key` (snake_case, immutable identifier), `label`, `type` (text/number/date/dropdown/multiselect/checkbox/url/phone/email), `options[]` (for dropdown/multiselect), `required`, `order`, `entity` (contact/deal). Values stored inline on the contact/deal doc under `customFields: { [key]: value }`. |
| `subAccounts/{id}/territories/{territoryId}` | admins write; members read | Territory definitions when `territoryScopingEnabled` is on. Each territory is a named region; contacts/deals/tasks/events carry an optional `territoryId` for filter-based access control. |
| `subAccounts/{id}/importJobs/{jobId}` | sub-account admin; server-only write | Generic, source-agnostic bulk-import job tracking backing the public API v1 import endpoints (`POST /api/sub-accounts/[id]/import/jobs/*`). `source` (`csv`\|`ghl`\|`api`), `status` (queued/running/completed/failed), per-entity `totals` (contacts/deals/tasks/events/notes — each with received/created/updated/skipped/failed), a capped error sample, `createdAt`/`updatedAt`/`finishedAt`. Writes go through `lib/import/bulk-write.ts::writeImportChunk()` (batched, upserts by `external_id`) and `lib/import/job-progress.ts::applyChunkResultToJob()` (atomic per-entity increments). See "GHL Import (removed)". |
| `workflows/{workflowId}` | sub-account admin write; members read | Workflow definition. `name`, `status` (draft/active/paused), `trigger` (`{type: WorkflowTriggerType, config}`), `nodes[]` (ordered `{id, type: WorkflowNodeType, config, nextIds[]}`), `enabled`. Stored flat (not a graph object) — `nextIds[]` encodes the DAG edges; `if_else` nodes carry `trueNextId` + `falseNextId`. |
| `workflowRuns/{runId}` | sub-account read; server-only write | Per-execution log. `workflowId`, `contactId`, `status` (running/completed/failed/stopped), `startedAt`, `completedAt`, `nodeResults[]` (per-node outcome log). Doc id = random UUID. Client subscribes to the run detail page via onSnapshot. |
| `communityGroups/{groupId}` | sub-account admin write; community members read | Community group config. `subAccountId`, `name`, `slug`, `access` (free/paid), `joinPolicy` (open/approval), `status`, `coverUrl`, `logoUrl`, `memberCount`, `priceId` (Stripe price for paid groups). |
| `communityGroups/{groupId}/members/{uid}` | sub-account read; server-only write | Community member rows. `memberId` (magic-link member id), `role` (member/moderator/admin), `status` (active/pending/removed), `joinedAt`, `xp`, `streakDays`. |
| `communityGroups/{groupId}/posts/{postId}` | community members read; server-only write | Feed post. `authorMemberId`, `body` (Tiptap JSON), `likeCount`, `commentCount`, `pinned`, `createdAt`. |
| `communityGroups/{groupId}/posts/{postId}/comments/{commentId}` | community members read; server-only write | Post comment thread. `authorMemberId`, `body`, `likeCount`. |
| `communityGroups/{groupId}/courses/{courseId}` | community members read; admins write | Course metadata. `title`, `description`, `coverUrl`, `published`, `order`. |
| `communityGroups/{groupId}/courses/{courseId}/sections/{sectionId}` | community members read; admins write | Course section. `title`, `order`. |
| `communityGroups/{groupId}/courses/{courseId}/sections/{sectionId}/lessons/{lessonId}` | community members read; admins write | Lesson. `title`, `type` (video/text), `videoUrl`, `body` (Tiptap JSON), `duration`, `order`, `published`. |
| `communityMembers/{memberId}` | self-read; sub-account admin-read; server-only write | Magic-link member identity (separate from Firebase Auth). `email`, `name`, `avatarUrl`, `xp`, `streakDays`, `lastActiveAt`. One member can belong to multiple groups. |
| `affiliates/{code}` | server-only | Affiliate account. `code` (short, public referral code), `uid` (Firebase Auth uid of the affiliate), `commissionPercent` (40), `paypalEmail`, `createdAt`. AgentStack-variant only. |
| `clicks/{clickId}` | server-only | Affiliate link click. `code`, `visitorIp`, `userAgent`, `referrer`, `landingPage`, `clickedAt`. Used for attribution analytics. |
| `referrals/{referralId}` | server-only | Affiliate conversion. `code`, `sessionId`, `planId`, `commissionCents`, `status` (pending/approved/paid), `convertedAt`. |
| `system/scheduleRegistration` | server-only | 24h marker doc written by `ensureSchedulesRegistered()`. Prevents repeated QStash schedule creation calls on every cold start. `registeredAt`, `appUrl`. If `appUrl` changes (new deployment domain), the marker is ignored and schedules re-register against the new URL. |

## Key Architecture
- **Firebase Client SDK** (`lib/firebase/client.ts`) — browser only
- **Firebase Admin SDK** (`lib/firebase/admin.ts`) — server only (`import "server-only"` guard)
- **Middleware** — protects every route except `PUBLIC_PATHS` (`/`, `/login`, `/signup`, `/terms`, `/privacy`, `/f/*`, `/api/forms/*`). Attaches `x-user-uid` + `x-user-email` to authenticated requests.
- **Comms routes** — `/api/comms/*` require auth; `requireUid()` + `requireContactOwner()` helpers in `lib/comms/route-auth.ts` enforce ownership before any send.
- **Public form submission** — `/api/forms/[id]/submit` uses admin SDK to bypass client-side Firestore rules; validates required fields, creates contact, optionally creates deal, writes `form_submitted` activity.
- **Activity timeline** — merges free-text notes + typed activities, sorted by `createdAt` desc. Icon + label mapped in `activity-timeline.tsx::activityVisuals()`.
- **Shared-sender comms** — user clicks Send email on a contact; Resend sends with `From: EMAIL_FROM` (verified AgentStack domain), `Reply-To: <user's email>`. Replies bypass AgentStack and land in the user's inbox.
- **Dedicated SMS per sub-account (opt-in)** — each sub-account can flip `twilioConfig.enabled = true` (Settings → SMS) and paste its own Twilio Account SID + Auth Token + From Number. When enabled: outbound `/api/comms/sms/send` uses that sub-account's creds; the inbound webhook routes by `To` number to that sub-account, validates against the sub-account's auth token, and writes both opt-out flips AND a chat-thread row to `contacts/{id}/messages`. The contact profile renders a Messages tab with a real-time SMS thread + composer. When disabled: existing env-var Twilio shared-sender behavior is fully preserved (no message storage, no chat thread). On save, the API auto-configures the inbound webhook URL on the operator's Twilio number via Twilio's REST API; if that fails (permissions, etc.) the settings UI surfaces the URL with a copy button for manual configuration. The inbound webhook ALSO drives the SMS AI agent when configured — see the AI Agents section below.
- **AI Agents (one persona, every channel)** — full architecture in the "AI Agents (Web Chat + SMS) v1" section below. TL;DR: a shared profile doc holds the persona, business hours, escalation keywords, and optional Firecrawl-scraped website KB. Per-channel docs hold the enabled toggle, model override, and channel-specific overrides. Web Chat ships an iframe widget + vanilla JS loader; SMS hooks into the existing inbound webhook. Captures auto-create a Task + send an escalation email.
- **Usage counters** — every `/send` bumps `usage/{uid}.email` / `.sms` + a `YYYY-MM` sub-bucket. No enforcement in MVP; hook for future plan-tier quotas.
- **Marketing attribution capture** — when a visitor hits a hosted form page at `/f/[id]`, [src/components/forms/public-form.tsx](src/components/forms/public-form.tsx) calls [src/lib/attribution.ts](src/lib/attribution.ts)::`readAttributionFromBrowser()` on mount to snapshot `utm_source/medium/campaign/content/term`, `fbclid`, `gclid`, `document.referrer`, and `window.location.href`. That snapshot is held in a `useRef` (so a post-submit URL rewrite doesn't lose it) and forwarded in the POST body to `/api/forms/[id]/submit`, which validates each field (≤500 chars, trimmed) via `normalizeAttribution()` and writes it to `contact.attribution`. `source` falls back to `utm_source` when set, otherwise the legacy `"website"`. After a successful submission, `trackLeadEvent()` fires a Meta Pixel `Lead` event client-side before any redirect — once the browser navigates the pixel script unloads with the page. **Iframe gotcha:** the captured URL is the iframe's URL, not the host page's (cross-origin blocks `window.parent.location`). Agencies embedding via iframe must encode UTMs in the iframe `src` for them to flow through.
- **Site-wide tracking scripts** — [src/app/layout.tsx](src/app/layout.tsx) conditionally loads Meta Pixel (when `NEXT_PUBLIC_META_PIXEL_ID` is set), Google Tag Manager (when `NEXT_PUBLIC_GTM_ID` is set), and Crisp Chat (when `NEXT_PUBLIC_CRISP_WEBSITE_ID` is set). All three follow the same `<Script strategy="afterInteractive">` pattern and ship `<noscript>` fallbacks where applicable (Pixel + GTM). Each is fully optional — leave the env unset to skip. GTM is the documented escape hatch for any tracker Pixel doesn't cover (LinkedIn Insight, TikTok Pixel, Hotjar, custom server-side gtag).
- **Crisp Chat as the support channel** — Crisp is wired site-wide via `NEXT_PUBLIC_CRISP_WEBSITE_ID`. The codebase deliberately routes every "talk to us" path through [src/lib/crisp.ts](src/lib/crisp.ts)::`openCrispChat()` instead of `mailto:` — pricing checkout-error fallback, the privacy-policy contact line. `openCrispChat()` is a typed no-op when the widget isn't loaded, so buyers who clone without configuring Crisp see broken-feeling but non-crashing buttons; document the env var prominently in their setup.
- **`lib/server/` service layer** — a new set of server-only modules (under `src/lib/server/`) that encapsulate complex multi-collection reads + writes. These are used by API routes instead of raw Firestore calls so business logic stays out of route handlers. Example: `conversations-service.ts::upsertConversationForMessage()` is called by all three inbound message webhooks (Twilio/WhatsApp/Meta) to maintain the unified inbox index atomically. Unlike the old `lib/firestore/*` helpers (simple CRUD), the server services own multi-step transactions and can be tested without mounting a Next.js route.
- **QStash schedule auto-registration** — `lib/qstash/register-schedules.ts::ensureSchedulesRegistered()` is called from `instrumentation.ts` on every cold start. It writes two named QStash schedules (gitpage heartbeat + API cleanup) using stable `scheduleId`s. The SDK's `schedules.create()` is idempotent on the same id. A 24h Firestore marker at `system/scheduleRegistration` skips the round-trip on warm hits. The marker is invalidated when `NEXT_PUBLIC_APP_URL` changes so a new domain re-registers. **No Upstash dashboard step needed.**
- **Territory scoping** — when `subAccountDoc.territoryScopingEnabled === true`, the `subAccountCollaborator` role sees only records tagged with their territory. Implemented via Firestore composite indexes `(subAccountId, territoryId)` in `firestore.indexes.json`. Rules don't enforce it — the server-side query enforces it by injecting a `where("territoryId", "==", memberTerritoryId)` clause when loading records for collaborators. Admins always see everything.
- **Community member identity** — community members are NOT Firebase Auth users. They authenticate via magic-link email tokens (minted by `lib/community/member-auth.ts`, stored as short-lived JWT, verified per-request). The member session cookie (`lib/community/member-session.ts`) is separate from the operator session cookie. Community routes under `/api/community/*` use `lib/community/gate.ts::requireCommunityMember()` instead of the standard `requireUid()`. Staff-only routes (admin community management) additionally require `lib/community/staff-guard.ts::requireCommunityStaff()` which checks the operator's Firebase session.

## Automations (Workflow Recipes v1)

AgentStack ships one named recipe — **Speed-to-Lead** (internal `recipeType: "instant_response"`) — that fires on form submission and sends up to three steps: SMS to lead, email to lead, and a static-recipient owner notification. v2 will add Lead Nurture, Pipeline Stage Trigger, Stale Lead Revive, and Booking Lifecycle (the last via cal.com / Calendly webhook integration).

- **Trigger** — [src/lib/automations/triggers.ts](src/lib/automations/triggers.ts) `fireTriggers()` is called from [src/app/api/forms/[id]/submit/route.ts](src/app/api/forms/[id]/submit/route.ts) after the contact is created. It queries enabled `automations` matching the trigger type + form id, creates an `automation_executions` row per match, and schedules step 0 via QStash.
- **Scheduling** — [src/lib/automations/qstash.ts](src/lib/automations/qstash.ts) wraps `@upstash/qstash`. Each step is a separate QStash message that POSTs `/api/automations/step` after the configured delay. Inbound callbacks verify the `Upstash-Signature` header before running anything; without verification keys configured, the route returns 503.
- **Step executor** — [src/lib/automations/executor.ts](src/lib/automations/executor.ts) loads the execution + automation + contact + template + sub-account + agency owner, runs three pre-flight checks (idempotency via `history`, contact opt-out, send-window), resolves merge tags, sends via Resend or Twilio, appends a history entry + activity row, and either schedules the next step or marks the execution complete. Failures during send are caught and logged to history with `success: false` rather than aborting; QStash 5xx triggers built-in retry.
- **Send-window** — stored on `subAccounts/{id}.sendWindow = { startHour, endHour, timezone }`. The executor checks current time in the configured zone via `Intl.DateTimeFormat`; outside the window, the same step gets republished to QStash with a fresh `nonce` for the next window start.
- **Opt-out compliance** — every email body must include `{{unsubscribeLink}}` (template editor enforces). The link is HMAC-signed (`AUTOMATIONS_TOKEN_SECRET`) and resolves to `/u/[token]` which POSTs `/api/u/[token]` to flip `contact.emailOptedOut = true`. Twilio inbound STOP/START is parsed by `/api/webhooks/twilio/inbound` (signature-verified against the receiving workspace's own Twilio auth token, not a platform variable); matching contacts (lookup by phone) get `smsOptedOut` flipped. Twilio's webhook URL needs `/api/webhooks/twilio/inbound` configured under the number's "A MESSAGE COMES IN" setting.
- **Idempotency** — QStash retries on 5xx. The executor's first action is `if (execution.history.some(h => h.stepIndex === stepIndex)) return` so retries don't double-send.
- **Local dev** — QStash needs a public callback URL. Run `ngrok http 3000` and set `NEXT_PUBLIC_APP_URL` to the ngrok HTTPS URL while testing automations.

## Bulk email broadcasts (v1)

The contacts page exposes a **Send bulk email** action that fans out a chosen email template to a filtered audience (all contacts / a specific tag / a pipeline stage). Implementation reuses the automations infrastructure — same template engine, same merge tags, same QStash for fan-out, same `{{unsubscribeLink}}` opt-out path.

- **UI**: [src/components/contacts/bulk-email-dialog.tsx](src/components/contacts/bulk-email-dialog.tsx) lets the operator pick template + audience filter and shows a live recipients/skipped preview computed from the loaded contact list. Confirm posts to `/api/broadcasts/email/send` and routes to the broadcast detail page.
- **Send route**: [src/app/api/broadcasts/email/send/route.ts](src/app/api/broadcasts/email/send/route.ts) validates the template (must be type `email`, must contain `{{unsubscribeLink}}`), resolves the audience via [src/lib/broadcasts/audience.ts](src/lib/broadcasts/audience.ts) (pre-skips opted-out + missing-email contacts), creates the `broadcasts/{id}` parent doc + `sends/{contactId}` rows in 500-doc batches, and fans out to QStash with one staggered message per recipient at 5/sec (well under Resend's free-tier 10 req/sec cap). Hard-capped at 25,000 recipients per broadcast.
- **Step executor**: [src/app/api/broadcasts/email/step/route.ts](src/app/api/broadcasts/email/step/route.ts) is the QStash callback. Verifies signature, idempotency-checks the send row (status !== queued → ignore), re-checks `contact.emailOptedOut` live (operator could have flipped it mid-batch), renders merge tags, calls Resend, writes the row's status + atomically increments parent totals. Failed sends are recorded as `status: "failed"` and return 200 — one bounce never retry-storms the batch. The route is in `PUBLIC_PATHS`; security is the QStash signature.
- **List + detail pages**: `/sa/[id]/broadcasts` and `/sa/[id]/broadcasts/[broadcastId]` — onSnapshot-driven, so totals and per-recipient status update live as the fan-out drains.
- **Compliance**: every bulk email goes through the same `validateEmailBody` check that requires `{{unsubscribeLink}}` (CAN-SPAM). Per-recipient unsubscribe links resolve at `/u/[token]`, HMAC-signed with `AUTOMATIONS_TOKEN_SECRET`, flip `contact.emailOptedOut` on click. Pre-flight + live opt-out checks ensure opted-out contacts are never sent.
- **No SMS broadcasts in v1** — bulk SMS needs A2P 10DLC throughput awareness, consent-source audit fields, and TCPA-grade safeguards that are explicitly deferred to Phase 2.

## AI Agents (Web Chat + SMS) v1

A single AI agent powers multiple channels per sub-account. Shipped inbound channels: **Web Chat** (embeddable widget), **SMS** (auto-replies on the dedicated Twilio number), **WhatsApp** (auto-replies on the Twilio WhatsApp sender — preview), and **Voice** (Vapi-powered AI answering inbound calls). One shipped outbound channel: **Outbound Voice** (the AI proactively dials contacts — see "Outbound Voice channel" below). **Email** + **Google Business Profile** are scaffolded as hidden "coming soon" placeholders (`comingSoon: true, hidden: true` in [src/components/ai-agents/channels.ts](src/components/ai-agents/channels.ts) — their pages resolve if visited directly but they're omitted from the nav). The channel registry in `channels.ts` is the single source of truth for which channels exist + their shipped/coming-soon state.

### Data model — shared profile + per-channel configs

The pre-refactor layout had one combined doc per channel. The current model splits that into:

- **Profile** (`subAccounts/{id}/aiAgent/profile`) — the agent's identity. `systemPrompt`, `businessName`, `hoursStart/End`, `timezone`, `escalationKeywords[]`, `escalationNotifyEmail`. Also carries the **legacy** single-page KB fields (`websiteUrl`, `websiteKb`, `websiteKbFetchedAt`) — frozen since Knowledge Base v2 shipped (see below): still readable, no longer written to, auto-migrated into a real KB source on first read.
- **Per-channel** (`subAccounts/{id}/aiAgent/{channelId}`) — operational toggles. `enabled`, `contextMessageCount`, `modelOverride`, `escalationKeywordsOverride` (null = inherit from profile), `escalationNotifyEmailOverride`, `totalTokensUsed`. The `web-chat` doc nests a `webChat: { allowedDomains, welcomeMessage, accentColor, position }` block; SMS leaves it null.

[src/lib/comms/ai/agent.ts](src/lib/comms/ai/agent.ts) `resolveAgent(subAccountId, channelId)` reads both in parallel and produces a `ResolvedAiAgent` with an `effective` block applying channel overrides. The orchestrators only consume `effective`. Lazy migration: `maybeMigrateLegacy()` runs on every read and silently splits the legacy `aiConfig/main` doc into the new shape one time per sub-account.

### LLM gateway — OpenRouter

[src/lib/comms/ai/openrouter.ts](src/lib/comms/ai/openrouter.ts) `callAi()` POSTs to OpenRouter's OpenAI-compatible chat endpoint. One key (`OPENROUTER_API_KEY`) covers every model the gateway exposes — Anthropic, OpenAI, Google, etc. Default is `anthropic/claude-haiku-4.5` (~$0.005-0.02 per SMS exchange); per-channel override lets premium tiers point at Opus 4.7. Returns `{ text, promptTokens, completionTokens, totalTokens, model }`. The deployment-wide default is `AI_REPLIES_DEFAULT_MODEL` (optional env var, falls back to Haiku). Credit rejection fails closed by default; `AI_REPLIES_CREDIT_FALLBACK_MODEL` permits an explicitly reviewed emergency fallback.

### System prompt — channel-aware safety rails + KB

[src/lib/comms/ai/prompt.ts](src/lib/comms/ai/prompt.ts) `buildSystemPrompt()` is the single source of truth for the LLM system message. It composes 5 sections: persona (from profile) → channel-specific safety rails → Business Profile block (always fully included when populated) → retrieved Knowledge Base chunks (top-K relevant snippets — see "Knowledge Base v2 (RAG)" below) → contact context block (when a contact is identified). Every orchestrator (SMS, WhatsApp, Voice, Web Chat) AND the "Test this persona" dry-run endpoint use it, so what you preview matches what the bot actually receives.

Safety rails differ per channel:
- **SMS**: ≤320 chars, no emoji, no markdown, no specific prices/medical/legal commitments.
- **Web Chat**: 1-3 short paragraphs, light markdown allowed, at most one emoji per reply, plus instructions for the `[[form fields="…"]]` and `[[capture …]]` lead-capture markers (see "Lead capture" below).

The retrieved-knowledge block tells the model: "Use them as factual reference only — never quote raw markdown or links. If the answer isn't covered here, fall back to 'let me check with the team'."

### Knowledge Base v2 (RAG) — multi-source, retrieval-backed

Replaces the old single Firecrawl-scraped homepage snapshot with a real multi-source knowledge base: operators add any number of sources, each ingested in the background and chunked + embedded, and only the chunks relevant to the *current* inbound message get pulled into the prompt — instead of concatenating the entire KB into every single turn. This is what lets a sub-account attach a genuinely large knowledge base (a multi-page site, several PDFs, dozens of manual Q&As) without every reply ballooning in cost or blowing past context limits.

**Sources.** `subAccounts/{id}/knowledgeBase/{sourceId}` — one doc per source, four types: `"url"` (a single webpage or PDF — Firecrawl scrapes PDFs natively, no separate parser needed), `"crawl"` (a root URL crawled up to `maxPages`, default 20), `"qa"` (a manual question/answer pair), `"text"` (pasted long-form content for anything not hosted at a public URL — a policy, a script). Each carries `status` (`pending → processing → ready | failed`), `errorMessage`, `chunkCount`, `lastSyncedAt`. Managed from AI Agents → Overview → **Knowledge base** ([src/components/ai-agents/knowledge-base-section.tsx](src/components/ai-agents/knowledge-base-section.tsx)) — an `onSnapshot`-driven list with per-source Re-sync/Remove actions and an "Add source" dialog.

**Ingestion pipeline** (async, QStash-backed — mirrors the website builder's poll-until-terminal pattern): `POST /api/sub-accounts/[id]/knowledge-base/sources` creates the source doc and schedules the first ingest step via `publishCallback()`. `POST .../sources/[sourceId]/ingest-step` (public, `Upstash-Signature`-verified, in `PUBLIC_PATH_PATTERNS`) is the worker — fetches content by type (`scrapeUrl()`/`startCrawl()`+`getCrawlStatus()` from [src/lib/firecrawl/client.ts](src/lib/firecrawl/client.ts) for `url`/`crawl`; direct for `qa`/`text`), chunks it via [src/lib/knowledge-base/chunk.ts](src/lib/knowledge-base/chunk.ts)::`chunkText()` (paragraph-aware, ~2800 chars with ~100-char overlap, no tokenizer dependency), embeds every chunk via [src/lib/embeddings/openai.ts](src/lib/embeddings/openai.ts)::`embedTexts()` (`text-embedding-3-small`, 1536 dimensions), and writes them to the `chunks` subcollection with `FieldValue.vector(embedding)`. A `"crawl"` source is async on Firecrawl's side — if not done within one worker invocation, it reschedules itself (20s interval, 45-attempt/~15-min cap) exactly like [src/app/api/sub-accounts/[id]/website/[siteId]/poll/route.ts](src/app/api/sub-accounts/[id]/website/[siteId]/poll/route.ts) does for gitpage builds. `POST .../sources/[sourceId]/resync` re-runs ingestion (re-fetch + re-chunk + re-embed, overwriting old chunks); `DELETE .../sources/[sourceId]` removes the source + its chunks (`recursiveDelete`).

**Retrieval.** [src/lib/knowledge-base/retrieve.ts](src/lib/knowledge-base/retrieve.ts)::`retrieveRelevantChunks(subAccountId, queryText, topK=5)` embeds the current inbound message and runs a Firestore vector search — `collectionGroup("chunks").where("subAccountId","==",id).findNearest({vectorField:"embedding", queryVector, limit: topK, distanceMeasure:"COSINE"})` — returning only the top-K matching chunks' text. Best-effort by design: any failure (embeddings not configured, no index yet, a transient API error) returns `[]` rather than throwing — a knowledge base is enrichment, never something that should block a reply from going out. Called once per inbound message by every orchestrator (`lib/comms/ai/respond.ts` for SMS/WhatsApp, `lib/comms/web-chat/respond.ts`, the Vapi voice LLM webhook) right before `buildSystemPrompt()`.

**The Business Profile stays separate and untouched.** It's compact, operator-typed, always fully included — retrieval doesn't apply there, only to this bulk-reference-material system.

**Legacy migration.** The pre-v2 single-page KB (`profile.websiteUrl`/`websiteKb`) auto-migrates: the first time the sources list loads for a sub-account, [src/lib/knowledge-base/migrate-legacy.ts](src/lib/knowledge-base/migrate-legacy.ts)::`maybeMigrateLegacyWebsiteUrl()` checks for an existing `"url"`-type source pointing at the saved `websiteUrl`; if none exists, it creates one and schedules ingestion — same lazy one-time-split shape as `agent.ts::maybeMigrateLegacy()`. The legacy fields stay on the profile doc afterward (harmless, unread) but stop being written to.

**Setup contract.** New optional env var `OPENAI_API_KEY` (separate provider from `OPENROUTER_API_KEY` — OpenRouter only proxies chat completions, not embeddings). Without it, sources can still be added but ingestion returns a friendly "OpenAI embeddings aren't configured" error and stays stuck at `pending`. **Requires a Firestore vector index** — declared in `firestore.indexes.json` (`chunks` collection group, `subAccountId` ASC + `embedding` VECTOR dimension 1536) and deployed the same way as every other index: `firebase deploy --only firestore:rules,firestore:indexes`. Without the index, `findNearest()` queries fail and retrieval silently returns `[]` (graceful — replies still go out, just without KB grounding) until the index finishes building.

### SMS channel

[src/lib/comms/ai/respond.ts](src/lib/comms/ai/respond.ts) `maybeRespondWithAi()` is the SMS orchestrator. Invoked from [src/app/api/webhooks/twilio/inbound/route.ts](src/app/api/webhooks/twilio/inbound/route.ts) ONLY when the inbound is in dedicated-Twilio mode AND `aiIsConfigured()` AND the resolved agent's `effective.enabled` is true. Pre-flight guards: contact opted-out → skip, empty persona → skip, outside hours → skip, escalation keyword in message → email + skip. Else loads recent message history + the contact context block, builds the system prompt, calls the LLM, sends via Twilio's `sendSmsForSubAccount()`, persists the outbound message + activity row + increments the channel's token counter.

The orchestrator is **channel-agnostic via a transport** (`getChannelTransport()` in `respond.ts`): SMS and WhatsApp share the same guards → context → LLM → send → log flow, differing only in the message-thread subcollection (`messages` vs `whatsappMessages`), the opt-out flag (`smsOptedOut` vs `whatsappOptedOut`), the provider send fn, and the activity label. Web Chat + Voice have their own orchestrators and never call `maybeRespondWithAi`.

### WhatsApp channel — Twilio (session messaging, v1)

WhatsApp is delivered over Twilio and **reuses the sub-account's existing dedicated Twilio credentials** (the same `accountSid` + `authToken` as SMS) plus a dedicated WhatsApp sender number stored on `twilioConfig.whatsappFromNumber` (+ optional `twilioConfig.whatsappSandbox` for testing via Twilio's shared sandbox). Configured under Settings → SMS (a "WhatsApp sender" sub-panel), managed by `POST/DELETE /api/sub-accounts/[id]/twilio/whatsapp`.

- **Gated three ways before it'll reply:** the agency `whatsappEnabledByAgency` gate, a configured WhatsApp sender (`subAccountWhatsappIsConfigured()`), and a non-empty persona prompt (shared with every channel). The channel settings live at AI Agents → WhatsApp ([whatsapp-channel-section.tsx](src/components/ai-agents/whatsapp-channel-section.tsx)); the channels API route adds the agency-gate 403 + sender 400 on enable.
- **Inbound:** [src/app/api/webhooks/twilio/whatsapp/inbound/route.ts](src/app/api/webhooks/twilio/whatsapp/inbound/route.ts) — dedicated-only (no shared-env fallback). Strips the `whatsapp:` address prefix, resolves the sub-account by `whatsappFromNumber`, enforces the agency gate, validates the Twilio signature, flips `whatsappOptedOut` on STOP/START, stores inbound to `contacts/{id}/whatsappMessages/{sid}`, and dispatches `maybeRespondWithAi({channelId: "whatsapp"})`. Unlike SMS dedicated mode, an inbound from an **unknown** number auto-creates a Contact (phone-first, name from the Twilio `ProfileName` param, `source: "whatsapp"`, via `createContactServerSide` so `contact.created` fires) and then replies — so a public "Contact Us on WhatsApp" link captures brand-new leads. The lone exception: a never-seen number whose *first* message is STOP/START is dropped without minting a contact.
- **Safety rails:** `buildSafetyRails()` has a `whatsapp` branch — richer than SMS (emoji ok, `*single-asterisk*` bold, longer messages) but markerless (the reply is sent verbatim; no `[[capture]]` parsing on this channel).
- **Manual send + 24h window:** the contact profile renders a WhatsApp thread ([contact-whatsapp-thread.tsx](src/components/contacts/contact-whatsapp-thread.tsx)) when a sender is configured + the agency gate is on. Operators reply via [/api/comms/whatsapp/send](src/app/api/comms/whatsapp/send/route.ts), which enforces WhatsApp's **24-hour session window** (free-form sends only within 24h of the contact's last inbound; 409 otherwise). Re-opening a closed window needs an approved message template — explicitly **deferred to v2** (no template manager, no proactive/automation/broadcast WhatsApp sends in v1). The AI auto-reply path doesn't need the window guard — it only ever responds to a just-received inbound.

### WhatsApp message templates (v2 foundation — BUILT)

Templates are Meta-pre-approved messages — the only compliant way to start or re-open a WhatsApp conversation outside the 24h window. Twilio is the BSP, so submission is API-driven via Twilio's **Content API** (`content.twilio.com`, authed with the sub-account's own Twilio creds — the operator never touches Meta Business Manager). Meta makes the approval decision; we relay + poll for it.

**Built (foundation):**

- **Storage:** `subAccounts/{id}/whatsappTemplates/{id}` ([src/types/whatsapp-templates.ts](src/types/whatsapp-templates.ts)) — body with positional `{{1}}` variables, each variable carrying a `source` (`merge_tag` | `manual`), a mapped merge tag, and a sample value; plus `contentSid`, `status` (`draft → submitting → pending → approved | rejected | failed | paused | disabled`), `rejectionReason`, and poll bookkeeping.
- **Content API wrapper:** [src/lib/comms/whatsapp/templates-api.ts](src/lib/comms/whatsapp/templates-api.ts) — `createContentTemplate` / `submitForWhatsappApproval` / `fetchApprovalStatus` via REST + Basic auth (SDK-version-independent). `sendWhatsappTemplateForSubAccount` in [twilio.ts](src/lib/comms/twilio.ts) sends an approved template via `messages.create({ contentSid, contentVariables })`.
- **Routes:** CRUD at `/api/sub-accounts/[id]/whatsapp-templates` (+ `/[templateId]` PATCH/DELETE, drafts/rejected/failed only) and `/[templateId]/submit` (creates the Content + approval request, schedules the first poll). The approval **poll** at `/api/sub-accounts/[id]/whatsapp-templates/poll` is a QStash signature-verified callback mirroring the website-builder poll, with a backoff tail (20s for ~5 min, then 5-min ticks out to ~4h). Added to middleware `PUBLIC_PATH_PATTERNS`. All gated by the agency WhatsApp gate + a configured sender + admin.
- **Starter gallery:** [src/lib/comms/whatsapp/starter-templates.ts](src/lib/comms/whatsapp/starter-templates.ts) — 7 curated, policy-clean starters mapped to existing features (Lead acknowledgement, Booking confirmation/reminder, Quote ready, Payment reminder, Re-engagement, Review request). Selecting one pre-fills the builder; each still goes through Meta approval. Marketing starters carry a `Reply STOP to opt out` footer.
- **Variable → merge-tag mapping:** [src/lib/comms/whatsapp/resolve-template-variables.ts](src/lib/comms/whatsapp/resolve-template-variables.ts) resolves `merge_tag` variables against the contact (reusing the automation `resolveMergeTags` subject); `manual` variables are typed at send time. Sample values are submitted to Meta for review.
- **UI:** template manager at `/sa/[id]/ai-agents/whatsapp/templates` ([whatsapp-templates-manager.tsx](src/components/ai-agents/whatsapp-templates-manager.tsx)) — gallery + builder + live status list (onSnapshot). The contact WhatsApp thread gains a "Send template" panel ([whatsapp-template-sender.tsx](src/components/contacts/whatsapp-template-sender.tsx)) → `/api/comms/whatsapp/send-template`, the compliant way to message a contact whose 24h window has closed.

**NOT built (later passes, deliberately deferred):** templates in **automations** (a `whatsapp_template` step — also needs the recipe engine extended past `instant_response`) and **broadcasts** (a bulk WhatsApp-template channel mirroring email broadcasts). Also: media/header/button templates (v2 foundation is text-only) and editing of *approved* templates (Meta makes them immutable — create a new one). The session-only v1 inbound/freeform path is untouched — templates are purely additive.

### Facebook Messenger + Instagram DM inbox (PREVIEW — two-way)

Two unified-inbox channels delivered over the Meta Graph API. **Agency-gated + off by default** via `metaInboxEnabledByAgency` (see the feature-gates table) — the entire surface stays invisible until the agency flips it on for a sub-account. Both channels ride **one** Meta connection (a Facebook Page + its linked Instagram business account), so they're connected/disconnected together.

> **ONE shared connection.** The inbox AND the Social Planner ride the **same** `metaConfig` record (one Page, one token). There is exactly one connect/disconnect surface — the **"Facebook & Instagram"** card in Settings — and `metaConfig.capabilities = { inbox, publish }` records what the stored token can actually do, so the two features never disagree. Do NOT add a second connect flow for a new Meta feature; extend the scopes + capabilities instead. See "Social Planner v1".

- **Connection model:** per-sub-account `subAccountDoc.metaConfig` ({@link MetaConfig} in [src/types/tenancy.ts](src/types/tenancy.ts)) holds the Page id/name, long-lived Page access token (stored like `twilioConfig.authToken`), linked IG account id/handle, and **`capabilities: { inbox, publish }`** — derived at connect time from the permissions Meta actually GRANTED (`/me/permissions`) intersected with the agency gates that were on. Helpers `metaCanInbox()` / `metaCanPublish()` live in the client-safe [src/lib/comms/meta-capabilities.ts](src/lib/comms/meta-capabilities.ts) (kept out of the `server-only` `meta.ts` so client components can import them). Legacy connections (pre-capabilities) read `inbox` as true (it worked) and `publish` as false (must reconnect to gain posting). Populated by the OAuth callback; null until connected.
- **Connect flow (shared, gate-aware, ONE stable callback):** [src/app/api/sub-accounts/[id]/meta/connect/route.ts](src/app/api/sub-accounts/[id]/meta/connect/route.ts) (admin-only; allowed when **EITHER** the inbox gate **OR** the Social gate is on + `metaAppConfigured()`) redirects to Facebook Login with the app's single redirect URI, `metaRedirectUri()` = `${NEXT_PUBLIC_APP_URL}/api/oauth/meta/callback` — registered ONCE in the Meta app; adding a workspace never needs a Meta change. Scopes come from `metaScopeList({ inbox, publish })`: Page discovery always, messaging only when the inbox gate is on, `pages_manage_posts` + `instagram_content_publish` only when the Social gate is on. The workspace travels only in the HMAC-signed `state` (`signMetaState`/`verifyMetaState`: workspace id, the admin's uid, requested feature groups, issued-at; 15-min TTL). → [src/app/api/oauth/meta/callback/route.ts](src/app/api/oauth/meta/callback/route.ts) verifies the signature BEFORE trusting anything in it, requires the signed-in user to be that same admin, re-checks the gates, exchanges the code, records `grantedScopes`/`declinedScopes` + capabilities, and only then connects via [lib/comms/meta-connect.ts](src/lib/comms/meta-connect.ts)::`finalizeMetaConnection()` — the single place `metaConfig.connected` becomes true. Several Pages → the choice waits server-side (`secrets/metaPending`, 15 min) and the admin picks one on the Settings card (`GET/POST /api/sub-accounts/[id]/meta/pages`). The old per-workspace `/api/sub-accounts/[id]/meta/callback` is gone. The redirect URI + webhook URL to register appear only on **Agency → Settings → Facebook & Instagram app setup**, never on a workspace's card. Disconnect: `DELETE .../meta` clears `metaConfig` (best-effort webhook unsubscribe; history + scheduled posts kept) — **removes both the inbox AND posting**, which is why the Social Planner tab is read-only and points here.
- **Inbound webhook:** [src/app/api/webhooks/meta/route.ts](src/app/api/webhooks/meta/route.ts) — GET is the verify-token handshake; POST verifies `X-Hub-Signature-256` (HMAC of the raw body with the app secret), routes by Page id (Messenger) / IG account id (Instagram), **re-enforces the agency gate**, reconciles/creates a Contact by `contact.metaUserId` (Meta DMs carry no phone/email; `source: "facebook" | "instagram"`), writes the inbound to `contacts/{id}/metaMessages` (channel-discriminated subcollection), and updates the unified-inbox index via the shared `upsertConversationForMessage()`. Public path; always 200 so Meta doesn't retry-storm. Echoes + non-text events are ignored.
- **Outbound (reply):** [src/app/api/comms/meta/send/route.ts](src/app/api/comms/meta/send/route.ts) — manual reply from the inbox. Mirrors the WhatsApp send route: re-enforces the agency gate, requires a connected Page (+ linked IG for Instagram) and a `contact.metaUserId`, enforces Meta's **24-hour standard messaging window** (409 `session_window_closed` outside it — message tags are a later release), sends via `sendMetaMessage()`, then writes the outbound `metaMessages` row + a `messenger_sent`/`instagram_sent` activity + the inbox index (`pauseBot`). The composer ([conversation-composer.tsx](src/components/conversations/conversation-composer.tsx)) posts here with `{contactId, body, channel}`; `availableChannels` adds messenger/instagram only when the gate's on, a Page is connected, the contact has a `metaUserId`, and that channel is in the conversation's `channelsSeen`. The thread ([conversation-thread.tsx](src/components/conversations/conversation-thread.tsx)) merges `metaMessages` alongside SMS/WhatsApp.
- **Lib:** [src/lib/comms/meta.ts](src/lib/comms/meta.ts) (`server-only`) — `metaAppConfigured()`, `metaScopeList({ publish })`, OAuth URL + signed `state`, `X-Hub-Signature-256` verification, code→token exchange, `me/accounts` page listing, `getGrantedScopes()` (`/me/permissions`), page (un)subscribe, profile-name lookup, `sendMetaMessage()`, and the Social Planner publish helpers `publishToFacebookPage()` / `publishToInstagram()`. Graph version pinned `v21.0`. Pure capability helpers (`metaCanInbox` / `metaCanPublish` / `deriveMetaCapabilities`) live in the client-safe [src/lib/comms/meta-capabilities.ts](src/lib/comms/meta-capabilities.ts).
- **Settings UI:** [src/components/settings/sub-account-meta-section.tsx](src/components/settings/sub-account-meta-section.tsx) under Settings — the unified **"Facebook & Instagram"** card. **Self-gating** — early-returns `null` unless the caller is admin AND **at least one** Meta gate (inbox or Social) is on. The single connect/reconnect/disconnect surface for everything Meta on the sub-account; shows the connected Page + IG handle, **capability badges** (Inbox / Posting, each enabled-or-not-granted from `metaConfig.capabilities`), and the webhook URL + OAuth redirect URI to register in the Meta app. The Social Planner's Connections tab is a read-only mirror that deep-links here.
- **Identity / merge:** a Messenger/IG DM only yields a page-scoped id (`metaUserId`), so a sender already in the CRM (by email) becomes a *second, Meta-only* contact (`source: facebook/instagram`, brand-coloured badge). A **scoped "Link to existing contact"** action ([link-contact-button.tsx](src/components/contacts/link-contact-button.tsx) on the profile header, admin-only, shown only when `metaUserId` is set) merges the stub into a chosen existing contact: [POST /api/contacts/[id]/link](src/app/api/contacts/[id]/link/route.ts) moves the stub's message subcollections, re-points every record that referenced it (deals/tasks/events/quotes/submissions/web-chat/voice — same set as the delete guard), merges the inbox conversation index, stamps `metaUserId` onto the survivor, and recursively deletes the stub. Blocks if the target already has a *different* `metaUserId` (409). A general any-to-any merge is still deferred.
- **Firestore rules:** `contacts/{id}/metaMessages` is member-read / `readAt`-only-update / server-only-create — same shape as `messages` + `whatsappMessages`. **Run `firebase deploy --only firestore:rules` after pulling this** or the thread's client read of `metaMessages` is denied (thread shows empty for FB/IG).
- **Token auto-refresh (no re-sign-in needed):** the OAuth callback exchanges the short-lived code for a long-lived (~60 day) USER token via `exchangeForLongLivedUserToken()` (Meta's `fb_exchange_token` grant) BEFORE deriving the Page token — the Page token inherits whichever user token it was fetched with, so skipping this step would have made every connection die almost immediately. That long-lived user token is stored alongside the Page token in the secrets subcollection (`subAccounts/{id}/secrets/meta`, `MetaSecrets.userAccessToken`). The weekly `agentstack-meta-token-refresh` QStash schedule (see `lib/qstash/register-schedules.ts`) fans out to [src/lib/comms/meta-refresh.ts](src/lib/comms/meta-refresh.ts)::`refreshMetaConnection()` for every connected sub-account: it re-exchanges the stored user token for a fresh one (Meta allows this as long as the current one hasn't expired yet, which is what makes the connection effectively permanent) and re-derives a fresh Page token from it. On any failure — revoked access, the Page removed, a legacy connection made before this existed with no stored user token to refresh from — it sets `metaConfig.needsReconnect = true` rather than letting sends fail silently; the Settings card ([sub-account-meta-section.tsx](src/components/settings/sub-account-meta-section.tsx)) surfaces this as an explicit amber "this connection needs to be refreshed" banner with a Reconnect button, never a guess. A successful reconnect clears the flag automatically (the callback does a full-object `metaConfig` write, not a merge).
- **Env:** `META_APP_ID`, `META_APP_SECRET`, `META_WEBHOOK_VERIFY_TOKEN` (optional — absent → the card shows "not configured on this deployment"; OAuth `state` reuses `AUTOMATIONS_TOKEN_SECRET`).
- **AI auto-reply (shipped):** the inbound webhook hands each first-delivery text message to the shared `maybeRespondWithAi` pipeline as channel `"meta"` (config doc `subAccounts/{id}/aiAgent/meta`, AI Agents → Messenger & Instagram; enable needs the inbox gate + a connected Page). Same gates as SMS/WhatsApp (opt-out, persona, hours, escalation keywords, per-conversation bot mode), plus: no send outside Meta's 24-hour window (held as a draft), and — on every channel — replies with fair-housing language are held as a draft and escalated, credentials are redacted. A send failure writes a `status: "failed"` AI row to the thread; a token error also sets `metaConfig.needsReconnect`.
- **NOT yet (deferred):** out-of-window sends via message tags / `HUMAN_AGENT`, multi-Page selection (connect picks the first managed Page), and rich media (text only). The hard external dependency remains **Meta App Review**; all code degrades gracefully until creds exist.

### Web Chat channel — widget + iframe architecture

The widget is a 4KB hand-written vanilla JS loader at [public/widget.js](public/widget.js). The snippet that goes on the client's site is one line (the Web Chat settings page generates it for the operator with the current deployment's URL baked in):

```html
<script src="https://YOUR-DEPLOYMENT-DOMAIN/widget.js" data-sa="sa_xxx" async></script>
```

What the loader does, in order:
1. Reads `data-sa` from its own `<script>` tag and derives the AgentStack origin from its own `src`.
2. `GET /api/web-chat/config?sa=…` to fetch theme + welcome + enabled state. **This** call's Origin header IS the client's site (called from parent-page context), so this is the request the per-sub-account `allowedDomains` allowlist gates. When the origin isn't allowed, the endpoint returns 200 + `{enabled: false}` (no console error) and the loader silently no-ops.
3. Injects a fixed-position floating bubble button using inline styles (no CSS dependencies).
4. On click → lazy-creates an `<iframe src="/embed/chat/[saId]?p=<parentURL>">` and fades it in. The iframe stays in the DOM after close, just hidden via `display:none`, so reopens are instant and preserve state.

The iframe target is a real Next.js page at [src/app/(embed)/embed/chat/[subAccountId]/page.tsx](src/app/(embed)/embed/chat/[subAccountId]/page.tsx) wrapped in a minimal layout that bypasses dashboard chrome. Renders [src/components/web-chat/chat-window.tsx](src/components/web-chat/chat-window.tsx) — fully self-contained with inline styles + a `<style>` block, immune to host-page CSS bleed.

**postMessage** is used in one direction only: iframe → parent for `{type: "close"}` events when the visitor clicks the X. The loader responds by fading the iframe out.

**Cross-origin headers** are configured in [next.config.ts](next.config.ts): `Content-Security-Policy: frame-ancestors *;` on `/embed/*` so any third-party site can iframe it, and `Access-Control-Allow-Origin: *` + a 5-minute cache on `/widget.js`. Both the `/embed/*` route group and `/api/web-chat` are added to `PUBLIC_PATHS` in middleware.

**Crisp-skip:** the root layout's analytics scripts (Crisp, Pixel, GTM) live in [src/components/analytics-scripts.tsx](src/components/analytics-scripts.tsx) which checks `usePathname()` and returns null on `/embed/*`. Without this skip, Crisp's own chat widget would render INSIDE the AgentStack chat iframe — visually broken.

### Web Chat API + security model

Three public endpoints under `/api/web-chat`:
- **`GET /api/web-chat/config?sa=…`** — origin-gated (this is the access control choke-point). Returns theme + welcome.
- **`POST /api/web-chat/message`** — visitor → bot turn. **No origin check** — the iframe is always on AgentStack's domain, so the Origin header would always be our own host, making the check useless. Instead: channel-enabled check, valid sessionId (16-64 char URL-safe regex), 1-2000 char message length, per-IP cap (60/hour) + per-session cap (30 messages) via in-memory LRU in [src/lib/comms/web-chat/rate-limit.ts](src/lib/comms/web-chat/rate-limit.ts), plus the per-channel `totalTokensUsed` counter that caps disaster scenarios. A motivated attacker who scrapes a `data-sa` could call this endpoint directly, but the rate limits + token budget make it uneconomical. If abuse is ever observed, the next step is HMAC-signed tokens issued by `/config` and required by `/message`.
- **`POST /api/web-chat/capture`** — the inline-form submission endpoint (see Lead capture below).

All three respond with CORS headers (`Access-Control-Allow-Origin: *`) so the iframe's fetches never throw a console error.

### Lead capture — two marker mechanisms

The bot can emit one of two markers at the end of its reply when it needs contact details:

**`[[form fields="name,email,phone"]]` (preferred)** — Server strips the marker, returns `formFields` in the `/message` response. Widget renders an inline form below the bot bubble with the requested fields, plus a Skip button. On submit, `POST /api/web-chat/capture` validates email + phone, calls `reconcileContactFromCapture()` (email-match within sub-account wins, otherwise creates a new `source: "web-chat"` Contact), links `session.contactId`, returns a templated thank-you (no extra LLM call), and triggers the follow-up pipeline.

**`[[capture name="…" email="…" phone="…"]]` (fallback)** — Used when the visitor volunteered details in free text without being asked. Bot extracts them, server strips the marker + runs the same reconciliation. No form rendered.

**One-shot enforcement** — Once `session.contactId` is set OR `session.capturePromptShownAt` is stamped, the orchestrator suppresses re-emission server-side (even if the LLM ignores instructions) AND injects a `--- SESSION STATE ---` block into the system prompt telling the model not to ask again.

### Follow-up pipeline on capture

Every successful capture triggers [src/lib/comms/web-chat/follow-up.ts](src/lib/comms/web-chat/follow-up.ts) `createFollowUpActions()`, which is best-effort and never blocks the visitor's thank-you reply:

1. **Task** — creates a row in the `tasks` collection: title `"Follow up with [identity] from Web Chat"`, due end-of-today, `contactId` set, notes carry the captured fields + last visitor message + page URL. The id is stamped onto `session.pendingFollowUpTaskId`.
2. **Email** — sends to `escalationNotifyEmail` (channel override wins, else profile default) via Resend. HTML template with the captured details, latest message blockquote, and CTAs deep-linking to the session detail + contact record. Plain-text fallback included for previews.

Failures are logged + returned in the response's `errors` array but never throw. If the escalation email isn't configured, the Task still creates.

### Operator console

`/sa/[id]/ai-agents/web-chat/sessions` (list) and `/sa/[id]/ai-agents/web-chat/sessions/[sessionId]` (detail). Both subscribe to Firestore via `onSnapshot` so new sessions appear + transcripts update live as visitors chat. The list shows filter pills (All / Pending follow-up / Captured / Anonymous / Escalated) with live counts. Each row subscribes to its linked Task and shows a "Pending follow-up" (amber) or "Followed up" (green) badge that flips automatically when the operator marks the task done. The detail page renders a session header (identity + contact deep-link + page URL + status), a follow-up task card with Mark done / Reopen buttons, and the transcript with visitor / bot / form-submission bubbles distinguished.

Phase 2's operator takeover (operator types into the visitor's widget mid-conversation) is **not** shipped — the console is read-only. Building it would require: an outbound-from-dashboard message endpoint that bypasses the LLM, a "bot silenced" session flag, and onSnapshot listening inside the visitor's iframe.

### Contact source

When a Web Chat capture creates a new Contact, `source: "web-chat"` is stamped. The [src/components/contacts/source-badge.tsx](src/components/contacts/source-badge.tsx) renders this as a violet "Web Chat" pill. Form submissions write `source: "website-form"` (blue), distinct from the legacy `"website"` (sky, used by older contacts + as a manual catch-all in the contact-form dropdown). Voice captures stamp `source: "voice"` — see the Voice channel section below.

### Voice channel — Vapi BYOC

The voice channel adds AI-answered inbound phone calls on the same dedicated Twilio number the sub-account already uses for SMS. Vapi handles the realtime audio pipeline (STT via Deepgram, TTS via the configured voice, sub-300ms turn-taking, barge-in); per-turn LLM decisions stream back to our own endpoint so every voice reply runs through the same `resolveAgent()` + `buildSystemPrompt()` + OpenRouter path SMS and Web Chat use. Zero persona drift across channels.

**Two `numberMode` options.** The Voice settings page exposes a radio that chooses between:

- **`twilio-byoc` (default, production)** — Voice attaches to the sub-account's existing dedicated Twilio number via Vapi BYOC. One number serves SMS + Voice with one Twilio bill. The provisioning side-effect (1) creates/updates a Vapi **assistant** wired to our LLM endpoint, and (2) creates a Vapi **phone-number** resource bound to the operator's Twilio creds — Vapi auto-updates Twilio's "A CALL COMES IN" voice URL as part of the BYOC registration, no separate Twilio webhook step. SMS continues to flow through the existing `/api/webhooks/twilio/inbound` route unchanged. Disable tears down both the assistant + phone-number resources (we own both) so idle configs don't accrue Vapi spend.
- **`vapi-managed` (testing)** — Voice attaches to a phone-number resource the operator already provisioned in their Vapi dashboard. Useful for skipping AU regulatory bundles when testing, or for operators who'd rather pay Vapi directly than chain through Twilio. The operator pastes the Vapi phone-number ID into the settings UI; the provisioning side-effect just PATCHes that resource to bind our AgentStack-managed assistant (replacing any previously-assigned assistant). Disable deletes the assistant but only **unbinds** the phone-number (sets `assistantId: null`) since the operator owns it — and preserves the pasted id on the channel doc so re-enable doesn't require re-pasting.

Both modes share the rest of the pipeline identically: same persona/KB resolution, same LLM webhook, same end-of-call handler, same `voiceCalls/{callId}` summary docs. Only the phone-number resource ownership differs.

**The three webhook endpoints.** All sit under `/api/webhooks/vapi/` and are gated by `Authorization: Bearer ${VAPI_WEBHOOK_SECRET}` (set on each assistant during provisioning so Vapi sends it on every callback). Public paths in middleware because security is the header check, not the session cookie.

- **`POST /api/webhooks/vapi/llm/[subAccountId]`** — Vapi's custom-LLM endpoint. Exposes an OpenAI-compatible chat-completion shape; Vapi POSTs every turn. We ignore Vapi's composed system message and replace it with our own `buildSystemPrompt({channelId: "voice"})`. Returns non-streaming JSON (Haiku 4.5 is fast enough; streaming SSE is a future add). Looks up an existing Contact by caller-ID phone for context injection.
- **`POST /api/webhooks/vapi/end-of-call/[subAccountId]`** — fired once per call after Vapi's post-call analysis pass completes. Delegates to [src/lib/comms/voice/end-of-call.ts](src/lib/comms/voice/end-of-call.ts), which reconciles a Contact (phone-first match strategy — caller ID is always present) + creates the Task + sends the escalation email + writes a `voiceCalls/{callId}` summary doc. Always returns 200 so Vapi doesn't retry into duplicate Tasks/emails.
- **`POST /api/webhooks/vapi/status/[subAccountId]`** — thin lifecycle handler. Stamps live call status onto the in-flight summary doc; foundation for a live operator console.

**System prompt — voice safety rails.** [src/lib/comms/ai/prompt.ts](src/lib/comms/ai/prompt.ts)::`buildSafetyRails()` has a voice-channel branch with rules tuned for spoken conversation: 1-2 sentence replies, no markdown / emoji / URLs / character-spelled-out emails, natural conversational fillers, and a lead-capture trigger list adapted for callers ("can someone call me back", "I'd like a quote", etc.). The capture marker is the same `[[capture name="…" phone="…" email="…"]]` the web-chat channel uses — no new marker syntax. The caller's phone is implicit from caller ID; the bot only emits an explicit `phone=` if the caller asked for a callback on a different number.

**Lead capture — shared with Web Chat.** [src/lib/comms/ai/capture.ts](src/lib/comms/ai/capture.ts) and [src/lib/comms/ai/follow-up.ts](src/lib/comms/ai/follow-up.ts) hold the channel-agnostic reconciliation + Task/email pipeline that both Voice and Web Chat use. Web Chat reconciles email-first (visitors type emails deliberately); Voice reconciles phone-first (caller ID is always durable). The reconciler accepts a `source` param so contacts created via voice get `source: "voice"` and via web-chat get `source: "web-chat"`. Task title differs by channel — "Call back X from Voice" vs "Follow up with X from Web Chat" — driven by the `channelLabel` / `taskAction` props on `createCaptureFollowUp`.

**Data model.** `subAccounts/{id}/aiAgent/voice` carries the standard `AiChannelConfig` fields plus a nested `voice: VoiceChannelConfig` block (`greeting`, `voiceProvider`, `voiceId`, `maxCallSeconds`, `vapiAssistantId`, `vapiPhoneNumberId`). The two Vapi linkage ids are server-managed — the operator can't set them via PATCH; they're populated by the provisioning round-trip when the channel is enabled and cleared when it's disabled. `subAccounts/{id}/voiceCalls/{callId}` (doc id = Vapi callId for natural retry-dedup) carries one summary doc per call: caller phone, duration, summary, ended reason, contactId, callbackRequested flag, captured fields, link to the created Task. No turn-by-turn transcript or audio per the v1 spec.

**Gates that prevent silent failure.** Enabling voice requires: (1) agent persona prompt non-empty (shared with SMS/Web Chat), (2) `VAPI_API_KEY` + `VAPI_WEBHOOK_SECRET` + `NEXT_PUBLIC_APP_URL` all set, and (3) the active `numberMode`'s phone-number prerequisite — `twilio-byoc` needs `subAccount.twilioConfig.enabled === true`, `vapi-managed` needs a non-empty `vapiPhoneNumberId` on the saved voice block. Any missing gate returns a 400/503 with a friendly error from the channels API; the operator can't bypass via direct API calls.

### Outbound Voice channel — operator-initiated AI calls

Everything above answers calls **coming in**. Outbound Voice flips the direction: the AI proactively **dials contacts**. It reuses the same provisioned Vapi assistant + phone number as inbound Voice (no second number, no second bill) but runs a different persona, a different first message, and — critically — a native **dialing-compliance gate** before any call is placed. Two entry points: a single click-to-call from a contact, and a bulk campaign over a filtered audience. Surfaced at **AI Agents → Outbound Voice** ([src/components/ai-agents/outbound-voice-section.tsx](src/components/ai-agents/outbound-voice-section.tsx)) plus a call button on the contact-profile header.

**Outbound persona + config.** The `voice` channel doc's nested `VoiceChannelConfig` block carries an outbound section distinct from the inbound greeting: `outboundEnabled` (master switch, independent of inbound `enabled`), `outboundFirstMessage` (what the agent says when the contact picks up — "thanks for calling" makes no sense outbound), `outboundSystemPrompt` (a proactive-conversation persona; falls back to the shared profile persona when blank — the LLM webhook swaps it in when the call metadata marks the call outbound), `outboundWindow` (calling hours, evaluated in the **contact's** local timezone), the three caps (`outboundPerMinuteCap`, `outboundDailyCap`, `outboundPerNumberPerDay`), and `allowedCountries` (optional ISO-3166 alpha-2 allow-list; null = allow all — no US-only assumptions).

**Native compliance gate.** [src/lib/comms/voice/outbound-compliance.ts](src/lib/comms/voice/outbound-compliance.ts)::`checkOutboundCompliance()` runs before any call is placed, so a blocked call spends **zero** Vapi minutes. Checks in order: valid E.164 phone → `contact.voiceOptedOut` (a **separate** flag from `smsOptedOut`) → per-call `consentAck` (Phase 1 consent model — the operator affirms consent at launch) → optional country allow-list → calling window in the contact's timezone (defers the call to the next window rather than dropping it) → durable daily-cap + per-number-frequency check (Firestore count of the last 24h of outbound `voiceCalls`) → in-memory per-minute burst limiter → a **pluggable third-party scrub provider** ([compliance-provider.ts](src/lib/comms/voice/compliance-provider.ts), no-op by default — buyers add a regional DNC/scrub service by implementing one method). First failing check blocks with a machine-readable `code` + human `reason`.

**Single click-to-call.** [src/app/api/comms/voice/call/route.ts](src/app/api/comms/voice/call/route.ts) — auth + can-access-contact → agency gate `outboundVoiceEnabledByAgency === true` (403) → `voice.outboundEnabled === true` (403) → Vapi configured + provisioned (503/400) → compliance gate (422 with `code`/`reason`). On success it places the call via the shared assistant, writes a `voiceCalls/{callId}` placeholder (`direction: "outbound"`, linked to the contact, so the caps count it + the console shows it) + a `voice_call_initiated` activity row. A separate [src/app/api/comms/voice/test-call/route.ts](src/app/api/comms/voice/test-call/route.ts) lets the operator dry-run their own number.

**Bulk campaigns.** Mirrors the bulk-email broadcasts model exactly. [src/app/api/comms/voice/campaign/send/route.ts](src/app/api/comms/voice/campaign/send/route.ts) resolves an audience (reuses `BroadcastAudienceFilter` — all / tag / pipeline-stage — plus optional suppression: recently-called, an excluded prior campaign, or an excluded tag), issues a `VC-YYYY-NNNN` code, creates the `voiceCampaigns/{id}` parent + `recipients/{contactId}` rows in batches, and fans out to QStash one staggered message per recipient at the sub-account's per-minute cap (hard-capped 25k/campaign). [campaign/step/route.ts](src/app/api/comms/voice/campaign/step/route.ts) is the QStash callback — one recipient → the compliance gate → place the call, skip (records `skippedReason`), or defer to the calling window. [campaign/cancel/route.ts](src/app/api/comms/voice/campaign/cancel/route.ts) is the "stop all" kill switch: it flips the campaign to `cancelled` and uses each live row's `callControlUrl` (Vapi `monitor.controlUrl`) to end in-flight calls. Per-recipient row transitions drive the parent `totals` via `FieldValue.increment()`. Operator console: **AI Agents → Outbound Voice → Campaigns** (list + `[campaignId]` per-recipient status), onSnapshot-live like broadcasts.

**Outcome + hot-lead follow-up.** When a campaign call completes, the Vapi end-of-call handler sets the recipient's `outcome` (`interested` / `not_interested` / `callback` / `no_answer` / `voicemail` / …) from Vapi's structured-data extraction. An `interested` outcome bumps the campaign's `totals.interested` headline metric and creates a follow-up Task (same Task + escalation pipeline the inbound channels use). Contacts created/reconciled from outbound calls carry the existing `source: "voice"`.

**Setup contract — no new env vars.** Outbound reuses the inbound Voice stack: `VAPI_API_KEY` + `VAPI_WEBHOOK_SECRET` (calls), `QSTASH_*` (campaign fan-out), `NEXT_PUBLIC_APP_URL` (the LLM webhook URL Vapi calls per turn), the sub-account's dedicated Twilio number (BYOC). The agency owner flips `outboundVoiceEnabledByAgency` on; the sub-account operator flips `voice.outboundEnabled` on; the scrub provider is a no-op unless the buyer wires one. Cost is the same per-minute Vapi + per-token OpenRouter footprint as inbound — but spent proactively, which is exactly why it's independently agency-gated.

## Quotes v1

GHL-style "Estimates" — operator builds a line-itemed quote inside a contact (or via the standalone Quotes tab), sends via branded email, recipient views + accepts/declines on a public landing page. **No inline payment collection in v1** — operator marks paid manually after receiving payment off-system. Mirrors GHL's Estimates feature (not their Invoices or Documents-with-e-signature; those are scoped for v2/v3).

### Data model

Quotes live in a flat top-level collection `quotes/{id}` rather than under a contact subcollection — the operator's standalone /quotes list page is the primary access path, and Firestore queries against subcollections-of-subcollections get awkward. Each doc carries the usual tenancy keys (`agencyId / subAccountId / createdByUid`) plus `contactId` for the per-contact subscription.

Money fields: `lineItems[]` (description, quantity, unitPrice — array stored inline because line counts are bounded and Firestore array updates are atomic enough at this scale), `globalDiscount` (`{type: "percent" | "flat", value} | null`), `globalTaxPercent`, `currency` (ISO 4217). Live totals come from [src/lib/quotes/calc.ts](src/lib/quotes/calc.ts)::`computeQuoteTotals()` — a pure function imported by the builder UI (live preview), the public view (recipient render), the email template (subject line), and the auto-deal helper (deal value = total). Single source of truth.

Lifecycle: `draft → sent → viewed → accepted | declined | expired → paid`. `expired` is **derived at read time** (`effectiveQuoteStatus()` returns "expired" when `validUntil < now` regardless of stored status) so we don't need a background sweep to flip it.

Quote numbers: `Q-YYYY-NNNN`, per-sub-account counter that resets each year. Issued atomically by [src/lib/quotes/number.ts](src/lib/quotes/number.ts)::`issueQuoteNumber()` via a Firestore transaction on `subAccounts/{id}/counters/quoteNumbers`. Two operators issuing simultaneously can't collide.

### Public token

The recipient-facing /q/[token] link uses a custom token shape `${quoteId}.${nonce}.${HMAC-SHA256}` (not the pure `id.HMAC` pattern unsubscribe links use). The 16-byte random nonce is the rotation primitive: every send (or re-send) mints a fresh token, and only the **SHA-256 hash** of the active token is persisted on the quote doc (`publicTokenHash`). Re-sending invalidates the previous link without needing to store a token blacklist. A Firestore admin dump can't be used to forge accept-requests — only the hash leaks, not the raw token.

Verification path: [src/lib/quotes/token.ts](src/lib/quotes/token.ts)::`verifyQuoteToken()` checks HMAC, then [src/app/q/[token]/page.tsx](src/app/q/[token]/page.tsx) and [src/app/api/quotes/[token]/respond/route.ts](src/app/api/quotes/[token]/respond/route.ts) each re-hash the presented token and compare against `quote.publicTokenHash`. Mismatch → 404 (don't reveal the quote exists). Uses `AUTOMATIONS_TOKEN_SECRET` — same env var as unsubscribe links; rotating it invalidates every outstanding quote link in addition to every unsubscribe link.

### Send flow

[src/app/api/sub-accounts/[id]/quotes/[quoteId]/send/route.ts](src/app/api/sub-accounts/[id]/quotes/[quoteId]/send/route.ts) is the only authenticated entry point that mints a token + sends an email. Sequence: verify sub-account member → load quote + contact + sub-account → check Resend is configured (`emailIsConfigured()`; 503 if not) → issue fresh token → render email via [src/lib/quotes/email.ts](src/lib/quotes/email.ts)::`renderQuoteEmail()` → `sendEmail()` with `Reply-To = caller.email` → write `{status: "sent", sentAt, viewedAt: null, publicTokenHash, updatedAt}` → fire lifecycle side-effects (activity row + automation trigger).

Email sender uses the deployment-wide `EMAIL_FROM` (per v1 locked spec — no per-sub-account custom sender yet). The body opens with `${businessName} has prepared a quote for your review.` so the recipient knows who sent it even with the shared sender address.

### Respond flow

[src/app/api/quotes/[token]/respond/route.ts](src/app/api/quotes/[token]/respond/route.ts) is the recipient-facing endpoint — no auth, token IS the credential. Sequence: verify token → parse `{action: "accept" | "decline", reason?, note?}` → Firestore transaction (re-read quote inside, verify hash + status + expiry, flip status + stamp the relevant timestamp). Transaction guard prevents two concurrent accepts from producing inconsistent state if the recipient triple-clicks on a slow connection.

After the transaction commits, [src/lib/quotes/lifecycle.ts](src/lib/quotes/lifecycle.ts) helpers fire side-effects: activity timeline row + automation trigger + (on accept, if `autoCreateDealOnAccept`) a new Deal at the "Won" pipeline stage with the quote total as value. All helpers swallow errors internally — a stale activity write can't 500 the recipient's accept click.

### Decline reason picker

Borrowed UX from GHL's Documents/Estimates flow: predefined reasons (`"Too expensive"`, `"Not the right fit"`, `"Bad timing"`, `"Going with a competitor"`, `"Other"`) + optional free-text note. `"Other"` requires a note. The reason + note land in `quote.declineReason` + `quote.declineNote` and surface in the operator's detail-page lifecycle timeline.

### Lifecycle side-effects

[src/lib/quotes/lifecycle.ts](src/lib/quotes/lifecycle.ts) owns three helpers wired into every state-changing route:
- `recordQuoteActivity(quote, event, opts?)` — writes a row to `contacts/{contactId}/activities` with type `quote_sent / viewed / accepted / declined / marked_paid`. Renders content using `computeQuoteTotals()` so the timeline reads "Quote Q-2026-0001 (USD $4,200.00) accepted by recipient." Visualised in [src/components/contacts/activity-timeline.tsx](src/components/contacts/activity-timeline.tsx) with brand-consistent icons (`FileSignature`, `Eye`, `CheckCircle2`, `XCircle`, `DollarSign`).
- `fireQuoteTrigger(quote, trigger)` — dispatches to the existing automations engine via `fireTriggers()`. `AutomationTriggerType` now includes the four quote events. **Caveat:** the only `recipeType` shipped is `instant_response`, which only handles `form_submit` in `computeFirstStepDelay()`. Creating a quote-triggered automation today creates the execution doc but produces no sends until v2 extends the recipe types. Dispatch plumbing is in place; recipe support is the missing piece.
- `autoCreateDealForAcceptedQuote(quote)` — when the operator's per-quote `autoCreateDealOnAccept` checkbox is true (default), creates a Deal at the "Won" stage with the quote total. Stamps the operator's `createdByUid` so the deal appears in the pipeline as if they created it manually. Also writes a `pipeline_moved` activity entry so the timeline reads naturally.

### Operator UX

Two entry points (mirrors Deals + Tasks pattern):
1. **Sidebar → Quotes** → [src/app/(dashboard)/sa/[subAccountId]/quotes/page.tsx](src/app/(dashboard)/sa/[subAccountId]/quotes/page.tsx) — all quotes in the sub-account with filter chips (Draft / Sent / Viewed / Accepted / Declined / Expired / Paid) + status counts + search across quote number + contact name + billed-to-organization.
2. **Contact profile → Quotes section** → [src/components/contacts/contact-quotes.tsx](src/components/contacts/contact-quotes.tsx) renders below the Deals card, listing that contact's quotes with a "+ Quote" shortcut that opens the new-quote page pre-selecting the contact.

The detail page ([src/app/(dashboard)/sa/[subAccountId]/quotes/[id]/page.tsx](src/app/(dashboard)/sa/[subAccountId]/quotes/[id]/page.tsx)) toggles between **view mode** (read-only summary + Send / Mark-paid / Delete / Edit actions) and **edit mode** (mounts the builder for inline updates). Sent quotes are editable per the locked v1 spec — operator can fix typos and re-send without creating a new revision (revision tracking is a v2 add).

### What's intentionally NOT in v1

- **Inline Stripe payment collection** — operator marks paid manually. v2 adds a "Pay now" button on the public page that opens a Stripe Checkout session and auto-flips status on the webhook.
- **E-signature** — accept is one-click. GHL splits this into a separate "Documents & Contracts" product with a legally-binding signature certificate (IP, geo, timestamps per signer); v3 territory if buyers ask for it.
- **Quote templates** (save & reuse) — every quote is built fresh in v1. Easy v2 add — extend the new-quote flow to optionally seed from a saved template.
- **Multiple recipients per quote** — single `contactId`. v2 if it comes up.
- **Per-line tax rates** — single global tax % in v1. Per-line is GHL parity but a much bigger UI lift.
- **PDF email attachment** — email links to the public page; PDF rendered there on demand if needed. v2.
- **SMS-send option** — email-only for v1. The Twilio wrapper exists; v2 just adds a "Send via SMS" alternative.
- **Quote-triggered automations actually firing sends** — see the `fireQuoteTrigger` caveat above. Type plumbing is in place; recipe support is the v2 piece.

### Setup contract

No new env vars. Reuses `RESEND_API_KEY` + `EMAIL_FROM` (email send), `AUTOMATIONS_TOKEN_SECRET` (HMAC token signing), Firebase (storage), `NEXT_PUBLIC_APP_URL` (public URL construction). The buyer who clones AgentStack and follows the existing Phase 3 onboarding gets Quotes working out of the box — fits inside the existing Resend setup step. Graceful degradation: if Resend isn't configured, the builder still works locally (create / edit / save drafts), the Send button just returns 503 with a friendly "Configure Resend to send quotes" message.

## Products + Invoices (v1, extends Quotes)

A reusable product catalog plus an Invoice document type that shares the Quotes collection. Built on top of v1 Quotes; same Firestore doc family, same builder, same public view — extended in three ways:

1. **`kind: "quote" | "invoice"` on the quotes doc.** A document starts life as either, or an accepted quote is converted to an invoice in place via `POST /api/sub-accounts/[id]/quotes/[quoteId]/convert-to-invoice` (kind flips, `INV-YYYY-NNNN` number issued, public token rotated). State machines diverge: quotes go `draft → sent → viewed → accepted → paid`; invoices go `draft → sent → viewed → paid` (no accepted step — operator confirms payment landed in Stripe and clicks Mark as paid).

2. **`products/{id}` collection.** Per-sub-account catalog: `name`, `description`, `unitPriceCents`, `currency`, `active`. The builder's "Add from catalog" picker snapshots `{name, description, unitPriceCents}` into the line item — editing/archiving a product later never mutates historical docs (the snapshot is authoritative; `lineItem.productId` is a back-reference). Routes: `GET|POST /api/sub-accounts/[id]/products`, `PATCH|DELETE /api/sub-accounts/[id]/products/[productId]`.

3. **Per-sub-account PayPal.me payment links (v1) / Stripe Connect (v2 roadmap).** Each sub-account pastes a PayPal.me username under `/sa/[id]/dashboard/settings` → **Payments — PayPal**; no API keys, no encryption layer, no platform credentials. On invoice send, `/api/sub-accounts/[id]/quotes/[quoteId]/send` generates `https://paypal.me/{username}/{amount}{currency}` from the invoice total and caches it on the doc as `paymentLinkUrl`. The recipient sees a **Pay** button on the public invoice page that opens the PayPal-hosted page with the amount pre-filled. paypal.me URLs are stateless — every send regenerates the URL (no API call, no "old link" to deactivate). Operator marks invoices paid manually after the payment lands in their PayPal account. Stripe Connect is the planned v2 upgrade (proper OAuth onboarding, webhook-driven auto-mark-paid) — the Settings page already surfaces a greyed-out **Payments — Stripe · Coming soon** card so operators know it's on the roadmap.

### Key files

- Types: [src/types/products.ts](src/types/products.ts), [src/types/quotes.ts](src/types/quotes.ts) (extended), `PayPalConfig` in [src/types/tenancy.ts](src/types/tenancy.ts)
- PayPal helper: [src/lib/paypal/payment-link.ts](src/lib/paypal/payment-link.ts) — `buildPaypalInvoiceUrl({ paypal, invoice })`, pure URL builder, no API call
- Settings UI: [src/components/settings/sub-account-paypal-section.tsx](src/components/settings/sub-account-paypal-section.tsx) (active), [src/components/settings/sub-account-stripe-section.tsx](src/components/settings/sub-account-stripe-section.tsx) (coming-soon placeholder)
- API: [src/app/api/sub-accounts/[id]/paypal-integration/route.ts](src/app/api/sub-accounts/[id]/paypal-integration/route.ts)
- Products UI: [src/app/(dashboard)/sa/[subAccountId]/products/page.tsx](src/app/(dashboard)/sa/[subAccountId]/products/page.tsx)
- Convert route: [src/app/api/sub-accounts/[id]/quotes/[quoteId]/convert-to-invoice/route.ts](src/app/api/sub-accounts/[id]/quotes/[quoteId]/convert-to-invoice/route.ts)

### What's intentionally NOT in v1

- **Stripe Connect.** Roadmap (v2). Will replace the placeholder card with a real "Connect with Stripe" OAuth button. Bigger one-time setup (register as a Stripe Connect platform) but gives card payments + auto-mark-paid via webhooks.
- **Webhook auto-mark-paid.** PayPal.me has no payment-status callback — the operator marks invoices paid manually after the payment lands. Stripe Connect (v2) will fix this.
- **Recurring/subscription products** — one-off only.
- **Partial payments / deposits.** Defer until asked.
- **PDF download in v1?** Already shipped — operator's PDF button on the detail page + recipient's "Download PDF" link on the public invoice view ([src/lib/quotes/pdf-document.tsx](src/lib/quotes/pdf-document.tsx)).
- **PayPal Invoicing API or Partner Referrals.** Full PayPal integration would give webhooks + branded invoices but requires per-sub-account API credentials. paypal.me is enough for MVP.

### Setup contract

**No new env vars.** PayPal.me is a public username, not a secret — no encryption layer, no `SUB_ACCOUNT_KMS_KEY`, no platform credentials. Sub-account owners paste their PayPal.me username under Settings → Payments and they're done. Reuses `RESEND_API_KEY` + `EMAIL_FROM` (invoice email send), `AUTOMATIONS_TOKEN_SECRET` (public-link HMAC), Firebase (storage), `NEXT_PUBLIC_APP_URL` (public URL construction).

## Social Planner v1

Schedule + auto-publish social posts to a sub-account's connected **Facebook Page** and **Instagram Business** account — a built-in, GHL-style "Social Planner". v1 scope is deliberately tight: **Meta-only** (FB + IG), **single pasted image URL** (no upload), **caption + schedule**, with a content calendar. Everything else (LinkedIn/TikTok/GBP, media upload, analytics, approvals, recurring/queues/RSS) is deferred.

### Connection — shared with the inbox (one `metaConfig`, no duplication)

Posting does **not** add a second Meta connection. It rides the **same** `subAccountDoc.metaConfig` the inbox uses (see "Facebook Messenger + Instagram DM inbox"). The single connect/disconnect surface is the **"Facebook & Instagram"** card in Settings; `metaConfig.capabilities = { inbox, publish }` records what the stored token can actually do. The connect flow ([.../meta/connect](src/app/api/sub-accounts/[id]/meta/connect/route.ts)) requests publish scopes (`pages_manage_posts` + `instagram_content_publish`) **only when the Social gate is on**, and the callback stamps `capabilities.publish` from what Meta actually granted. `metaCanPublish(metaConfig)` (in [src/lib/comms/meta-capabilities.ts](src/lib/comms/meta-capabilities.ts)) is the single readiness check used by the composer, the create route, and the publish callback — so a connection made for the inbox only never looks post-ready, and reconnecting can't silently downgrade a posting token.

### Data model

`socialPosts/{id}` (flat top-level, like `quotes`) — see the Firestore Collections table. Caption + optional `imageUrl` + `targets` (`facebook`/`instagram`) + `status` (draft → scheduled → publishing → published/failed) + `scheduledAt`/`publishedAt` + per-target `results[]` + `qstashMessageId`. Rules are read-only for members; all writes go through Admin-SDK routes. Client reads via `subscribeToSocialPosts` ([src/lib/firestore/social-posts.ts](src/lib/firestore/social-posts.ts)) — single-field `subAccountId` query, no composite index needed.

### Scheduling + publish pipeline (mirrors broadcasts/automations)

1. **Create / schedule** — `POST /api/sub-accounts/[id]/social/posts` (admin; gate + `metaCanPublish` + IG-needs-image validation). Drafts just persist; scheduled posts call `publishSocialPost()` ([src/lib/automations/qstash.ts](src/lib/automations/qstash.ts)) to enqueue a QStash callback at `scheduledAt` (dedup id `social_<postId>`) and store the message id. `DELETE …/social/posts/[postId]` removes a post (a still-queued QStash job then no-ops).
2. **Publish callback** — `POST /api/social/publish/step` (public path; Upstash-signature-verified, in `PUBLIC_PATH_PATTERNS`). A Firestore transaction flips `scheduled → publishing` to claim the post (idempotent against QStash retries / a deleted post → 200 no-op), then calls `publishToFacebookPage()` (feed, or `/photos` when an image is set) and/or `publishToInstagram()` (container-create → publish; IG requires a public image URL). Records per-target `results` and sets `published`/`failed`. Always returns 200 (a failed FB/IG call is recorded, not retry-stormed).

### UI

Gated **`/social`** sidebar entry (LOCKED badge when off, like Website). The page ([src/app/(dashboard)/sa/[subAccountId]/social/page.tsx](src/app/(dashboard)/sa/[subAccountId]/social/page.tsx)) has two tabs: **Calendar** (month grid of scheduled/published posts + an all-posts list with status badges, failure reasons, delete) and **Connections** (read-only status of the shared Meta connection + capability + "Manage connection in Settings" deep link). **New post** opens the composer (caption + image URL + FB/IG checkboxes + datetime); it's disabled until `metaCanPublish` is true.

### Gates, scopes, setup contract

Agency gate `socialPlannerEnabledByAgency` (off by default). **No new env vars** — reuses the inbox's `META_APP_ID` / `META_APP_SECRET` (+ `META_WEBHOOK_VERIFY_TOKEN` for the shared webhook), `AUTOMATIONS_TOKEN_SECRET` (OAuth state), `QSTASH_*` (scheduled publish), `NEXT_PUBLIC_APP_URL`. Run `firebase deploy --only firestore:rules` so the `socialPosts` rules deploy. The hard external dependency is **Meta App Review** for `pages_manage_posts` + `instagram_content_publish` (on top of the messaging review) — until approved, only Meta app admins/testers can grant posting.

### Agency-owner setup walkthrough (both inbox + posting)

When a sub-account wants Messenger/IG inbox AND scheduled posting, it's **one connection**:

1. **(One-time, developer)** Meta app configured with `META_APP_ID`/`META_APP_SECRET`; register the ONE OAuth redirect URI (`…/api/oauth/meta/callback`) and webhook URL (`…/api/webhooks/meta`) shown on Agency → Settings → Facebook & Instagram app setup; submit Meta App Review for the messaging **and** posting permissions; `firebase deploy --only firestore:rules`.
2. **(Agency owner)** `/agency/sub-accounts` → **Manage** the sub-account → tick **both** "Facebook + Instagram inbox" **and** "Social Planner", then Save. Order matters: both gates must be on **before** connecting so the connect requests posting scopes.
3. **(Sub-account admin)** Settings → **Facebook & Instagram** card → **Connect** → approve **all** permissions in the Facebook dialog (declining posting comes back inbox-only) → confirm the Page (first managed Page in v1) which must have a linked **IG Business/Creator** account.
4. **Verify** the card's capability badges show **Inbox enabled** + **Posting enabled**. If posting shows "not granted", click **Reconnect** and approve posting (also the fix if they connected for the inbox before the Social gate was on).
5. **Use:** inbox in Conversations; scheduling in Social Planner → New post.

Disconnect (Settings) removes **both**; that's why the Social Planner Connections tab is read-only and points to Settings.

### What's intentionally NOT in v1

- **Other networks** (LinkedIn, TikTok, GBP, YouTube, Pinterest, Threads) — Meta-only.
- **Media upload** — pasted https image URL only (IG's Content Publishing API is URL-based anyway). Firebase Storage upload is the v2 add.
- **Video / multi-image / Reels / Stories**, **recurring / evergreen queues / RSS / bulk CSV**, **post approval workflow**, **AI caption generation**, **analytics** (engagement/reach), **editing or deleting the live post on-platform** (delete only removes it from the calendar), **multi-Page selection** (first Page only).

## Ad Spend & Billing (v1, manual entry)

A per-sub-account page — **Marketing → Ad Spend & Billing**, deliberately separate from Marketing → Campaigns — that puts what a client pays the agency next to what the agency spends running that client's ads, per platform, in one place. Reachable at `/sa/[id]/marketing/ad-spend`.

### Data model

- **Monthly retainer** — `SubAccountDoc.monthlyRetainerCents` (+ `monthlyRetainerCurrency`, `monthlyRetainerUpdatedAt`) in [src/types/tenancy.ts](src/types/tenancy.ts). What the client pays the agency each month. **Always manual** — AgentStack's own Stripe billing is the agency's subscription to AgentStack, not a "bill my client" flow (that's the unbuilt Stripe Connect v2 upgrade under Products + Invoices), so there is no live source for this figure and there cannot be one without building the agency's own client-billing system, which is out of scope here.
- **Ad platform accounts** — `adAccounts/{id}` (flat top-level collection, like `products`/`quotes`/`socialPosts` — matches this codebase's preference for flat tenancy-keyed collections over subcollections-of-subcollections). One row per ad account a client runs — [src/types/ad-accounts.ts](src/types/ad-accounts.ts): `platform` (`meta`\|`google`\|`other`), `label`, `monthlySpendCents`, `currency`, `source` (always `"manual"` in v1), `externalAccountId` (reserved, null in v1), `notes`. Rules are read-only for members (`allow write: if false`, mirrors `products`); all writes go through Admin-SDK routes.

### Routes

- `PATCH /api/sub-accounts/[id]/billing` — sets the retainer. Admin-only.
- `POST /api/sub-accounts/[id]/ad-accounts` + `PATCH|DELETE .../[adAccountId]` — CRUD for ad account rows. Admin-only (tighter than Products, which any member can create — this is billing data). [src/lib/ad-accounts/sanitize.ts](src/lib/ad-accounts/sanitize.ts) validates every field; an unknown `platform` value is silently dropped rather than accepted.

### UI

The page shows three summary cards (retainer, total ad spend, margin = retainer − spend) above a table of ad accounts, each row tagged with an amber "Manual" source badge. Non-admin members get a read-only view (no Set/Edit/Add/Remove actions) — mirrors the admin-only write model on the rules.

### What's intentionally NOT in v1 — and why it's a real follow-on, not a "someday"

**Live Meta Ads / Google Ads sync** is a genuine planned upgrade, not deferred for lack of interest — it's gated on external approvals neither this codebase nor an agent can shortcut:
- **Meta Ads** needs the `ads_read` permission, which requires its **own** Meta App Review — separate from the `pages_messaging`/`pages_manage_posts` scopes the Meta inbox/Social Planner connection already has reviewed (see "Facebook Messenger + Instagram DM inbox"). A live-sync build would extend that same OAuth connection's scope list, not add a second Meta connection.
- **Google Ads** needs a **Google Ads API developer token** — a manual Google review (separate account, separate application) that can take days, the same class of external gate as the Google Business Profile import's manual API access review (see that section above).

`source: "manual"` and the reserved `externalAccountId` field exist now specifically so a future live-sync pass is additive (flip `source` to `"live"`, populate `externalAccountId`, add a sync cron) rather than a schema migration.

### Setup contract

**No new env vars for v1** (manual entry only). Run `firebase deploy --only firestore:rules` after pulling this — the `adAccounts` collection rules block needs deploying or the page's `onSnapshot` read is denied.

## Direct Mail (Lob, pilot)

Marketing → Direct Mail (`/sa/[id]/marketing/direct-mail`). An agent builds a postcard or letter campaign from contacts already in the workspace; **Lob** prints, addresses, and mails it; each piece's QR code and the landing-page form bring responses back into the workspace. Lob is fulfillment only — templates, lists, landing pages, and follow-up are ours. See PRODUCT.md "ADD-ON DECISION — DIRECT MAIL".

**Account model — bring-your-own Lob account.** Each workspace connects its OWN Lob account (Settings → Direct Mail, [sub-account-direct-mail-section.tsx](src/components/settings/sub-account-direct-mail-section.tsx) → `POST/GET/DELETE /api/sub-accounts/[id]/direct-mail/connection`). Test + Live secret keys are verified against Lob, stored only in `subAccounts/{id}/secrets/lob` (`writeLobSecrets`/`loadLobSecrets`), and shown as last-4. Lob bills the workspace directly — there is NO Stripe pass-through and NO markup. A single platform Lob account is parked: Lob's Service-Specific Terms §4.3(I)–(J) need Lob's written authorization for it.

**Webhook.** Lob has no API to create webhooks, so the operator creates one per environment in their own Lob dashboard pointing at `/api/webhooks/lob/[subAccountId]` and pastes its signing secret. The route verifies `Lob-Signature` (HMAC-SHA256 of `${timestamp}.${rawBody}`, 5-min tolerance). Lob Debugger events (signed with the literal `"secret"`) are accepted only for Test-environment pieces and stored as MOCK.

**Rate card, not a pricing API.** Lob publishes no pricing API. Each agency keeps its own card at `agencies/{id}/settings/directMailRateCard` (Lob's published per-piece prices, tier caps, and address-verification allowance/overage), edited by that agency's owner at **Agency → Settings → Direct Mail rate card** ([direct-mail-rate-card-section.tsx](src/components/agency/direct-mail-rate-card-section.tsx)) via `GET/PUT /api/agency/direct-mail/rate-card` — no deploy. Reviews use the workspace's agency card, then the deployment default `system/directMailRateCard` (writable only by the deployment operator via `?scope=default`). [lib/direct-mail/rate-card.ts](src/lib/direct-mail/rate-card.ts) validates it; **no per-piece figure is hard-coded in app code, copy, or tests** (a test scans the Direct Mail sources for dollar figures). As of Oct 1 2026 Lob adds no sales tax to mail pieces (`salesTaxOnPieces: false`).

**Flow.** Draft (`POST .../campaigns`, `PATCH .../campaigns/[cid]`, save-and-resume) → review (`POST .../review`: recipients vs. skipped with reasons, itemized estimate, cap check, Fair Housing screen via `checkFairHousing`, blockers) → submit (`POST .../submit` with `environment` + `confirmedTotal`; the server re-runs the review and 409s if the total changed) → per-piece QStash fan-out to `/api/direct-mail/step` → `sendOnePiece()` (live: Lob US verification first, then create postcard/letter with an Idempotency-Key). **Queue failures explain themselves:** if a piece can't be handed to QStash, it's marked failed with the real (sanitized) reason via `publishCallbackDetailed()` and flagged `queueFailed`; `POST .../campaigns/[cid]/retry` re-queues only those pieces (never anything Lob accepted), and the campaign page shows a Retry banner. **Proof gate (Live only):** a Live submit 409s (`code: proof_not_approved`) unless the campaign has Lob's rendered proof of the CURRENT design and an admin approved it. `POST .../campaigns/[cid]/proof` renders it in Lob's Test environment with the workspace's own Test key (refuses a Live key; nothing prints or bills), `GET` refreshes Lob's re-signed links, `POST .../proof/approve` records `proofApproval` (uid, email, time, Lob proof id). Approval is bound to a design fingerprint ([lib/direct-mail/proof.ts](src/lib/direct-mail/proof.ts): template, merge copy, return address, QR destination; not the recipient), so any edit re-locks Live. Test sends are exempt; a submitted campaign without a proof shows a labelled "Test mode — no proof is rendered" placeholder, never a blank card. **Pilot rule:** while `DIRECT_MAIL_LIVE` is unset, a Live submit also needs the agency owner's approval of that exact total (`POST .../approve`).

**Guided setup (Zack + checklist).** [lib/direct-mail/setup-guide.ts](src/lib/direct-mail/setup-guide.ts) is the single source of truth for the Lob onboarding steps (account → payment → test key → webhook → $0 test campaign → live key), derived from real state by [setup-state.ts](src/lib/direct-mail/setup-state.ts). Account and payment can't be checked in Lob, so they're only ever "confirmed by you" (`directMailConfig.setupAttestations`, who + when). Failed key/secret saves record `lastConnectionError` with a named cause (spaces, publishable key, wrong environment, rejected, Live key without a Lob payment method); the Lob webhook records `lastWebhookProblem` (signature mismatch) and `lastDebuggerEventAt`. Settings → Direct Mail shows the checklist (`GET/POST .../direct-mail/setup`, `/setup/confirm`, `/setup/verify` for a live Lob re-check) and Zack's offer; "Contact support" appears only after a failed step's fix was tried, pre-filling Crisp with the setup state (never keys). Zack reads the same state for any Direct Mail question (one step at a time, live state wins) and refuses API keys in chat before any model call; the panel redacts keys client-side too.

**Ledger + variance.** Lob's postcard/letter response carries **no price**, so the ledger records the rate-card price snapshotted on the estimate (`estimate.pieceRate`) per submitted piece, plus each address verification past the month's included allowance. `variance = ledgerTotal − confirmedTotal` is shown on the campaign, never silently absorbed; the workspace's own Lob invoice is the final word.

**Caps.** `subAccounts/{id}/counters/directMailUsage` counts live mailings per UTC month/year and verifications per month. Lob caps are soft (overage can be billed at a higher tier), so review warns at 80% of the monthly cap and blocks at the cap. Upgrading happens in the workspace's own Lob account; we never change it.

**Status integrity.** [lib/direct-mail/status.ts](src/lib/direct-mail/status.ts) maps Lob events to submitted → rendered → in transit → delivered, or returned / failed. `*.mailed` (Enterprise-only) is never mapped. Status only moves forward. Test-environment tracking can be demonstrated with the agency-owner-only `POST .../pieces/[contactId]/mock-event`, which runs the same handler and labels events MOCK; it refuses Live pieces.

**Attribution.** Each piece's QR (Lob `qr_code` param, per-piece `redirect_url`) points at `/dm/[signed token]`, which counts the scan on that piece and 302s to the workspace's landing page with `utm_source=direct_mail&utm_campaign=<DM-YYYY-NNNN>&dm=<token>`. Contacts whose `attribution.utm_campaign` equals the campaign code are listed as its responses.

**Identity + suppression.** The return address is the workspace's own (`directMailConfig.sender`); the templates contain no platform identity (tested). `subAccounts/{id}/mailSuppression/{addressHash}` is the do-not-mail list, keyed by normalized address so it survives re-imports; checked at review and again at send.

**Env.** `DIRECT_MAIL_PILOT_SUB_ACCOUNT_IDS` (comma-separated pilot sub-account ids), `DIRECT_MAIL_LIVE=1` (only after the pilot verifies). Reuses `AUTOMATIONS_TOKEN_SECRET` (QR tokens), `QSTASH_*`, `NEXT_PUBLIC_APP_URL`. Run `firebase deploy --only firestore:rules` (adds the server-only `mailCampaigns` block).

## Booking pages v1

Native Calendly-style slot picker per sub-account. The operator configures a Booking Page (durations, working hours, optional price, optional reminder offsets) and shares the public URL `/b/[subAccountId]/[slug]`. A visitor picks a slot, the server transactionally re-verifies availability, reconciles a Contact, mints an Event, and sends an ICS-attached confirmation email. Reschedule + cancel + reminders + payment-expiry are all queued through QStash so they keep firing across Vercel cold starts.

### Data model

- `subAccounts/{id}/bookingPages/{pageId}` — page config (slug, timezone, duration, padding, working hours, required fields, optional `priceCents`, optional `reminderOffsetMinutes[]`, `status: "draft" | "published"`).
- `events/{eventId}` — the existing Calendar events collection picks up two new optional fields: `bookingPageId` (denormalised back-reference) + `bookingMeta` (the recipient-typed payload + ICS uid).
- Token: bookings mint a public `bookingEventToken` HMAC-signed via `AUTOMATIONS_TOKEN_SECRET`, used in confirmation-email links so the recipient can reschedule or cancel without a login. The raw token never persists — only the SHA-256 hash on the event doc.

### Send flow

1. **Public page** (`/b/[subAccountId]/[slug]`) — server-renders the page config + the next ~14 days of available slots from `lib/booking/availability.ts::resolveAvailability()`.
2. **POST `/api/booking/[saId]/[slug]/availability`** — recipient-facing availability re-check (per-IP rate-limited). Used by the date picker when the visitor lands.
3. **POST `/api/booking/[saId]/[slug]/book`** — the actual booking transaction. Validates the inbound payload, re-verifies the slot is still free, reconciles a Contact via `lib/booking/contact-reconcile.ts` (email-first match, falls back to phone, otherwise creates a `source: "booking"` Contact), mints the Event, and triggers the lifecycle pipeline.
4. **Confirmation email** (`lib/booking/email.ts` + `lib/booking/ics.ts`) — sends through the sub-account's verified sending domain via `tenantFrom(sub)`. The ICS attachment uses an opaque uid per event so calendar updates (`METHOD:REQUEST` on book, `METHOD:CANCEL` on cancel) chain correctly in Gmail/Outlook.

### Reschedule + cancel

- `/api/events/[token]/reschedule` and `/api/events/[token]/cancel` — anonymous endpoints, token IS the credential. Each transactionally moves or kills the event, re-mints the ICS uid, and fires the matching lifecycle email + activity entry.
- `/api/events/reminder/step` — QStash callback for each configured reminder offset. Pulls the live event (so a reschedule cancels stale reminders), checks the booking page's `reminderOffsetMinutes[]`, and sends if still valid.

### Paid-booking flow

Pages with `priceCents > 0` mint a `holdUntil` window on the event at book time. The recipient sees a "Pay to confirm" CTA → PayPal.me link (reuses Products + Invoices' `lib/paypal/payment-link.ts`). An operator clicks **Mark paid** in the dashboard to flip the event to confirmed. `/api/events/payment/expire-step` is a QStash callback that auto-cancels the hold when `holdUntil` lapses without payment — same lifecycle email path as a manual cancel, just with a `paymentExpired` reason.

### Lifecycle side-effects

[src/lib/booking/lifecycle.ts](src/lib/booking/lifecycle.ts) is the single helper that every state-changing booking route calls. It:
1. Writes a typed activity row to `contacts/{contactId}/activities` (`event_booked`, `event_rescheduled`, `event_cancelled`, `event_paid`, `event_payment_expired`).
2. Dispatches into `fireTriggers()` with the matching `AutomationTriggerType` — so the booking events appear alongside form-submit, quote-accept, etc. in the automation engine. (Same caveat as Quotes: the v1 `instant_response` recipe doesn't handle these triggers yet; the dispatch plumbing is in place, recipe support is the missing piece.)
3. Returns the lifecycle outcome so the calling route can include it in the response body.

### Setup contract

**No new env vars.** Reuses `RESEND_API_KEY` + `EMAIL_FROM` (confirmations), `AUTOMATIONS_TOKEN_SECRET` (HMAC for the public reschedule/cancel tokens), `QSTASH_*` (reminder + payment-expiry schedules), `NEXT_PUBLIC_APP_URL` (public URL construction). Booking pages are public so `/b` + `/api/booking` are in middleware's `PUBLIC_PATHS`. Reuses the per-sub-account dedicated sending domain when configured — confirmation emails go out from the tenant brand.

## Public API v1

A versioned REST surface under `/api/v1/*` for the sub-account-scoped resources (contacts, deals, tasks, events, form submissions) plus signed outbound webhooks. Built so an agency's clients can plug AgentStack into Zapier, Make, n8n, or custom integrations without operator hand-holding.

### Authentication + keys

- Sub-account admin mints keys from the dashboard's **API Keys** section. Keys are scoped to one sub-account and one mode (`live` or `test`). Format: `lsk_{mode}_{prefix}_{secret}`. Only the SHA-256 hash of the secret is persisted (`subAccounts/{id}/apiKeys/{keyId}.secretHash`); the raw secret is shown ONCE at creation time and never again.
- Every `/api/v1/*` request includes `Authorization: Bearer lsk_…`. The auth helper `lib/api/auth.ts::requireApiKey()`:
  1. Parses the bearer header, looks up the key by prefix + verifies the SHA-256 hash matches the stored hash.
  2. Loads the sub-account doc, checks `apiAccessEnabledByAgency === true` (returns 403 `api_access_disabled` otherwise — see Agency feature gates).
  3. Returns a `{ subAccountId, agencyId, keyId, mode }` context. Every downstream Firestore query filters by `subAccountId` so a leaked key only ever sees its own sub-account.
- **Test mode** (`lsk_test_*`) lets the buyer's clients exercise the API without firing real automations / SMS / emails — the form-submission route, for example, gates `fireTriggers()` on `ctx.mode === "live"`.

### Infrastructure modules

All under `src/lib/api/`:
- `auth.ts` — `requireApiKey()` + key hashing.
- `keys.ts` — mint / list / revoke helpers.
- `responses.ts` — uniform `{ data, error }` envelope + pagination cursors.
- `versions.ts` — version-pinning header (`x-api-version`) so future v2 doesn't break v1 callers.
- `idempotency.ts` — replay protection. POSTs accept `Idempotency-Key`; the helper stores `(key, requestHash, responseSnapshot)` on `idempotency/{subAccountId}/{key}` for 24h and replays the saved response on duplicate keys.
- `rate-limit.ts` — per-key token bucket (in-memory LRU, defaults to 60 req/min). Returns `429` with `Retry-After`.
- `redact.ts` — installs a console wrapper that masks `lsk_*` secrets in logs so a stray `console.log(req.headers)` doesn't leak a tenant key.
- `logs.ts` — append-only request log per key for debug visibility in the dashboard.
- `serializers/{contacts, deals, tasks, events}.ts` — strict wire-format mappers so internal field renames don't accidentally break API consumers.

### Webhooks

Outbound webhooks let the sub-account react to platform events (contact created, deal moved, event booked, …) without polling.

- Sub-account admin creates a subscription from the dashboard's **Webhooks** section: target URL + event-type allowlist + signing secret (auto-generated).
- `lib/api/webhooks/dispatch.ts::emitWebhookEvent({subAccountId, type, payload})` is the fan-out helper called from every state-changing route (contact.created, form.submission.created, event.booked, etc.). It looks up matching subscriptions for the sub-account, signs each payload (`lib/api/webhooks/signing.ts` — HMAC-SHA256 with the subscription secret), and POSTs in the background with retries on 5xx.
- Receivers verify by recomputing HMAC over the raw body using the secret they were shown at creation. Standard `Webhook-Signature` + `Webhook-Timestamp` headers; reject requests older than 5 minutes to defeat replays.

### Operator surfaces

Three sub-account settings sections:
- **API Keys** ([components/settings/sub-account-api-keys-section.tsx](src/components/settings/sub-account-api-keys-section.tsx)) — mint, label, revoke; one-time secret reveal modal on create.
- **API Recipes** ([components/settings/sub-account-api-recipes-section.tsx](src/components/settings/sub-account-api-recipes-section.tsx)) — curated recipe library (Zapier, Make, n8n, plain cURL) wired to the live API base URL + per-key auth header so the buyer's client can copy-paste.
- **Webhooks** ([components/settings/sub-account-webhooks-section.tsx](src/components/settings/sub-account-webhooks-section.tsx)) — subscription CRUD + delivery log viewer (last 50 attempts, with status code + retry count).

All three render a "locked by your agency" state when `apiAccessEnabledByAgency !== true`, mirroring the email-domain section's pattern.

### Setup contract

**No new env vars.** Reuses `NEXT_PUBLIC_APP_URL` (for the docs base URL displayed in API Recipes), Firebase (key/subscription storage). The API key hash uses the same SHA-256 utility the rest of the codebase uses — no separate signing secret needed.

## Website builder (gitpage.site v1)

Each sub-account can hold **up to `MAX_WEBSITES_PER_SUBACCOUNT` (5)** website docs at `subAccounts/{id}/website/{siteId}` (see [src/lib/website/limits.ts](src/lib/website/limits.ts)). The legacy singleton at `.../website/main` remains valid as one of the slots — no migration. The page at [my-ghl-app/src/app/(dashboard)/sa/[subAccountId]/website/page.tsx](src/app/(dashboard)/sa/[subAccountId]/website/page.tsx) owns the collection `onSnapshot` + the "Add website" affordance + the account-wide activation gate, and renders one card per site via [src/components/website/website-builder.tsx](src/components/website/website-builder.tsx). Each `<WebsiteBuilder/>` holds its own form (a long sectioned form mirroring gitpage's typeform inputs — Basics / Pages / Services / Business / Design / FAQ), collapse state, and build/status logic; the parent passes the live doc down (one listener, not one per card). Cap is enforced server-side in `POST /api/sub-accounts/[id]/website` (the create-site route, returns 409 on the 6th). Site cards expose a **Remove** (trash) action that deletes the doc to free a slot — distinct from **Rebuild** (reset to draft).

- **Submit**: [src/lib/gitpage/client.ts](src/lib/gitpage/client.ts) `submitBuild()` POSTs to `https://www.gitpage.site/api/v1/generate-site` with `buildType: "local" | "vsl"` (selected by the user via the **Site type** picker on the page) and the agency's `GITPAGE_API_KEY`. Returns 202 + `formResponseId` (prefixed `build_…`). The build route persists `status: "queued"` and the job id, then schedules the first QStash poll. v1 contract is frozen — additions ship into v1, breaking changes land at `/api/v2/`.
- **Build types**: `local` is the multi-page LocalSite (home + optional services/contact/terms). `vsl` is a single-page Video Sales Letter funnel — hero + embedded video + bullets + one CTA. The VSL form drops the Pages/Services/Business sections and shows a Video section instead; `video_link` (any http(s) embed URL — YouTube/Vimeo/Wistia) is required, and `cta_link` is mandatory because the funnel collapses without a destination after the video. Mode is stored on `WebsiteConfig.build_type`; existing docs without it default to `"local"` on read.
- **Polling**: [src/app/api/sub-accounts/[id]/website/[siteId]/poll/route.ts](src/app/api/sub-accounts/[id]/website/[siteId]/poll/route.ts) is a QStash signature-verified callback that hits gitpage's status endpoint every 20s, mirrors the result into Firestore, and reschedules itself until terminal (Published/failed) or the 15-minute cap. The QStash payload carries `siteId` (verified against the path) so each site polls its own doc; dedup ids are namespaced by `siteId`. The route is in PUBLIC_PATH_PATTERNS in middleware (regex now `…/website/[^/]+/poll`) because security comes from the signature, not the session cookie.
- **Field name mapping**: internal types use snake_case (matches the rest of the codebase); the gitpage client transforms to camelCase + flat `pages` array at submit time.
- **Design fields**: dropdowns with gitpage's curated values (see [src/lib/website/gitpage-values.ts](src/lib/website/gitpage-values.ts)). gitpage silently falls back to defaults on unknown values, which would look broken — dropdowns prevent that.
- **Custom palette** requires a 3-hex triple in `customColors`; conditional input appears when `design_color_palette === "Custom"`.
- **Rebuild vs Remove**: `DELETE /api/sub-accounts/[id]/website/[siteId]?reset=1` resets the doc to `draft` (preserves config, clears jobId/liveUrl/status) — the Rebuild button. `DELETE /api/sub-accounts/[id]/website/[siteId]` (no flag) permanently removes the doc to free a slot — the Remove button. Either way the previously-published GitHub repo stays live until manually deleted on gitpage's side — v1 doesn't tear down.
- **Auth model**: one `GITPAGE_API_KEY` per agency; shared across all sub-accounts. Each build's `subAccountId` is sent so gitpage tags the build record. Filter all reads/writes by sub-account on our side — gitpage scopes by agency, not sub-account.
- **Rate limit**: gitpage caps at 30 builds/hour/agency. v1 doesn't add a client-side cap; gitpage returns 429 with `resetAt` when exceeded.
- **Heartbeat / subscription gate**: [src/lib/gitpage/heartbeat.ts](src/lib/gitpage/heartbeat.ts) `sendHeartbeat()` POSTs anonymous deployment metadata (instanceId from `system/heartbeat`, owner email, version, sub-account count, builds-last-day, platform) to `POST /api/v1/agentstack/heartbeat`. The response includes `gitpageStatus.agency: boolean` which gets cached at `system/gitpageStatus`. The website-builder UI reads that doc via `onSnapshot` and renders an "activate" banner when `agency === false`. Fired once per cold start via [instrumentation.ts](instrumentation.ts) and once daily via QStash → [/api/cron/gitpage-heartbeat](src/app/api/cron/gitpage-heartbeat/route.ts) (signature-verified). Disable with `GITPAGE_TELEMETRY=off`. To set up the daily schedule: in Upstash QStash dashboard create a schedule pointing at `${NEXT_PUBLIC_APP_URL}/api/cron/gitpage-heartbeat` with cron `0 3 * * *`.

### Website import (scrape an existing site into a draft)

Operators with an existing website can seed a new site from it instead of retyping everything. `POST /api/sub-accounts/[id]/website/import` takes `{ domain }`, scrapes the page with Firecrawl (`scrapeUrl`), converts the markdown to a `WebsiteConfig` via [src/lib/website/import-converter.ts](src/lib/website/import-converter.ts), and creates a `draft` website doc. UI is [website-import-dialog.tsx](src/components/website/website-import-dialog.tsx) on the Website page. Requires `FIRECRAWL_API_KEY` (503 without it) and counts against the same `MAX_WEBSITES_PER_SUBACCOUNT` cap (409 when full).

**The converter never invents a value.** Anything the scrape can't determine is left **empty**, not filled with a plausible placeholder. This is load-bearing: the operator's next click after an import is *Build site*, so a placeholder like `contact@example.com` reaches a published customer website. `validateWebsiteConfig()` already treats those empty fields as errors, so an incomplete import is blocked from building by the existing validation path and the builder form names the missing fields — matching the "say what is missing by name / never mark work complete that the user did not do" standard below.

In practice a scrape can rarely fill `business_street` / `business_city`, so most imports land needing those two before Build unlocks. That is the intended outcome, not a gap to paper over.

Other converter contracts worth preserving:
- Length caps match `validateWebsiteConfig()` (heading + hero 80, features + benefits 60), not gitpage's raw maximums. Emitting a 500-char hero that then fails our own validation helps nobody.
- Email extraction skips platform, `no-reply`, and image-filename matches rather than taking the first regex hit, which used to grab a webmaster or Squarespace address.
- `normalizeImportUrl()` rejects non-http schemes, `localhost`, IP literals, `.internal` / `.local`, and bare dotless hostnames. Firecrawl does the fetching, so this is defence in depth rather than the only SSRF control.
- The route maps Firecrawl failures to honest statuses: **429 → 429** with `Retry-After` (Firecrawl's cap is 30 scrapes/hour/agency; a rate limit surfaced as a generic failure told operators their site had failed when they only needed to wait), 4xx → 422 "couldn't read that website", 503 → 503. A bad address is a 400, not a 502.

## Commands
- `pnpm dev` — dev server (Turbopack)
- `pnpm build` — production build
- `pnpm start` — production server
- `pnpm lint` — ESLint
- `pnpm format` — Prettier
- `firebase deploy --only firestore:rules,firestore:indexes` — redeploy rules after any collection change

## Environment Variables

Every single credential is user-provided. Nothing ships embedded. Store in `.env.local` (local) or Vercel env vars (production). See `.env.example` for the template.

### Required for the app to boot
| Var | Source |
|---|---|
| `NEXT_PUBLIC_FIREBASE_API_KEY` | Firebase Console → Project Settings → Web app config |
| `NEXT_PUBLIC_FIREBASE_AUTH_DOMAIN` | same |
| `NEXT_PUBLIC_FIREBASE_PROJECT_ID` | same |
| `NEXT_PUBLIC_FIREBASE_STORAGE_BUCKET` | same |
| `NEXT_PUBLIC_FIREBASE_MESSAGING_SENDER_ID` | same |
| `NEXT_PUBLIC_FIREBASE_APP_ID` | same |
| `FIREBASE_ADMIN_PROJECT_ID` | Firebase Console → Project Settings → Service accounts → Generate key (JSON) |
| `FIREBASE_ADMIN_CLIENT_EMAIL` | from service account JSON |
| `FIREBASE_ADMIN_PRIVATE_KEY` | from service account JSON (keep as single-line with `\n` escapes, wrapped in double quotes) |
| `COOKIE_SECRET_CURRENT` | `openssl rand -base64 32` |
| `COOKIE_SECRET_PREVIOUS` | same (different value) |
| `NEXT_PUBLIC_APP_URL` | `http://localhost:3000` locally, your production URL in prod |
| `BOOTSTRAP_ADMIN_EMAIL` | The email that's allowed to claim the workspace admin slot on the first signup. Set this BEFORE deploying. Once an admin exists, the var is ignored. |

### Required for billing
| Var | Source |
|---|---|
| `NEXT_PUBLIC_STRIPE_PUBLISHABLE_KEY` | Stripe Dashboard → Developers → API keys (test mode for dev) |
| `STRIPE_SECRET_KEY` | same |
| `STRIPE_WEBHOOK_SECRET` | `stripe listen --forward-to localhost:3000/api/webhooks/stripe` prints this |
| `STRIPE_PRO_PRICE_ID` | Stripe Dashboard → Product catalog → create your recurring "Pro" price, copy the `price_...` ID |

### Required for email (disables cleanly if missing)
| Var | Source |
|---|---|
| `RESEND_API_KEY` | [resend.com](https://resend.com) → API Keys |
| `EMAIL_FROM` | A sender on a Resend-verified domain, e.g. `"AgentStack <notifications@yourdomain.com>"` |

Without these two vars, `/api/comms/email/send` returns **503** and the Email button in the contact profile still renders but the send fails cleanly.

### Platform Twilio (AgentStack-owned; config read only)
| Var | Classification | Source |
|---|---|---|
| `TWILIO_ACCOUNT_SID` | Config (plain identifier) | Twilio Console → platform account |
| `TWILIO_API_KEY_SID` | Secret | Twilio Console → Standard API key (first half) |
| `TWILIO_API_KEY_SECRET` | Secret | Twilio Console → Standard API key (second half) |

There is no auth token variable and no platform sender number (`TWILIO_FROM_NUMBER` is retired). Platform credentials never send customer traffic. [src/lib/comms/platform-twilio.ts](src/lib/comms/platform-twilio.ts) reads them and reports "credentials set" only; subaccount creation, number purchase and sending are not live. Unset variables degrade quietly. Each workspace connects its own Twilio under Settings → SMS, using its own credentials.

### Required for automations (disables cleanly if missing)
| Var | Source |
|---|---|
| `QSTASH_URL` | [console.upstash.com](https://console.upstash.com) → QStash → Quickstart panel. **Region-specific** — copy the URL shown for your token's region (EU vs US). Wrong region = signature failures. |
| `QSTASH_TOKEN` | same panel |
| `QSTASH_CURRENT_SIGNING_KEY` | same panel — verifies inbound `Upstash-Signature` headers |
| `QSTASH_NEXT_SIGNING_KEY` | same panel — used during key rotation |
| `AUTOMATIONS_TOKEN_SECRET` | `openssl rand -base64 32`. HMAC-signs unsubscribe links so they can't be forged. Rotating this invalidates all outstanding unsubscribe links. |

Without these, `/api/automations/step` and the website-builder poll route return 503. Automation triggers still fire on form submit (the `automation_executions` row gets created) but step 0 never executes — the form submission itself still works.

### Required for website builder (disables cleanly if missing)
| Var | Source |
|---|---|
| `GITPAGE_API_KEY` | gitpage.site dashboard — agency-level key, format `gp_…`. Shared across all sub-accounts in this deployment. |
| `GITPAGE_API_URL` | Optional. Defaults to `https://www.gitpage.site`. Override only when mocking locally. |

Without `GITPAGE_API_KEY`, `/api/sub-accounts/[id]/website/[siteId]/build` returns 503 and the **Build site** button surfaces a friendly error. The rest of the Website page (adding sites, form editing) still loads.

### Required for AI Agents (disables cleanly if missing)
| Var | Source |
|---|---|
| `OPENROUTER_API_KEY` | [openrouter.ai](https://openrouter.ai) → Keys. One agency-level key covers every model (Anthropic, OpenAI, Google, etc). Required to power the bot replies on Web Chat + SMS channels. |
| `AI_REPLIES_DEFAULT_MODEL` | Optional. OpenRouter model id used when no per-channel override is set. Defaults to `anthropic/claude-haiku-4.5` (best cost/quality balance for SMS-length replies). Override per channel to use `anthropic/claude-opus-4-7` for premium tiers (~50x cost). |
| `AI_REPLIES_CREDIT_FALLBACK_MODEL` | Optional emergency fallback after an OpenRouter HTTP 402 response. Defaults to `off`; set only to a reviewed model whose quality and data-handling terms are acceptable. |

Without `OPENROUTER_API_KEY`, the AI Agents settings UI still renders but every channel stays silent: the SMS inbound webhook short-circuits past `maybeRespondWithAi`, the Web Chat `/api/web-chat/message` endpoint returns the fallback "I had trouble reaching the server" reply, and the `/api/sub-accounts/[id]/ai-agent/test` endpoint returns 503.

### Optional — Firecrawl (powers "url"/"crawl" Knowledge Base sources)
| Var | Source |
|---|---|
| `FIRECRAWL_API_KEY` | [firecrawl.dev](https://firecrawl.dev) → Dashboard → API Keys, format `fc_…`. One agency-level key shared across all sub-accounts. |

Without this, the AI Agents → Overview → Knowledge Base section still renders — "Manual Q&A" and "Paste text" sources still work — but "Webpage or PDF" and "Crawl a site" sources fail ingestion with a friendly 503. Without any KB source, the bot falls back to "let me check with the team and get back to you" for anything outside the persona + Business Profile.

### Optional — OpenAI embeddings (powers Knowledge Base retrieval — see "Knowledge Base v2 (RAG)")
| Var | Source |
|---|---|
| `OPENAI_API_KEY` | [platform.openai.com](https://platform.openai.com) → API keys. One agency-level key shared across all sub-accounts. A separate provider from `OPENROUTER_API_KEY` — OpenRouter proxies chat completions only, not embeddings. |

Without this, Knowledge Base sources can still be added but ingestion returns a friendly "OpenAI embeddings aren't configured" error and stays stuck at `pending` — nothing gets embedded, so retrieval has nothing to search. Cost is negligible: `text-embedding-3-small` runs ~$0.02 per 1M tokens.

**Also requires a Firestore vector index** (`chunks` collection group) — see `firestore.indexes.json` and the Firebase setup step below. Without it, ingestion still succeeds but retrieval queries fail soft (return no chunks) until the index finishes building.

### Optional — RentCast (Market Meter licensed data feed)
| Var | Source |
|---|---|
| `RENTCAST_API_KEY` | [rentcast.io](https://www.rentcast.io) API dashboard. RentCast's terms allow display/resale in paid apps with no attribution. |
| `RENTCAST_MONTHLY_CALL_BUDGET` | Optional; default 1000. Lookups allowed per month across the deployment. |

The owner picks the meter's market (ZIP, county, state or national) on the Today card; a monthly QStash job (`agentstack-market-meter-refresh`) recomputes every workspace. RentCast publishes active-listing statistics only (median DOM, listing counts) — no closed sales or sold prices — so the meter shows those inputs and states plainly that months of inventory and sale-to-list are unavailable; it never estimates them and shows no score from the feed. Manual readings still score and win when newer. ZIP → county membership comes from the public-domain Census 2020 ZCTA-county file (`lib/market-meter/zip-county.json`). Thin ZIPs roll up to county, then state, labelled. National (~33,800 ZIPs) exceeds the default budget and says so.

### Optional — Vapi (powers the AI Voice Agent channel — inbound + Outbound Voice)
| Var | Source |
|---|---|
| `VAPI_API_KEY` | [vapi.ai](https://vapi.ai) → Dashboard → API Keys. Private agency-level key. |
| `VAPI_WEBHOOK_SECRET` | `openssl rand -base64 32`. We send it to Vapi on each assistant create/update so Vapi attaches it as `Authorization: Bearer <secret>` on every callback to us. Rotating it requires re-saving every voice channel so the new value pushes to Vapi. |

Without these, the AI Agents → Voice settings page still renders but the Enable toggle returns 503 with a friendly "Vapi isn't configured on this deployment" error. The shared persona/KB on the Overview, SMS, and Web Chat channels are unaffected.

Voice attaches to the sub-account's **existing dedicated Twilio number** via Vapi BYOC (bring-your-own-carrier) — one number serves SMS + Voice with one bill. Configure Twilio under Settings → SMS first; the Voice settings page surfaces an amber banner until that's done. `NEXT_PUBLIC_APP_URL` must be set and publicly reachable (Vapi POSTs the LLM webhook on every voice turn) — locally that means cloudflared/ngrok per the Phase 3.5 tunnel guide.

Cost footprint: Vapi bills per-minute (model + STT + TTS bundled, roughly 7-15¢/min at Haiku + ElevenLabs); OpenRouter bills per-token on top via our existing `OPENROUTER_API_KEY`. Each turn token cost is logged into the channel's `totalTokensUsed` counter the same way SMS/Web Chat tracks usage.

### Optional — Google Workspace (per-sub-account Gmail sending)

Lets a sub-account send its outbound email from its **own Google Workspace / Gmail mailbox** instead of the shared Resend sender, via OAuth. When connected, `sendEmail()` routes that sub-account's mail through the Gmail API — booking confirmations, quotes, invites, broadcasts, community magic-links, everything.

| Var | Source |
|---|---|
| `GOOGLE_OAUTH_CLIENT_ID` | [console.cloud.google.com](https://console.cloud.google.com) → APIs & Services → Credentials → OAuth 2.0 Client ID (Web application). |
| `GOOGLE_OAUTH_CLIENT_SECRET` | Same credential. |

Register the redirect URI `${NEXT_PUBLIC_APP_URL}/api/email/google-oauth-callback` on that OAuth client, and enable the **Gmail API** on the project. Scopes requested: `gmail.send`, `userinfo.profile`, `userinfo.email`. The connect flow's CSRF `state` is HMAC-signed with the existing `AUTOMATIONS_TOKEN_SECRET` — no additional secret.

Without these two vars the email setup wizard still renders, but the Google option returns 503 and sub-accounts fall back to Resend (shared sender, or their own verified sending domain when the agency gate allows it).

**Token storage — read this before touching the config shape.** `subAccounts/{id}` is readable by every ACTIVE member of the sub-account, down to the `collaborator` role, and Firestore has no field-level read rules. OAuth tokens therefore do **not** live on that document. They live in the server-only secrets subcollection at `subAccounts/{id}/secrets/googleWorkspace` (`allow read, write: if false`), reached only through [src/lib/comms/sub-account-secrets.ts](src/lib/comms/sub-account-secrets.ts). Only the public half — `status`, `senderEmail`, `senderName`, `connectedAt`, `connectedByUid` — stays on the parent doc so the settings UI can render the connected state.

`GoogleWorkspaceConfig` still declares `accessToken` / `refreshToken` / `expiresAt` as optional and deprecated, solely so `loadGoogleWorkspaceSecrets()` can lazily migrate connections made before the move; that migration deletes them from the parent document on first read. Never write them. To send, call `resolveGoogleAccessToken(subAccountId)`, which refreshes when the stored token is inside its 5-minute expiry window and throws `GoogleWorkspaceReconnectRequired` when the connection is dead.

**`auth` must be an OAuth2 client, never a token string.** `google.gmail({ version: "v1", auth })` accepts a string and treats it as an **API key** — appended as `?key=<value>` with no Authorization header. Passing a raw access token there makes every send fail with 401 and writes the token into the request URL. It type-checks and it builds; the only thing that catches it is [google-workspace.test.ts](src/lib/comms/google-workspace.test.ts), which asserts the Bearer header. Do not "simplify" that wiring.

**The same module also holds `metaConfig.pageAccessToken` and `idxConfig.accessKey`.** Both were sitting on the member-readable parent document with the identical exposure. They now live at `subAccounts/{id}/secrets/{meta,idx}` behind `loadMetaSecrets()` / `loadIdxSecrets()`, each with the same lazy migration that deletes the inline copy on first read. (A third — `ghlImportConfig.token` / `refreshToken` behind `loadGhlImportSecrets()` — followed the same pattern before the GHL connection it secured was removed entirely; see "GHL Import (removed)".)

Two things to preserve when touching these:
- **Never spread a config object back onto the parent.** `lib/idx/sync.ts` writes sync status by merging the config back; it destructures `accessKey` out explicitly, because spreading is exactly how a migrated credential gets silently re-inlined.
- **`connected` is a public marker, not decoration.** The IDX settings UI used to derive "connected" from the presence of the credential itself. That test stops working the moment the credential moves, so the migration stamps `connected: true` in the same write that strips the inline copy, and the readers accept either.

**`twilioConfig.authToken` followed the same move.** It lives at `subAccounts/{id}/secrets/twilio`; the parent doc keeps only the public `twilioConfig.authTokenSet` marker (the configured checks in `lib/comms/twilio.ts` accept either). Every path that needs the value — sends via `getTwilioForSubAccount()`, both inbound webhooks' signature checks, WhatsApp setup, template submit/poll and Vapi BYOC — calls `hydrateTwilioConfig()`, which also lazily migrates a legacy inline copy. Never spread a hydrated config back onto the parent.

### Optional — Vercel API (automatic custom-domain registration)

Lets "Connect Domain" actually finish the job instead of stopping at DNS. Pointing DNS at Vercel's shared edge network is **not** the same as Vercel routing that specific hostname to this project — Vercel refuses traffic for any domain it hasn't been explicitly told to expect, serving its own "Domain not configured" page instead. Before this existed, `POST /api/sub-accounts/[id]/domain/verify` reported `"live"` the instant DNS matched, which confirmed exactly that broken state as correct — the failure mode the "no guessing" standard below exists to catch ("absence of evidence is never evidence of success").

| Var | Source |
|---|---|
| `VERCEL_TOKEN` | [vercel.com/account/tokens](https://vercel.com/account/tokens) → Create Token. |
| `VERCEL_PROJECT_ID` | Project Settings → General → Project ID. |
| `VERCEL_TEAM_ID` | Only if this project lives under a Vercel team rather than a personal account. Same Settings page. |

[src/lib/domains/vercel-api.ts](src/lib/domains/vercel-api.ts) wraps the three calls this needs: `addDomainToVercelProject()` (POST to the project's Domains API — called when an admin saves a domain via `PATCH /api/sub-accounts/[id]/domain`, and again as a self-heal inside `verify` if the domain was saved before this feature existed or the first attempt failed transiently), `getVercelDomainStatus()` (is it attached to *this* project, and has Vercel's own DNS check passed), and `removeDomainFromVercelProject()` (best-effort cleanup on disconnect).

Without these two required vars, `vercelApiConfigured()` is false and everything degrades cleanly rather than silently: `domain` PATCH still saves the value (not every buyer is on Vercel — the guide also documents Netlify), and `verify` falls back to DNS-only checking — but now says so. A DNS match without Vercel configured returns `state: "live"` with a `detail` that explicitly flags it as DNS-only and tells the agent to confirm the domain is added in their Vercel project themselves. A DNS match WITH Vercel configured, where Vercel hasn't attached or verified the domain, downgrades to `state: "unknown"` (never a false `"live"`) with a caveat and a next step. The response also carries `platformConfigured: boolean` so the UI can tell the two cases apart. No Firestore schema change — the honesty lives entirely in the response, since `customDomainState` already had an `"unknown"` value for exactly this "can't confirm" case.

### Optional — Google Business Profile import (Business Blueprint)

Lets an operator import their Business Profile (name, phone, email, hours, service areas, bio) into their Business Blueprint via Google OAuth instead of typing it all by hand. Reuses the **same** `GOOGLE_OAUTH_CLIENT_ID` / `GOOGLE_OAUTH_CLIENT_SECRET` as Gmail sending above — no separate credential. The callback is the shared, static `/api/oauth/google/callback` (see [src/lib/business-profile/google-redirect.ts](src/lib/business-profile/google-redirect.ts) — register exactly this path as an Authorized redirect URI, distinct from the Gmail flow's `/api/email/google-oauth-callback`). Requested scope: `business.manage` (plus `userinfo.email`/`userinfo.profile`). State is HMAC-signed the same way as the Gmail flow (`lib/comms/google-oauth-state.ts`) — the callback is unauthenticated by necessity (Google redirects the browser there), so the signed state is what stops one sub-account's import from being hijacked into another's.

**This needs one extra manual step beyond enabling the API in Cloud Console.** The Business Profile APIs (`mybusinessaccountmanagement.googleapis.com`, `mybusinessbusinessinformation.googleapis.com`) are gated behind Google's own manual access-request review — separate from "enable the API" and separate from OAuth consent screen verification. A project that hasn't been through that review returns a **403 "Forbidden" on every call**, even with a valid access token and correctly-granted `business.manage` scope. Submit the request at https://developers.google.com/my-business/content/prereqs and wait for Google's approval (can take a few days) before this will work. Until then, the import button will consistently fail — that's expected, not a misconfiguration, and the error message explains it (see `describeGoogleBusinessApiError()` in [src/lib/business-profile/google-business.ts](src/lib/business-profile/google-business.ts)).

Every operator-facing failure path (no profile found, API call failed, OAuth denied) degrades to "fill in your Blueprint manually" — this import is a convenience, never a blocker to finishing the Blueprint.

### Optional — trusted first-party host for the website-paste Blueprint import

| Var | Source |
|---|---|
| `BUSINESS_PROFILE_TRUSTED_AGENT_HOSTS` | Comma-separated hostname(s) of the operator's own agent/brokerage website, e.g. `youragentsite.com`. Not a credential — just your own domain. |

When the operator pastes their own public website URL into Business Blueprint's "paste your website" import (see the "Other setup paths" flow), the page-text fallback parser (used when structured `schema.org`/JSON-LD data isn't available) normally only trusts a short allowlist of known real-estate **directory** hosts (`homes.com`, `loopnet.com`, `realtor.com`) for labelled text heuristics — an arbitrary page's prose is too risky to mine for a phone/license number. Listing your own site's hostname here extends that same trusted, labelled-heuristic parsing to it, and also fixes footer/referral-widget phone numbers from being picked up ahead of your own profile's real number. Leave unset and the import still works — it just falls back to reading `schema.org`/JSON-LD structured data or the AI extractor, which is the right default for a site not explicitly reviewed and opted in here.

### Optional — Creative generation (Creatify video + Placid branded images)

Two independent, self-serve creative connectors for the `listing.campaign.video` / `listing.campaign.image` marketing skills — neither is required; each degrades to a clear 503 on its own routes when unset. **AdCreative.ai was evaluated and deliberately excluded** — its API is enterprise-sales-only with no self-serve signup, the wrong model for a buyer who just wants to paste a key.

| Var | Source |
|---|---|
| `CREATIFY_API_ID` | [creatify.ai](https://creatify.ai) → sign up for the self-serve API plan (API Starter, $99/mo as of writing) → account settings. |
| `CREATIFY_API_KEY` | Same page. |
| `PLACID_API_TOKEN` | [placid.app](https://placid.app) → sign up (entry plan ~$19/mo; unlimited free watermarked test renders) → a Project → **API Tokens**. |

Without `CREATIFY_API_ID`/`CREATIFY_API_KEY`, the "Generate" button under a campaign's **Generate creative → Video** panel returns a friendly 503. Without `PLACID_API_TOKEN`, the **Branded image** panel does the same.

**Placid also needs a per-sub-account template id** — the operator designs their own branded template once in Placid's own editor (a photo layer named `photo`, text layers named `price`, `beds_baths`, `address` — those exact names, since AgentStack fills a template by layer name) and saves the template's id via `PATCH /api/sub-accounts/[id]/creative-config`. Until that's set, the branded-image route 403s with a named "set a template id first" error rather than guessing which template to use.

**Verify before relying on either in production.** Both vendors' own API reference docs (`docs.creatify.ai`, `placid.app/docs`) were unreachable from the environment this integration was built in — egress-blocked, the same limitation already documented above for `narrpr.com`. The request/response shapes in `lib/creative/creatify-client.ts` and `lib/creative/placid-client.ts` come from each vendor's public FAQ/billing pages and documented examples, not a direct read of their endpoint reference. If a real call 404s or its response doesn't parse, that's the first thing to check — not a sign the integration is fundamentally broken.

### Optional — Meta (Facebook/Instagram inbox + Social Planner)
One Meta app powers BOTH the FB Messenger / IG DM inbox AND the Social Planner (they share one connection). All optional — leave unset and both features stay off.

| Var | Source |
|---|---|
| `META_APP_ID` | [developers.facebook.com](https://developers.facebook.com) → your app → Settings → Basic. |
| `META_APP_SECRET` | Same page. Keep secret. |
| `META_WEBHOOK_VERIFY_TOKEN` | Any string you choose; enter the same value in the Meta app's Webhooks config. Needed for inbound inbox messages (not for posting). |

**Gray-out behavior:** when `META_APP_ID` + `META_APP_SECRET` are absent, `metaAppConfigured()` is false, so the **"Facebook + Instagram inbox"** and **"Social Planner"** toggles in the agency Manage dialog are **disabled/grayed out** (with a "set META_APP_ID / META_APP_SECRET" hint), and the feature-gates PATCH route refuses to enable either gate (400). The client reads this via `GET /api/agency/deployment-config` (returns `{ metaConfigured }` — non-sensitive booleans only). An already-enabled gate can still be turned OFF so a legacy state isn't trapped. Derives from the two secrets — there is no separate `NEXT_PUBLIC` flag to keep in sync.

Beyond the env vars, posting also requires **Meta App Review** for `pages_manage_posts` + `instagram_content_publish` (on top of the messaging review). Until approved, only Meta app admins/testers can connect. See "Social Planner v1" + the Meta inbox section.

### Required for leads map (disables cleanly if missing)
| Var | Source |
|---|---|
| `NEXT_PUBLIC_MAPBOX_TOKEN` | [account.mapbox.com](https://account.mapbox.com) → Tokens → Create. Free tier covers 50k map loads/month; default public scopes are fine. Public token (starts with `pk.`). |

Without this, the dashboard **Leads map** card renders a "Mapbox not configured" message instead of the map. Form submissions still capture location data (it's stored on the contact regardless) — the data just isn't visualized until you add the token.

Location capture happens server-side in `/api/forms/[id]/submit`: ipapi.co (free tier, 1k/day, no key) gives city + lat/lng; phone country-code parsing (via `libphonenumber-js`) is the fallback for country-level pins. Both fail soft — contacts always save, location fields are just nullable. CSV-imported and manually-created contacts have null location and won't pin on the map (no backfill in v1).

### Required for marketing tracking (all optional, all build-time inlined)
| Var | Source |
|---|---|
| `NEXT_PUBLIC_META_PIXEL_ID` | Meta Events Manager → Data Sources → your Pixel. Numeric ID. When set, the Pixel loads on every page (including hosted forms) and hosted-form submissions auto-fire a `Lead` event client-side. Leave blank to skip. |
| `NEXT_PUBLIC_GTM_ID` | Google Tag Manager → Container ID, format `GTM-XXXXXXX`. When set, GTM loads site-wide (script in body + `<noscript>` iframe). Use this as the escape hatch for any tag Pixel doesn't cover — LinkedIn Insight, TikTok Pixel, Hotjar, custom server-side gtag. |

UTM/fbclid/gclid/referrer/landing-page are captured automatically on every public form submission regardless of whether the Pixel is configured — they're stored on `contact.attribution` for downstream use (Conversions API in Sprint B, campaign reporting later). The hosted form is at `/f/[id]`; the agency only needs to encode UTMs in the iframe `src` if embedding via iframe.

### Required for live chat / support (optional)
| Var | Source |
|---|---|
| `NEXT_PUBLIC_CRISP_WEBSITE_ID` | [app.crisp.chat](https://app.crisp.chat) → Settings → Website Settings → Setup Instructions → Website ID (UUID). |

Without this, the Crisp widget doesn't load and every "chat with us" button (pricing checkout-error fallback, privacy-policy contact line) silently no-ops. There's no `mailto:` fallback by design — this codebase doesn't assume you've got a monitored inbox set up at the support email. Either configure Crisp (free tier is fine), pick a different chat widget (Intercom, Tawk.to — swap the script in [src/app/layout.tsx](src/app/layout.tsx)), or replace the `openCrispChat()` calls in [src/lib/crisp.ts](src/lib/crisp.ts) with a route that points at your real support channel (email, contact form, etc).

### Optional — Post-payment GitHub auto-invite

Powers the **"Get instant repo access"** button on `/thank-you`. When a buyer enters their GitHub username, the server calls the GitHub API to add them to a team in your org — exactly the same path operators use today for manual additions, just automated. Without these vars set, `/api/github/invite` returns a friendly error and buyers fall back to the manual chat path.

| Var | Source |
|---|---|
| `GITHUB_TOKEN` | [github.com/settings/tokens?type=beta](https://github.com/settings/tokens?type=beta) → Generate new token (fine-grained). Resource owner: the **org**. Organization permissions: **Members: Read and write**. Repository access can be "All" or specific — team writes don't need repo perms. |
| `GITHUB_INVITE_ORG` | The org slug, e.g. `Claude-Code-Pro-Camp`. |
| `GITHUB_INVITE_TEAM` | The team slug buyers should be added to, e.g. `agentstack-agency-members`. |

**Security model** worth understanding before you deploy this:
- `/thank-you` is a public route with no auth. `session_id` alone is in the URL bar / referrer / browser history — could leak.
- The defence: `/api/checkout/founders/route.ts` generates a 256-bit `claimToken` at session-create time, stamps it into both `session.metadata.claimToken` and the `success_url` as `&t=...`.
- The Stripe webhook hashes the token (SHA-256) and stores **only the hash** on `purchases/{sessionId}.claimTokenHash`. The raw token never touches the database.
- `/api/github/invite` re-hashes the buyer's submitted token and constant-time-compares to the stored hash. Mismatch → 403.
- 3-attempt lock per session on top of the token gate, plus a transient 5-attempts-per-10-min rate limit.
- Race-condition safe: if the buyer clicks before the webhook lands, the endpoint returns 425 and the dialog auto-retries.

If the org has SAML/SSO enforced, you'll need to authorise the fine-grained PAT for SSO after generating it (org settings → Personal access tokens → Active tokens → Authorize). Without that, GitHub returns 403 even with correct permissions.

---

## Onboarding Guide (for Claude Code)

When the buyer asks you to help them set up this project, or if they seem new and haven't run the app yet, follow the procedure below. This is designed for buyers who may have never used a terminal before — they purchased AgentStack and just need it running. Start at **Phase 0** if they don't yet have their own copy of the repo open; otherwise begin at Phase 1.

### Phase 0: Make sure they're in their OWN repo (not the template)

The buyer is meant to work in a **private repository they generated from the AgentStack template** (`Claude-Code-Pro-Camp/agentstack-agency`), owned by their own GitHub account — NOT a direct clone of the template itself. This keeps their `origin` pointed at their account so their changes never flow back to the shared template, and matches the one-time-license model (their copy is standalone, no upstream link).

- **Invoked from an empty folder?** (The buyer pasted the "Set me up from the AgentStack template" bootstrap prompt from SETUP.md Phase 1.) Do this first:
  1. Ensure `git` + the GitHub CLI (`gh`) are installed; install whatever's missing (`winget install Git.Git GitHub.cli` on Windows, `brew install git gh` on Mac). Remind them to reopen the terminal so PATH updates.
  2. `gh auth login` — they complete the browser device-code step.
  3. `gh repo create <their-username>/my-crm --template Claude-Code-Pro-Camp/agentstack-agency --private --clone` — generates their own private copy and clones it. (`--template`, never a fork.)
  4. Open the new folder, then continue with Phase 1.
- **Project already open?** Confirm it's their copy, not the template: run `git remote -v` and check `origin` is `github.com/<their-username>/…`, NOT `Claude-Code-Pro-Camp/agentstack-agency`. If it points at the template, they cloned the wrong thing — have them generate their own repo (steps above) and reopen it before configuring anything.

**Support channel:** the only support path is the **Crisp chat bubble** on the buyer's purchase / thank-you page — there is no support email. If they're blocked on repo access (e.g. no GitHub invite yet), point them to the chat bubble.

### Phase 1: Check Prerequisites

Run these checks automatically and report what's installed vs missing:

1. `git --version` — need 2.30+
2. `node --version` — need 20+ (LTS; Node 18 is end-of-life)
3. `pnpm --version` — install with `npm install -g pnpm` if missing
4. `firebase --version` — install with `npm install -g firebase-tools` if missing
5. `stripe --version` — optional, install with `winget install Stripe.StripeCLI` (Windows) or `brew install stripe/stripe-cli/stripe` (Mac) for local webhook testing
6. `cloudflared --version` (or `ngrok --version`) — optional, only needed to test automations + the website builder locally. Install one of:
   - **Cloudflare Tunnel**: `winget install --id Cloudflare.cloudflared` (Windows) or `brew install cloudflared` (Mac)
   - **ngrok**: `winget install Ngrok.Ngrok` (Windows) or `brew install ngrok/ngrok/ngrok` (Mac)
   - Pick one — see Phase 3.5 for trade-offs. Skip entirely if the user only wants the core CRM.

After installing anything new, remind the user to close and reopen the terminal so PATH updates.

### Phase 2: Install Dependencies

1. Run `pnpm install` from the project root
2. Verify `node_modules` was created

### Phase 2.5: Brand the landing page

The landing page at `/` is a white-label CRM template. Before going further, edit [src/config/landing.ts](src/config/landing.ts) and fill in `CUSTOM_BRAND`:

1. Ask the buyer:
   - Business name (used in navbar, hero, footer, page title — everywhere)
   - One-line tagline (used in hero subtitle + meta description)
   - Short description (~140 chars; goes under the hero headline)
   - Support email (used on CTA + FAQ + footer)
   - Primary domain (used in footer, og:url; no `https://`, no trailing slash)
   - Pricing tiers (Starter / Pro / Scale) — name, monthly + annual prices, blurb, feature bullets, CTA label, which one is highlighted

2. Write those into `CUSTOM_BRAND` in `src/config/landing.ts`.

3. Tell the buyer they can re-edit this file anytime — every section reads from `CUSTOM_BRAND` at build time.

If the buyer doesn't want to brand it yet, leave the placeholders in — the page still renders cleanly so they can verify the app boots — but call this out as a TODO before Vercel deploy.

### Phase 3: Configure Environment

1. If `.env.local` does not exist, copy `.env.example` to `.env.local`.
2. Generate cookie secrets automatically and write them to `.env.local`:
   ```bash
   node -e "console.log(require('crypto').randomBytes(32).toString('base64'))"
   ```
   Run twice — paste results into `COOKIE_SECRET_CURRENT` and `COOKIE_SECRET_PREVIOUS`.
3. Set `NEXT_PUBLIC_APP_URL=http://localhost:3000`.

Then walk through each external service. For each, explain what the user does in the browser and what values to paste back. Write values directly into `.env.local` as they're supplied.

#### Firebase Client SDK
Tell the user:
> Go to https://console.firebase.google.com and create a project (or reuse one).
> Then Project Settings → Your apps → click the web icon (`</>`) and register a web app.
> You'll see a `firebaseConfig` object. Paste the whole object here and I'll extract the values.

When they paste, write into `.env.local`:
- `NEXT_PUBLIC_FIREBASE_API_KEY`
- `NEXT_PUBLIC_FIREBASE_AUTH_DOMAIN`
- `NEXT_PUBLIC_FIREBASE_PROJECT_ID`
- `NEXT_PUBLIC_FIREBASE_STORAGE_BUCKET`
- `NEXT_PUBLIC_FIREBASE_MESSAGING_SENDER_ID`
- `NEXT_PUBLIC_FIREBASE_APP_ID`

Then remind them to:
> Enable **Authentication → Sign-in method → Email/Password**.
> Create a **Firestore Database → Start in production mode** (our rules restrict access — test mode isn't needed).

#### Firebase Admin SDK
> Firebase Console → Project Settings → Service accounts → **Generate new private key**. Open the JSON file it downloads and paste the contents here.

Extract and write:
- `FIREBASE_ADMIN_PROJECT_ID` ← from `project_id`
- `FIREBASE_ADMIN_CLIENT_EMAIL` ← from `client_email`
- `FIREBASE_ADMIN_PRIVATE_KEY` ← from `private_key`, wrapped in double quotes in the env file (keep `\n` escapes literal — Node's `replace(/\\n/g, '\n')` unwraps them at runtime).

**Treat the JSON as a secret.** Don't save it in the repo, don't paste it in chat logs that are shared. After you've extracted the three fields, delete the downloaded JSON.

#### Deploy Firestore rules + indexes
`.firebaserc` is gitignored (per-developer project alias). On a fresh clone, point the Firebase CLI at the user's project once:
```bash
firebase login                     # only on first setup
firebase use <their-project-id>    # writes .firebaserc locally; do this once per clone
firebase deploy --only firestore:rules,firestore:indexes
```

Always deploy **both** in the same command. Rules and indexes live in separate files (`firestore.rules` and `firestore.indexes.json`) and are deployed separately by default — running `--only firestore:rules` alone silently skips indexes, and any feature that needs a compound query (`where X == ... where Y >= ...`) fails with `FAILED_PRECONDITION: The query requires an index` at runtime. The booking-availability endpoint is the most common trap; quotes + broadcasts can hit it too. Indexes take a few minutes to BUILD after deploy — visible at https://console.firebase.google.com/project/&lt;your-project&gt;/firestore/databases/-default-/indexes.

Re-run whenever you add a new collection, edit `firestore.rules`, or add an entry to `firestore.indexes.json`. `firebase.json` is committed and shared.

#### Stripe
> Go to https://dashboard.stripe.com — make sure **Test mode** is ON (toggle top-right).
> Developers → API keys. Paste the publishable + secret keys here.

Write:
- `NEXT_PUBLIC_STRIPE_PUBLISHABLE_KEY`
- `STRIPE_SECRET_KEY`

> Now create your product in Stripe. The shipped checkout helper references one price ID:
> - **Pro Plan** — a recurring price (any amount + interval that matches what the landing's Pro tier advertises). Used by the standard subscription checkout.
> Create whatever product + price matches the buyer's pricing model. Copy the Price ID (starts with `price_`) and paste here.

Write:
- `STRIPE_PRO_PRICE_ID`

The checkout helpers at `src/lib/stripe/checkout.ts` are easy to rewire once the buyer's pricing model is finalized (e.g. adding annual prices, multiple tiers, one-time fees).

Webhook secret (separate terminal):
```bash
stripe login
stripe listen --forward-to localhost:3000/api/webhooks/stripe
```
Copy the `whsec_...` that prints on start. Write to:
- `STRIPE_WEBHOOK_SECRET`

#### Resend (email)
> Go to https://resend.com, sign up, then **Domains → Add Domain**. Add DNS records to your domain's DNS provider, wait for verification (minutes to hours).
> Then **API Keys → Create API Key → Full access**. Paste the key here.

Write:
- `RESEND_API_KEY`
- `EMAIL_FROM` — must be on a verified domain. Example: `"AgentStack <notifications@yourdomain.com>"`.

If the user doesn't own a domain yet, they can still test with Resend's sandbox domain — `EMAIL_FROM="onboarding@resend.dev"` works for test sends but will be flagged as untrusted in production.

#### Twilio (SMS)
> Go to https://console.twilio.com, sign up (free trial gives a phone number + credits).
> From the dashboard, copy **Account SID** and **Auth Token**.
> Under **Phone Numbers → Manage → Active Numbers**, copy your trial or purchased number in E.164 format (`+15551234567`).

Do not write Twilio values to `.env.local`. Platform Twilio is not used for customer messages, and each workspace connects its own number under Settings → SMS.

**Trial-account caveats:** Twilio trial accounts can only send to verified phone numbers and prepend a "Sent from a Twilio trial account" banner. For real usage, upgrade the account and (in the US) register A2P 10DLC.

**Inbound webhook URL (required for STOP/START opt-out):**
Twilio needs to know where to POST when someone replies STOP. After Phase 3.5 (you'll have a public tunnel URL) or Phase 5 (you'll have a Vercel URL), come back here:
> Twilio Console → Phone Numbers → Manage → Active Numbers → click your number.
> Scroll to **Messaging Configuration** → **A MESSAGE COMES IN** → set the URL to `https://your-domain/api/webhooks/twilio/inbound` (HTTP POST). Save.

Without this, your code can still send SMS, but inbound STOP messages never reach the app and `contact.smsOptedOut` won't flip — meaning automations will keep texting people who opted out. Skip if you're not setting up automations.

#### Upstash QStash (Automations + Website polling)
QStash is a managed message queue — it's how scheduled automation steps and website build polling survive Vercel cold starts. Without it, automations can't send delayed steps and website builds sit at "queued" forever.

> Go to https://console.upstash.com, sign up, then **QStash** → the **Quickstart** panel.

**Important — region matters.** The token is bound to a region (EU or US). The dashboard shows the matching URL endpoint above the token. Copy them together:

Write to `.env.local`:
- `QSTASH_URL` — the URL shown next to your token (e.g. `https://qstash.upstash.io` or the EU equivalent). The SDK doesn't auto-resolve this — wrong region = signature verification fails.
- `QSTASH_TOKEN` — from the same panel
- `QSTASH_CURRENT_SIGNING_KEY` — verifies inbound callbacks
- `QSTASH_NEXT_SIGNING_KEY` — for key rotation; needed even if not actively rotating

**Daily schedules are auto-registered on cold start** — no dashboard click needed. [instrumentation.ts](instrumentation.ts) calls `ensureSchedulesRegistered()` which uses the QStash SDK's `schedules.create()` with stable `scheduleId`s, idempotent on every cold start. A 24-hour marker at `system/scheduleRegistration` skips the round-trip on hot starts so cold-start latency stays under 50ms.

Schedules registered automatically (declared in [src/lib/qstash/register-schedules.ts](src/lib/qstash/register-schedules.ts)):

| scheduleId | Cron | Purpose |
|---|---|---|
| `agentstack-gitpage-heartbeat` | `0 3 * * *` | Daily telemetry ping + gitpage subscription status cache. |
| `agentstack-api-cleanup` | `0 4 * * *` | Daily sweep of expired public-API logs, idempotency cache, and webhook event archive. Replaces Firestore native TTL so no console click needed. |

Auto-registration only fires when `NODE_ENV === "production"` AND `QSTASH_TOKEN` AND `NEXT_PUBLIC_APP_URL` are set. Local dev does nothing. If `NEXT_PUBLIC_APP_URL` changes (e.g. moving from a tunnel to Vercel), the marker is invalidated and the next cold start re-registers against the new URL. You can verify schedules landed by visiting the **Schedules** tab in the Upstash QStash dashboard after your first production deploy.

#### Automations token secret
Used to HMAC-sign unsubscribe links so a malicious actor can't forge one and unsubscribe arbitrary contacts. Generate locally:
```bash
node -e "console.log(require('crypto').randomBytes(32).toString('base64'))"
```
Write to `.env.local`:
- `AUTOMATIONS_TOKEN_SECRET` — paste the output

If you ever rotate this, every existing unsubscribe link in inboxes becomes invalid — by design. Old recipients clicking will see a 404.

#### gitpage.site (Website builder)
Each sub-account can publish a marketing site via gitpage.site. One agency-level API key powers all sub-accounts.

> Request your agency API key from gitpage.site (format `gp_<long hex>`).

Write to `.env.local`:
- `GITPAGE_API_KEY` — paste the key
- `GITPAGE_API_URL` — leave unset; the client defaults to `https://www.gitpage.site`. Override only if you're mocking the API locally.

gitpage rate-limits at **30 builds per hour per agency** (shared across all sub-accounts). The build route surfaces 429s as a friendly error to the operator.

#### OpenRouter (AI Agents)
AgentStack uses OpenRouter as the LLM gateway — one key reaches every model (Claude, GPT, Gemini, etc.). Skip this entire section if the buyer doesn't plan to use the AI Agents feature; the rest of the CRM works without it.

> Go to [openrouter.ai](https://openrouter.ai), sign up, deposit at least $5 of credits (Web Chat + SMS bot replies at the Haiku default cost ~$0.005-0.02 per exchange, so $5 covers ~250-1000 conversations). Then **Keys** → **Create API Key**. Paste here.

Write to `.env.local`:
- `OPENROUTER_API_KEY` — paste the key
- `AI_REPLIES_DEFAULT_MODEL` — optional. Leave blank to use Claude Haiku 4.5 (recommended). Override per channel later if you want to test other models.
- `AI_REPLIES_CREDIT_FALLBACK_MODEL` — optional emergency fallback after HTTP 402. Leave `off` unless a reviewed fallback is intentionally approved.

Without this, the AI Agents settings page still loads but channels stay silent — every channel toggle is rejected with a friendly "Set the persona first" message that's actually masking the missing key.

#### Firecrawl + OpenAI (optional — powers the AI Agent Knowledge Base)
Skip this if the buyer doesn't care about the bot referencing real reference material (their clients' website, PDFs, policies). The bot still works, it just falls back to "let me check with the team" for anything outside the persona + Business Profile. Both keys are needed together — Firecrawl fetches "Webpage or PDF" / "Crawl a site" sources, OpenAI embeds every source so retrieval can find the relevant snippet per message (see "Knowledge Base v2 (RAG)" for the full architecture).

> Go to [firecrawl.dev](https://firecrawl.dev), sign up. Then **Dashboard** → **API Keys** → copy the `fc-…` key.
>
> Go to [platform.openai.com](https://platform.openai.com), sign up, add a few dollars of credit (embeddings are cheap — `text-embedding-3-small` runs ~$0.02/1M tokens). Then **API keys** → create a key.

Write to `.env.local`:
- `FIRECRAWL_API_KEY` — paste the Firecrawl key. One agency-level key shared across all sub-accounts.
- `OPENAI_API_KEY` — paste the OpenAI key. One agency-level key shared across all sub-accounts. Separate from `OPENROUTER_API_KEY` (OpenRouter doesn't do embeddings).

Once set, the AI Agents → Overview → **Knowledge base** section lets operators add sources — a webpage, a PDF link, a multi-page crawl, a manual Q&A, or pasted text — each ingested (chunked + embedded) in the background. **Also run `firebase deploy --only firestore:rules,firestore:indexes`** if you haven't already — this feature needs the `chunks` collection group's vector index, which won't exist on a fresh Firebase project until you deploy it.

#### Vapi (optional — powers the AI Voice Agent channel)
Skip this entire section if the buyer isn't enabling voice yet. SMS + Web Chat agents work without it. Voice attaches to the sub-account's **existing dedicated Twilio number** via Vapi BYOC (or to a Vapi-managed number if the buyer wants to skip Twilio regulatory bundles — useful for AU clients in particular).

> Sign up at [vapi.ai](https://vapi.ai). Top up at least $10 of credits — voice agent calls run ~$0.10–0.15/min through Vapi (Deepgram STT + ElevenLabs TTS bundled). Then **API Keys** → copy the **Private Key** (NOT the Public Key — that's for browser widgets which we don't use).

Write to `.env.local`:
- `VAPI_API_KEY` — paste the Private Key. One agency-level key shared across all sub-accounts.
- `VAPI_WEBHOOK_SECRET` — anything you generate locally, e.g. `openssl rand -base64 32`. We embed this in the URLs we register with Vapi (`?s=<secret>`) and our `/api/webhooks/vapi/*` routes verify it on every callback. Rotating it later requires re-saving every active sub-account's voice channel so our provisioning code pushes the new value to Vapi.

**Critical prerequisite — `NEXT_PUBLIC_APP_URL` must be publicly reachable from Vapi.** Vapi POSTs our LLM webhook every voice turn (custom-LLM mode). Locally that means a cloudflared / ngrok tunnel; in prod set it to your Vercel domain.

Once both keys + the public URL are set, sub-account operators can go to **AI Agents → Voice** to enable the channel. Two phone number modes:
- **My dedicated Twilio number (BYOC)** — reuses the sub-account's Twilio creds (configured under Settings → SMS). One number serves SMS + Voice with one Twilio bill. Vapi auto-updates the Twilio voice URL via BYOC registration. Production path.
- **A number I own in Vapi** — operator pastes the UUID of a phone-number resource they've already provisioned in their Vapi dashboard. Skips AU regulatory bundles; great for testing and for buyers who'd rather pay Vapi directly. We bind a AgentStack-managed assistant to the operator's number (any previously-attached assistant on that number gets replaced).

On save, our provisioning code creates or updates a Vapi assistant named `AgentStack sa:<id>` with `custom-llm` mode pointing at our LLM webhook. Every voice turn flows: caller → Vapi (Deepgram) → POST to our webhook → `resolveAgent()` + `buildSystemPrompt({channelId:"voice"})` + OpenRouter (Claude Haiku 4.5 by default) → SSE stream back → Vapi (ElevenLabs) → caller. On hangup Vapi runs structured-data extraction (name / email / callbackRequested / reason) and POSTs an end-of-call webhook; our handler creates Contact + Task + escalation email + `subAccounts/{id}/voiceCalls/{callId}` summary doc.

Cost footprint: ~$0.10–0.15/min on Vapi + per-token OpenRouter charges on our existing key. Total comfortably under $0.20/min for a typical call.

**Outbound Voice uses the same Vapi setup — no extra keys.** Once Voice is provisioned, the agency owner can additionally turn on **Outbound Voice** (the AI proactively dialing contacts) for a sub-account. It's a separate agency gate (`outboundVoiceEnabledByAgency`, flipped from the agency's `/agency/sub-accounts` → Manage dialog) because it spends Vapi minutes proactively and carries dialing-compliance responsibility. After the gate is on, the sub-account operator enables it under **AI Agents → Outbound Voice** (a distinct outbound persona + first message + calling window + caps), then either clicks the call button on a contact or launches a bulk campaign over a filtered audience. Before any call is placed, AgentStack's **native compliance gate** checks the contact's `voiceOptedOut` flag, a per-call consent acknowledgment, the calling window in the contact's local timezone, and per-minute/daily/per-number caps — all enforced in-app with no third-party dependency (a pluggable scrub provider is a no-op until the buyer wires a regional DNC service). **No new env vars** — outbound reuses `VAPI_*`, `QSTASH_*` (campaign fan-out), the dedicated Twilio number, and `NEXT_PUBLIC_APP_URL`. Buyers in regulated markets should confirm their own calling-consent obligations before enabling it.

#### Marketing tracking (Meta Pixel + GTM — optional)
Skip if the buyer doesn't run paid ads or doesn't care about analytics yet. Both vars are `NEXT_PUBLIC_*` so they're inlined at build time — changing them needs a redeploy.

> **Meta Pixel:** [Meta Events Manager](https://business.facebook.com/events_manager) → Data Sources → pick or create the Pixel → copy the numeric ID.
> **Google Tag Manager:** [tagmanager.google.com](https://tagmanager.google.com) → create a container → copy the `GTM-XXXXXXX` ID.

Write to `.env.local`:
- `NEXT_PUBLIC_META_PIXEL_ID` — numeric Pixel ID. When set, the Pixel loads on every page (landing + dashboard + hosted form pages) and form submissions auto-fire a `Lead` event client-side. UTM/fbclid/gclid/referrer/landing-page are stored on the contact regardless.
- `NEXT_PUBLIC_GTM_ID` — `GTM-XXXXXXX`. Use this as the escape hatch for any tracker Meta Pixel doesn't already cover (LinkedIn Insight, TikTok Pixel, Hotjar, custom server-side gtag, etc).

Both are fully optional and ship blank in `.env.example`. Once set, restart `pnpm dev` (env-var change requires a fresh boot in Next.js) — you should see the Pixel + GTM script tags in the page source.

#### Live chat (Crisp — optional but recommended)
AgentStack is wired to route every "talk to us" path through the Crisp widget instead of `mailto:` (pricing checkout-error fallback, privacy-policy contact line). Without Crisp configured, those buttons silently no-op — there's no `mailto:` fallback.

> [app.crisp.chat](https://app.crisp.chat) → create a free account → Settings → Website Settings → Setup Instructions → copy the Website ID (a UUID).

Write to `.env.local`:
- `NEXT_PUBLIC_CRISP_WEBSITE_ID` — the UUID.

If the buyer doesn't want Crisp specifically, they can either pick a different chat widget (Intercom, Tawk.to — swap the script in [src/app/layout.tsx](src/app/layout.tsx)) or replace `openCrispChat` calls in [src/lib/crisp.ts](src/lib/crisp.ts) with a `mailto:` or contact-form route they actually monitor.

### Phase 3.5: Local dev tunnel for automations + website polling

QStash needs a public HTTPS URL to call back into your app — `localhost:3000` is unreachable from the public internet. Without a tunnel, automations and website polling won't fire locally. Skip this phase if you're only testing the core CRM (contacts, pipeline, forms without automations, etc.).

You have two options. Both end with you having an HTTPS URL like `https://something.trycloudflare.com` or `https://abc-123.ngrok-free.app`. **Set `NEXT_PUBLIC_APP_URL` in `.env.local` to that URL** — QStash uses it to build callback URLs and the website-poll route reads its own URL from it.

#### Option A: Cloudflare Tunnel (recommended for the test loop)
- **Pros**: free, no signup needed for ad-hoc tunnels; named tunnels survive restarts so a single hostname can be saved into Twilio's webhook config and reused day after day.
- **Cons**: slightly more setup the first time.

Quick start (random hostname, rotates each run — fine for one-off testing):
```bash
cloudflared tunnel --url http://localhost:3000
```

Persistent named tunnel (recommended once you're past one-off testing):
```bash
cloudflared login                                # browser auth, one-time
cloudflared tunnel create agentstack-dev          # creates a tunnel ID
cloudflared tunnel route dns agentstack-dev agentstack-dev.YOUR-DOMAIN.com
cloudflared tunnel --name agentstack-dev --url http://localhost:3000
```
Re-run the last command anytime; the hostname stays the same.

#### Option B: ngrok
- **Pros**: fastest first-run; no account needed for basic use.
- **Cons**: free-tier hostname rotates each restart. Every restart breaks Twilio's saved webhook URL and any QStash callbacks already in flight.

Quick start:
```bash
ngrok http 3000
```
Copy the `https://….ngrok-free.app` URL and paste it into `NEXT_PUBLIC_APP_URL`.

#### After the tunnel is running
Update `.env.local`:
- `NEXT_PUBLIC_APP_URL=https://your-tunnel-hostname.example.com`

Then restart `pnpm dev` so the new value is picked up. Now go back to Twilio (Phase 3) and set the inbound webhook URL to `https://your-tunnel-hostname.example.com/api/webhooks/twilio/inbound`.

### Phase 4: Start the App

1. Run `pnpm dev`.
2. Open http://localhost:3000.
3. Walk through verification:
   - **Landing page** renders at `/` — confirm it shows the buyer's brand (`CUSTOM_BRAND.name` in the navbar + hero, their tagline, their pricing tiers). If you still see "AgentStack" anywhere, double-check that `CUSTOM_BRAND` was filled in at `src/config/landing.ts`.
   - **Theme toggle** switches light/dark.
   - **Signup** at `/signup` creates a user. Check Firebase Console → Authentication that the user appears.
   - **Dashboard** renders at `/dashboard` showing the "Getting Started" empty state.
   - **Add a contact** → it appears in `/contacts`.
   - **Open a deal** on that contact → drag it across pipeline stages.
   - **Create a calendar event** linked to the contact → check the timeline.
   - **Create a form** → copy the public link → submit it in an incognito tab → verify a new contact appears.
   - **Cmd/Ctrl + K** opens global search.
   - **Send email** from the contact profile (requires Resend vars). Verify inbox + blue "Email sent" activity.
   - **Send SMS** from the contact profile (requires Twilio vars). Verify phone + violet "SMS sent" activity.
   - **Upgrade** from `/#pricing` → Stripe checkout with test card `4242 4242 4242 4242`.
   - **Form auto-response** (proves QStash + automations work — needs the tunnel from Phase 3.5):
     - Sub-account → Forms → open or create a form → Automation panel → attach the **Speed-to-Lead** recipe with an SMS step + an email step containing `{{unsubscribeLink}}`.
     - Submit the form in an incognito tab using a real phone + email you can check.
     - SMS arrives within ~10s, email within ~30s. The email's "Unsubscribe" link should resolve and flip `contact.emailOptedOut = true`.
   - **Website build** (proves gitpage works — needs the tunnel from Phase 3.5):
     - Sub-account → Website → click **Sample** to prefill, then **Build site**.
     - Banner flips queued → building. Within 1–3 min you should see a green "Your site is live" banner with a `gitlab.io` or `github.io` URL.
   - **AI Agents → Web Chat** (proves OpenRouter + the widget pipeline work):
     - Sub-account → AI Agents → Overview → save the persona prompt (the default text is fine to start) and the business name. Optional: paste a website URL + click **Refresh KB** to confirm Firecrawl is wired.
     - Switch to the **Web Chat** tab → tick **Enable Web Chat** → set Allowed domains to `localhost` (for this local test) → **Save Web Chat settings**.
     - Copy the snippet and paste it into a tiny `test.html` file: `<html><body>Hello<script src="http://localhost:3000/widget.js" data-sa="..." async></script></body></html>`. Open it in a browser (`file://`) or serve via `python -m http.server 8080`. A bubble appears bottom-right; click → chat opens; send "can someone call me back" — within seconds you should see a real reply (proving OpenRouter works) and an inline form below it (proving the [[form]] marker pipeline works).
     - Fill the form → submit. Check Contacts (a new `source: "web-chat"` row), Tasks (a new "Follow up with…" row due today), and your inbox at the agent profile's escalation email (capture notification).
     - Sessions list lives at AI Agents → Web Chat → **Sessions** (top-right button).
   - **Quotes** (proves the quote → email → public-page → accept loop; uses Resend you already wired):
     - Sub-account → **Quotes** → **+ New quote** → pick a contact with a real email address you can check → fill 2-3 line items + a tax % + valid-until + terms → **Create draft**.
     - You land on the detail page with a `Q-2026-0001` number. Click **Send to recipient** — your real inbox should get a "Quote from {businessName}" email with a `View &amp; respond to quote` button.
     - Click the button in the email — you land on `/q/[token]` showing the quote. Click **Accept** — banner flips to "Quote accepted — thank you!" Back in the dashboard, the quote's status badge flips to Accepted and (because the default checkbox is on) a new Deal at the **Won** stage appears in the contact's Deals card with the quote total as value.
     - On the contact profile **Activity** column you should see a stack of new entries: `Quote sent`, `Quote opened by recipient`, `Quote accepted`, `Pipeline updated (auto)`.
     - Test the decline path on a second quote — the decline modal's reason picker writes the reason + note onto the quote, and the operator's detail-page timeline shows the reason.

### Phase 5: Deploy to Vercel (when ready)

1. Push to GitHub.
2. On https://vercel.com → Import repository.
3. Add **all** env vars from `.env.local` to Vercel → Project → Settings → Environment Variables. The full set:
   - Firebase client (`NEXT_PUBLIC_FIREBASE_*`) + admin (`FIREBASE_ADMIN_*`)
   - Cookie secrets (`COOKIE_SECRET_CURRENT`, `COOKIE_SECRET_PREVIOUS`)
   - `NEXT_PUBLIC_APP_URL`, `BOOTSTRAP_ADMIN_EMAIL`
   - Stripe (`STRIPE_*`, `NEXT_PUBLIC_STRIPE_PUBLISHABLE_KEY`)
   - Resend (`RESEND_API_KEY`, `EMAIL_FROM`) and Twilio (`TWILIO_*`)
   - QStash (`QSTASH_URL`, `QSTASH_TOKEN`, `QSTASH_CURRENT_SIGNING_KEY`, `QSTASH_NEXT_SIGNING_KEY`) and `AUTOMATIONS_TOKEN_SECRET`
   - gitpage (`GITPAGE_API_KEY`, optionally `GITPAGE_API_URL`)
- AI Agents: `OPENROUTER_API_KEY` (required for bot replies) + optional `AI_REPLIES_DEFAULT_MODEL`; `AI_REPLIES_CREDIT_FALLBACK_MODEL` defaults to `off`
   - AI Agents Knowledge Base: optional `FIRECRAWL_API_KEY` + `OPENAI_API_KEY` (powers multi-source ingestion + retrieval — see "Knowledge Base v2 (RAG)"). If enabling this, also deploy the `chunks` vector index (`firebase deploy --only firestore:rules,firestore:indexes`) against the production Firebase project.
   - AI Voice Agent: optional `VAPI_API_KEY` + `VAPI_WEBHOOK_SECRET` (powers the AI Agents → Voice channel). Skip both if you're not enabling voice yet.
4. For `FIREBASE_ADMIN_PRIVATE_KEY`, paste the full key including the `-----BEGIN/END-----` markers. Vercel handles the newlines automatically.
5. Deploy.
6. Update the Stripe webhook endpoint (Stripe dashboard → Webhooks) to point to `https://your-domain.vercel.app/api/webhooks/stripe` and copy the new signing secret into Vercel env vars.
7. Update Twilio's inbound webhook URL (Console → Phone Numbers → Active Numbers → "A MESSAGE COMES IN") to `https://your-domain.vercel.app/api/webhooks/twilio/inbound`. The local-tunnel URL won't be reachable in production.
8. Update `NEXT_PUBLIC_APP_URL` in Vercel env vars to the production URL.
9. Redeploy.
10. **AI Agents Web Chat snippets:** any client sites where the buyer pasted the snippet during local testing point at `http://localhost:3000/widget.js` — those need to be updated to `https://your-domain.vercel.app/widget.js`. Also re-visit each sub-account → AI Agents → Web Chat and update **Allowed domains** to the real hostnames of each client's production site (not `localhost`).
11. **AI Voice Agent:** if any sub-account had Voice enabled during local testing, the linked Vapi assistant has the **cloudflared tunnel URL** baked in for `model.url` + `server.url`. Open each sub-account's AI Agents → Voice and click **Save voice settings** — that re-PATCHes the Vapi assistant with the production `NEXT_PUBLIC_APP_URL`. Without this, calls would still hit the now-dead tunnel and Vapi would log `getaddrinfo ENOTFOUND` errors. The `VAPI_WEBHOOK_SECRET` value in Vercel **must match** the one used locally so previously-provisioned assistants keep authing correctly.

### Troubleshooting Tips

Common issues and fixes:
- **pnpm not found** — `npm install -g pnpm`, restart terminal.
- **Wrong directory** — make sure you're in the folder with `package.json`.
- **Blank page / 500 errors** — `.env.local` likely has a missing or malformed value. Read it; look for empty keys.
- **Auth not working** — in Firebase Console confirm Email/Password provider is enabled.
- **"Permission denied" in Firestore** — `firebase deploy --only firestore:rules,firestore:indexes` wasn't run, or `.firebaserc` points to the wrong project.
- **Port 3000 in use** — `pnpm dev -- -p 3001`.
- **Private key issues** — `FIREBASE_ADMIN_PRIVATE_KEY` must be in double quotes, with literal `\n` escapes (not real newlines).
- **Stripe webhook not firing** — `stripe listen` needs to be running in a second terminal for local testing.
- **Resend 403 at send time** — the `EMAIL_FROM` address is on a domain that isn't verified in Resend. Check Resend → Domains.
- **Twilio "unverified number" error** — trial accounts can only SMS phones you've verified in Twilio → Phone Numbers → Verified Caller IDs.
- **Comms buttons disabled** — contact has no email or no phone. Edit the contact, add the field, save.
- **Cmd+K doesn't open** — make sure you're on a `/dashboard` / `/contacts` / etc. page (not the public landing page).
- **Form submit succeeds but no SMS/email auto-response** — QStash isn't configured, signing keys mismatch the region, or `NEXT_PUBLIC_APP_URL` doesn't match the public tunnel. Check Vercel/local logs for `/api/automations/step` returning 503 or 401, and verify `QSTASH_URL` matches the region of `QSTASH_TOKEN`.
- **Unsubscribe link returns 404** — `AUTOMATIONS_TOKEN_SECRET` was rotated; old links are invalidated by design. The user has to receive a new email; old ones can't be revived.
- **Twilio STOP not flipping `smsOptedOut`** — Twilio's "A MESSAGE COMES IN" webhook URL isn't pointing at `/api/webhooks/twilio/inbound`, or it points at a stale tunnel hostname after a restart. Refresh the URL in the Twilio console.
- **Website build hangs at "queued"** — the QStash callback can't reach your app. Check `NEXT_PUBLIC_APP_URL` matches the tunnel/Vercel domain, and that the QStash dashboard shows the poll messages with `DELIVERED` status.
- **Website build "ready" but no live URL in the UI** — Firestore rules for the website subcollection weren't deployed. Run `firebase deploy --only firestore:rules,firestore:indexes`.
- **Public booking page renders but availability fails with "Couldn't load availability" / 500** — almost always a missing Firestore composite index in production. The availability endpoint runs `where("subAccountId", "==", X).where("startAt", ">=", Y).where("startAt", "<=", Z)`, which requires the `events(subAccountId, startAt)` composite index declared in `firestore.indexes.json`. Indexes deploy separately from rules — run `firebase deploy --only firestore:rules,firestore:indexes` (both flags). Indexes take a few minutes to BUILD after deploy; watch progress in the Firebase Console → Firestore → Indexes tab. Vercel logs for `/api/booking/[saId]/[slug]/availability` will show `[booking/availability] events query failed sa=... slug=... requires an index` when this is the cause.
- **ngrok hostname keeps rotating** — switch to a named cloudflared tunnel (Phase 3.5 Option A), or upgrade ngrok to a paid plan with a reserved domain.
- **AI Agents channel toggle won't enable** — "Set the persona first" error means `aiAgent/profile.systemPrompt` is empty for that sub-account. Open AI Agents → Overview, fill in the persona prompt (or leave the pre-filled default), click Save profile, then retry the channel toggle.
- **Web Chat widget doesn't render on the client's site** — likely the parent-page hostname isn't in the channel's `webChat.allowedDomains`. The widget loader receives `{enabled: false}` from `/api/web-chat/config` and silently no-ops. Check the browser console for the config response and add the missing hostname under AI Agents → Web Chat → Allowed domains.
- **Web Chat returns "I had trouble reaching the server"** — most often `OPENROUTER_API_KEY` is missing or out of credits; server logs show `[web-chat/respond] LLM call failed`. Also possible: rate limit hit (60/IP/hour or 30/session) — logs return 429 with a Retry-After header.
- **Knowledge Base source stuck at "pending" forever** — QStash can't reach the ingest-step callback. Check `QSTASH_TOKEN`/`QSTASH_URL` match the signing keys' region, and that `NEXT_PUBLIC_APP_URL` is publicly reachable (same class of issue as a hung website build).
- **Knowledge Base source flips straight to "failed" with "OpenAI embeddings aren't configured"** — `OPENAI_API_KEY` isn't set on the deployment. Set it (a separate key from `OPENROUTER_API_KEY` — OpenRouter doesn't do embeddings) and click Re-sync.
- **Knowledge Base source "ready" but the bot never uses it** — almost always the vector index isn't deployed yet. Run `firebase deploy --only firestore:rules,firestore:indexes` (the `chunks` collectionGroup vector index is declared in `firestore.indexes.json`) and wait a few minutes for it to finish building (Firebase Console → Firestore → Indexes). Until it's ready, `retrieveRelevantChunks()` fails soft and returns no chunks — replies still send, just without KB grounding, so this fails silently rather than erroring.
- **A "url" or "crawl" source fails immediately** — usually the same causes as the old single-page KB: paywalled, behind Cloudflare anti-bot, or a 404. Try a simpler URL (the bare domain root) or check the site is publicly accessible without JS. The source's `errorMessage` (shown inline in the Knowledge Base list) has the specific Firecrawl error.
- **"Crawl a site" source stuck at "processing" for 15+ minutes** — hit the poll cap (45 attempts × 20s). Firecrawl may still finish on its own, but the source is marked `failed` past the cap so it doesn't spin forever; try a smaller `maxPages` and Re-sync.
- **Captured a Web Chat lead but no follow-up email arrived** — the agent profile's `escalationNotifyEmail` is blank (or Resend isn't configured). The Task still creates, only the email is skipped. Set the email on AI Agents → Overview → "Default escalation email" or use the per-channel override.
- **Inline capture form doesn't appear after asking for details** — the bot didn't emit the `[[form fields="…"]]` marker. Open AI Agents → Overview → "Test this persona" and ask the same question — if the marker doesn't appear in your test reply, the persona prompt may be overriding the safety-rail instructions (e.g. "always be concise" can suppress markers). Tweak the persona to not contradict the lead-capture instructions.
- **Voice channel enable returns 503 "Vapi isn't configured"** — `VAPI_API_KEY` or `VAPI_WEBHOOK_SECRET` missing on the deployment. Set both, redeploy (Vercel doesn't hot-reload env vars), retry the save.
- **Voice channel enable returns 400 "Configure your dedicated Twilio number first"** — BYOC mode requires the sub-account's `twilioConfig.enabled === true`. Either configure Settings → SMS first, or switch the Voice phone-number source to "A number I own in Vapi" + paste a Vapi phone-number UUID.
- **Voice channel enable returns 400 "Paste your Vapi phone number ID"** — vapi-managed mode requires the operator to paste the UUID of a phone-number resource they've already created in their Vapi dashboard. Find it under Vapi → Phone Numbers → click the number → the UUID is shown directly under the +1/+61 number.
- **Voice channel saved but call rings and drops with `error-providerfault-custom-llm-llm-failed`** — Vapi can't reach our LLM endpoint. Check Vercel logs filtered to `/api/webhooks/vapi/llm/` — if you see 401, the assistant has a stale `VAPI_WEBHOOK_SECRET` baked into the URL; re-save voice settings to push the current value. If you see 404 / DNS errors, `NEXT_PUBLIC_APP_URL` is wrong on Vercel.
- **Voice call connects, greeting plays, but bot stays silent on every reply** — Vapi expects an SSE stream from custom-LLM. Our route already streams (see `openAiSseStream` in the LLM route); if you see this symptom on a fork or after refactor, confirm the LLM route returns `Content-Type: text/event-stream` with `data: …` chunks, not non-streaming JSON.
- **Voice bot speaks the `[[capture]]` marker syntax out loud** — the LLM route's `stripVoiceUnspeakables()` should be removing markers + asterisks before SSE-streaming. If markers leak through, check whether the voice safety rails in `prompt.ts` accidentally instruct the model to emit a marker — they shouldn't, voice relies on Vapi's `analysisPlan.structuredDataPlan` post-call extraction instead.
- **Voice call ends but no Task / Contact / voiceCalls doc created** — Vapi didn't send the end-of-call-report webhook. Check the Vapi call's logs panel for `category: "webhook" messageType: "end-of-call-report"`. If absent, the assistant's `serverMessages` list is missing `end-of-call-report` — re-save voice settings to push the explicit list (`["end-of-call-report", "status-update", "hang"]`) to Vapi.
- **Voice calls page shows "No calls yet" but Tasks exist** — Firestore rules for the `voiceCalls` subcollection weren't deployed. Run `firebase deploy --only firestore:rules,firestore:indexes`. The Firestore client SDK swallows permission-denied errors and renders the empty state.
- **Vapi assistant shows "Unsaved changes — publish to apply" after every PATCH** — our provisioning sets `analysisPlan.structuredDataPlan.messages` + `server.timeoutSeconds` explicitly to avoid this. If the banner reappears, re-save voice settings; one of those fields drifted on Vapi's side and our PATCH re-anchors them.
- **Quotes "Send" returns 503** — `RESEND_API_KEY` or `EMAIL_FROM` isn't set on the deployment. The Quotes builder still works locally (drafts save fine), only the send is gated. Configure Resend then retry — quote stays in draft state, click Send again.
- **Public /q/[token] page returns 404** — three things to check, in order. (1) Token is malformed or expired (operator may have re-sent, invalidating this link). (2) `firestore.rules` hasn't deployed since adding the `quotes/{id}` block — run `firebase deploy --only firestore:rules,firestore:indexes`. (3) `AUTOMATIONS_TOKEN_SECRET` was rotated since the email was sent (rotation invalidates every outstanding token by design). Solution: operator re-sends from the quote detail page to mint a fresh token.
- **Quote accepted but no Deal appeared at "Won"** — either `autoCreateDealOnAccept` was unchecked on the quote (it's per-quote, default on), or the deal write blipped (logged but not surfaced to the recipient — they see "accepted" regardless). Check the contact's pipeline column manually. Operator can create the deal by hand if it's missing — no automated retry in v1.
- **Quote-triggered automation never fires sends** — known v1 limitation. The trigger types (`quote_sent`, `quote_accepted`, etc.) dispatch correctly into `fireTriggers()` and create the execution doc, but the only `recipeType` shipped is `instant_response` which only handles `form_submit` in `computeFirstStepDelay()`. v2 will either extend instant-response or add a quote-aware recipe. For now, hand-wired automations via direct Firestore edit will register but never send.
- **Firestore "INTERNAL ASSERTION FAILED (ca9)" in browser console** — the `quotes/{id}` rules block is missing from `firestore.rules` (or wasn't deployed). The Firestore client SDK's onSnapshot stream gets denied and surfaces this opaque error. Run `firebase deploy --only firestore:rules,firestore:indexes` to fix.

## Workflows (builder engine v2)

The Workflows system is a general-purpose visual automation builder that supersedes the v1 "Workflow Recipes" (Speed-to-Lead). Where v1 had one fixed recipe type, v2 lets operators build arbitrary trigger → node graphs with branching, waits, field updates, and external webhooks.

### Trigger types

Defined in `src/types/workflows.ts::WorkflowTriggerType`:
- `contact.created` — fires when a new contact is added (manual, import, form, or API)
- `contact.tag.added` — fires when a specific tag is applied to a contact
- `form.submitted` — fires on public form submission (replaces the v1 recipe trigger)
- `pipeline.stage.changed` — fires when a deal moves to a specific stage
- `booking.created` — fires when a booking is confirmed
- `quote.accepted` — fires when a recipient accepts a quote

### Node types

Defined in `src/types/workflows.ts::WorkflowNodeType`:
- `send_email` — send an email template (reuses `message_templates`)
- `send_sms` — send an SMS template
- `whatsapp_template` — send an approved WhatsApp template (requires an approved `contentSid`)
- `wait` — pause execution for a configurable duration (minutes/hours/days)
- `if_else` — branch on a condition (evaluates `ConditionGroup` against the contact/deal); has `trueNextId` + `falseNextId` edges
- `goal` — mark the contact as having achieved a goal (exits loop, records metric)
- `add_tag` / `remove_tag` — mutate the contact's tag array
- `move_stage` — move the associated deal to a pipeline stage
- `update_field` — set a contact or deal field value (including custom fields)
- `create_task` — create a task linked to the contact with a configurable due-date offset
- `notify` — send an internal email notification to the sub-account operator
- `webhook` — POST a signed JSON payload to an external URL

### Condition model

`ConditionOp` values: `eq`, `neq`, `contains`, `not_contains`, `gt`, `lt`, `gte`, `lte`, `is_set`, `is_not_set`. A `Condition` is `{ field, op, value }`. A `ConditionGroup` is `{ logic: "and" | "or", conditions: Condition[] }` — evaluated recursively in `lib/workflows/conditions.ts::evaluateConditionGroup()`.

### Execution model

1. `lib/workflows/engine.ts::dispatchWorkflowTrigger(triggerType, triggerData, contactId)` — called from any event source (form submit, booking, stage change, etc.). Queries all active `workflows` matching the trigger, creates a `workflowRuns/{runId}` doc per match with `status: "running"`, and schedules the first node via QStash.
2. `POST /api/workflows/step` (QStash callback, Upstash-signature-verified) — loads the run + workflow, evaluates the current node, executes the action (send, update, branch, etc.), appends to `nodeResults[]`, and schedules the next node(s) or marks the run `completed`. `wait` nodes just reschedule with a delay. `if_else` nodes schedule one of the two branches.
3. All node executions are idempotent — the run's `nodeResults[]` acts as the dedup log (same node id already in results → skip).

### Operator UX

`/sa/[id]/workflows` — list with status badges (draft/active/paused), trigger label, last-run time. **New workflow** opens a visual canvas (DAG editor built with `@dnd-kit` + custom SVG edges) where operators add triggers and nodes from the catalog (`lib/workflows/catalog.ts`). Each node has a settings panel (right sidebar). Save writes the flat `nodes[]` array + `trigger` to Firestore. **Enable** via the toggle on the list row or the canvas header.

`/sa/[id]/workflows/[workflowId]/runs` — execution history table. Selecting a run shows the per-node result timeline with status indicators (pending/success/failed/skipped).

### v1 recipe compatibility

The v1 `automations` collection + `automation_executions` remain functional and are NOT migrated. Forms created under v1 still fire the Speed-to-Lead recipe. The Workflows engine is additive — it checks the `workflows` collection, not `automations`. v2 does NOT deprecate v1 — both run in parallel until the operator migrates manually.

## Community + Courses

A Skool-style member community per sub-account. Operators create **community groups** (each with a slug, an access tier, and a join policy). Members are NOT Firebase Auth users — they join via magic-link email and hold a separate session cookie.

### Member identity + auth

`lib/community/member-auth.ts` mints short-lived signed tokens (JWT, 15-minute expiry) sent to a member's email. The member clicks the link, the token is verified, and `lib/community/member-session.ts` sets a `community_session` cookie (httpOnly, signed). Per-request `lib/community/member-context.ts::requireCommunityMember()` reads + verifies the cookie and returns the `CommunityMemberContext`. There is no password or OAuth — magic-link only. The community public pages (`/c/[groupSlug]`) are served from a separate layout that does NOT require Firebase auth.

Community members are stored in two places:
- `communityMembers/{memberId}` — global member record (email, profile, XP, streak)
- `communityGroups/{groupId}/members/{memberId}` — per-group membership with role + status

An operator-created member is seeded by the sub-account admin from the group members panel; self-join (for `joinPolicy: "open"`) creates the member record automatically on first magic-link click.

### Groups

A sub-account can have multiple community groups. Each group has:
- `slug` — URL-safe name used in the public path `/c/[slug]`
- `access: "free" | "paid"` — paid groups check `member.status` for a linked Stripe subscription before granting access
- `joinPolicy: "open" | "approval"` — open groups accept any member on magic-link click; approval groups hold them as `pending` until an operator accepts
- `status: "draft" | "published"` — unpublished groups are only visible to admins

### Feed + content

The community feed at `/c/[slug]` shows a Tiptap-rendered post list. Posts support rich text (Tiptap JSON stored in Firestore), images (URL-based, same as Social Planner), reactions, and comments. The `lib/server/community-feed-service.ts` service handles write fan-out (XP increment, streak update, leaderboard recalc) after each post.

### Courses (classroom)

The classroom at `/c/[slug]/classroom` shows a course list. Each course has sections → lessons. Lesson types: `video` (URL embed via `lib/community/video-embed.ts` — YouTube/Vimeo iframe) or `text` (Tiptap JSON rendered by `lib/community/lesson-html.ts` with server-side HTML sanitization). Progress is tracked per-member-per-lesson at `communityGroups/{groupId}/courses/{courseId}/sections/{sectionId}/lessons/{lessonId}/progress/{memberId}`.

### Gamification

`XP` and `streakDays` are tracked on `communityMembers/{memberId}`. Actions that award XP: post created, comment posted, lesson completed (value configurable per group). Streak increments on daily login. The leaderboard at `/c/[slug]/leaderboard` is a real-time Firestore query sorted by XP, capped at 50. `lib/server/community-leaderboard-service.ts` handles the increment and triggers a leaderboard cache refresh.

### DMs

Member-to-member DMs stored at `communityMembers/{memberId}/dms/{otherMemberId}/messages/{msgId}`. Client-side hooks in `lib/community/dm-hooks.ts` manage the real-time subscription. Operator staff can read but not write to DM threads (admin-only read rules).

### Agency gate + setup

Agency gate: `communityEnabledByAgency`. Default off. Once on, the sub-account admin creates groups at `/sa/[id]/community`. Public member portal is at `/c/[slug]` (root-level route, no `/sa/` prefix — community URLs are tenant-branded, not workspace-scoped). The magic-link email is sent via Resend (`EMAIL_FROM`). No new env vars required. Run `firebase deploy --only firestore:rules,firestore:indexes` after enabling — community collections use composite indexes.

## Custom Fields

Operator-defined fields on contacts and deals, mirroring GHL's "Custom Fields" feature. Field definitions live per-sub-account and values are stored inline on the entity.

### Field definition

`CustomFieldDef` (in `src/types/custom-fields.ts`):
- `key` — snake_case immutable identifier (e.g. `property_type`). Set at creation; cannot be renamed (only label can change). Uniqueness enforced per sub-account + entity pair.
- `label` — human-readable display name
- `type: CustomFieldType` — one of: `text`, `number`, `date`, `dropdown`, `multiselect`, `checkbox`, `url`, `phone`, `email`
- `options: string[]` — for `dropdown` / `multiselect` only
- `required: boolean` — surfaced in the contact/deal form as a required field
- `order: number` — display order in the contact profile card
- `entity: "contact" | "deal"` — which entity this field applies to

Definitions are stored at `subAccounts/{id}/customFields/{key}` (doc id = key for stable Firestore references).

### Field values

Values are stored **inline** on the entity doc under `customFields: { [key]: value }`. This means a contact/deal doc may carry any number of custom field values without subcollection overhead. The tradeoff: deleting a field definition doesn't clean up old values (they just become orphaned keys). A future cleanup sweep can be run manually or on definition delete.

### Management

`lib/custom-fields/load-defs.ts` — `loadCustomFieldDefs(subAccountId, entity)` fetches + caches the definition list for a given entity type. `lib/custom-fields/validation.ts` — `validateCustomFieldValue(def, value)` coerces + validates a raw value against its type (e.g. `date` fields are stored as ISO strings, `number` fields reject non-numeric input).

The contact profile renders custom fields below the standard fields card via `src/components/custom-fields/`. Operators manage field definitions under sub-account Settings → Custom Fields.

## Conversations (Unified Inbox)

The Conversations view at `/sa/[id]/conversations` presents a single list of all active threads across SMS, WhatsApp, Facebook Messenger, and Instagram DM — one row per contact, sorted by most-recent message.

### Index model

A thin `conversations/{contactId}` doc (doc id = contactId for O(1) lookup) is the inbox index. It carries:
- `channel` — the channel of the most recent inbound message
- `channelsSeen[]` — all channels this contact has ever messaged from (drives the composer's channel picker)
- `lastMessageAt`, `lastMessageBody`, `unreadCount`
- `status: "open" | "closed" | "snoozed"`, `snoozedUntil` (timestamp for snooze-until behavior)
- `botMode: "off" | "suggest" | "auto"` — controls the AI agent's reply behavior in this thread
- `draft` — for `suggest` mode: the bot's pending draft reply (shown to operator before sending)

`lib/server/conversations-service.ts::upsertConversationForMessage(message)` is the single write path — called by all three inbound message webhooks (Twilio SMS inbound, Twilio WhatsApp inbound, Meta webhook) immediately after writing the individual message subcollection doc. It does a Firestore merge-write so fields not in the new message (like `channelsSeen`) are not overwritten.

### Thread view

`/sa/[id]/conversations/[contactId]` renders the unified thread: all `messages`, `whatsappMessages`, and `metaMessages` subcollections merged and sorted chronologically. The channel badge on each bubble indicates which channel it came through. The composer has a channel-picker that shows only channels in `channelsSeen` (plus channels the sub-account has configured). Sending routes to the appropriate `/api/comms/sms/send`, `/api/comms/whatsapp/send`, or `/api/comms/meta/send` endpoint.

### Bot modes

- `off` — operator replies manually; no AI involvement in this thread
- `suggest` — the AI generates a draft reply after each inbound, stored on `conversation.draft`. The operator reviews + edits + sends; or discards. The draft updates via onSnapshot so it appears in real-time as the LLM generates.
- `auto` — the AI sends replies automatically (same behavior as the existing SMS channel + WhatsApp channel AI auto-reply)

The `botMode` is per-conversation (per-contact), not per-channel. A contact who texted once and DM'd once gets one `botMode`. The operator toggles it from the thread header.

## Territory Scoping

Optional collaborator-level data isolation. Enabled per-sub-account via `SubAccountDoc.territoryScopingEnabled: true`.

### How it works

When `territoryScopingEnabled` is on:
1. Territories are defined at `subAccounts/{id}/territories/{territoryId}` (name, color, assigned member UIDs).
2. Contacts, deals, tasks, events, and quotes can optionally carry a `territoryId` field.
3. When a `subAccountCollaborator` member loads a list view (contacts list, pipeline, task list, calendar, quotes), the server injects a `where("territoryId", "==", memberTerritoryId)` clause into the Firestore query if their membership doc has a `territoryId` assignment.
4. Sub-account admins (and the agency owner) always see all records — no territory filter applied.

This is enforced server-side, not in Firestore rules — the rules continue to check sub-account membership; the territory filter is a query-level restriction in each list API route and Firestore listener. A collaborator accessing a specific contact by ID (e.g. via a direct URL) still loads the contact — territory scoping affects list views only.

### Composite indexes

`firestore.indexes.json` includes composite indexes for `(subAccountId, territoryId)` on `contacts`, `deals`, `tasks`, `events`, and `quotes`. These are required for the territory-filtered list queries. Run `firebase deploy --only firestore:rules,firestore:indexes` after enabling territory scoping.

### Setup

1. Agency owner enables `territoryScopingEnabled` on the sub-account (Settings → Advanced or via the Manage dialog).
2. Sub-account admin creates territories (Settings → Territories) and assigns them to collaborator members.
3. Admin assigns `territoryId` to contacts as needed (bulk-assign via the contacts list action menu or individual contact profile).

## GHL Import (removed)

The earlier connected GoHighLevel import — an OAuth handshake plus a website-transfer assessment, reached via a dedicated `/sa/[id]/import` wizard, `ghlImportConfig` on the sub-account doc, and `subAccounts/{id}/secrets/ghlImport` — was removed. It never reliably completed the connection in production and had drifted from its own documentation (the OAuth-based flow that shipped didn't match the Private-Integration-Token flow this section used to describe), so it was a dead end for operators rather than a working migration path.

**What replaced it:**
- **Business source** (Foundation setup, "Replace my existing site" mode) — every prior platform, GoHighLevel included, now uses the same generic flow: paste the public website/business-profile URL, AgentStack scrapes only verifiable facts into a Business Blueprint draft for review. No OAuth, no connected account.
- **Contacts** — bring data over as a CSV export from the source platform via the existing **Import CSV** action on `/sa/[id]/contacts`. This was always the generic, platform-agnostic import path; it's now the only one for migrating contact records.
- The generic bulk-import infrastructure (`lib/import/bulk-write.ts`, `lib/import/job-progress.ts`, `types/import.ts`, `subAccounts/{id}/importJobs/{jobId}`) is intentionally untouched — it backs the public API v1 bulk-import endpoint (`POST /api/sub-accounts/[id]/import/jobs/[jobId]/chunk`) and was never GHL-specific.

If a connected GoHighLevel import is rebuilt in the future, treat this as a fresh design rather than resurrecting the removed code — the OAuth app registration, token storage pattern (`subAccounts/{id}/secrets/{name}`, never inline on the parent doc), and QStash fan-out shape are all still sound references, but the removed implementation's OAuth flow was never verified working end-to-end.

## Affiliate Program

**AgentStack-variant only** — this feature activates when the deployment's `LANDING_VARIANT` environment variable is set to `"agentstack"`. Buyers who white-label AgentStack will not see the affiliate surfaces.

### Model

- **40% recurring commission** on every Stripe invoice paid by a referred subscriber, for as long as the subscriber stays active.
- **30-day cookie** — `lib/affiliate/ref-cookie.ts::setRefCookie()` writes a `agentstack_ref` cookie (30-day expiry) when a visitor arrives via a tracked affiliate link (`?ref=CODE`).
- **Last-click attribution** — if the same visitor arrives via two different affiliate links, the later click overwrites the cookie. At checkout, `lib/affiliate/session.ts::readRefFromSession()` reads the cookie and stamps it on the Stripe session metadata. The Stripe webhook (`/api/webhooks/stripe`) records the conversion at `referrals/{referralId}`.

### Data model

- `affiliates/{code}` — affiliate account. `code` is the short public referral code (7 chars, base62). `uid` is the affiliate's Firebase Auth UID (affiliates log in to AgentStack as regular users). `commissionPercent: 40`. `paypalEmail` for payouts (manual; no automated payout in v1).
- `clicks/{clickId}` — one doc per tracked link click. Used for analytics (clicks → conversions funnel).
- `referrals/{referralId}` — one doc per Stripe subscription conversion. `status: "pending" | "approved" | "paid"`. Commission is calculated from `invoice.amount_paid` at webhook time.

### Affiliate dashboard

Affiliates visit `/affiliate` (public-facing, magic-link auth via `lib/affiliate/magic-link.ts`) to see their dashboard: referral link, clicks, conversions, pending commission. Admin-facing affiliate management is at `/agency/affiliates` (agency-owner only).

### Setup contract

No new env vars beyond what's already required. The affiliate surfaces are gated by `LANDING_VARIANT === "agentstack"` — if that env var is absent or a different value, no affiliate routes, UI, or collections are active. `STRIPE_FOUNDERS_PRICE_ID` is an additional optional env var for the founders cohort pricing flow at checkout (separate from the standard Pro plan price).

## Additional Troubleshooting

- **Workflow runs stuck at "running"** — the QStash callback (`/api/workflows/step`) isn't reaching the app. Check that `QSTASH_URL` + signing keys are configured and `NEXT_PUBLIC_APP_URL` is publicly reachable. The run doc's `nodeResults[]` will show which node executed last.
- **Workflow `if_else` always takes the same branch** — the `ConditionGroup` is evaluating against stale contact data (Firestore doc read at execution time, not at trigger time). Ensure the contact doc was already updated before the workflow fires. Use `contact.tag.added` as the trigger instead of `contact.created` if the condition depends on a tag that's set during the same create-flow.
- **Community magic-link email not arriving** — Resend is not configured, or `EMAIL_FROM` isn't verified. Community magic-link emails use the same Resend path as quote emails. Check Resend logs.
- **Community `/c/[slug]` returns 404** — the group's `status` is still `"draft"`. Publish it from the sub-account's Community group settings.
- **Community member can access a paid group without a subscription** — the access check in `lib/community/gate.ts` reads `member.status` from the group membership row. If the Stripe webhook didn't update `member.status` (e.g. webhook not configured), the status remains default. Verify the Stripe webhook is delivering events to `/api/webhooks/stripe`.
- **Custom field values not appearing on contacts** — the field definition was created after the contacts were imported/created, so old contacts have no value yet. Values only appear after the contact is edited and the field is filled in. There is no backfill in v1.
- **Custom field `type: "dropdown"` shows no options** — `options[]` was left empty when the field was created. Edit the field definition to add options.
- **Conversations inbox shows "No conversations yet" despite SMS threads existing** — the `conversations/{contactId}` index wasn't written because the inbound SMS arrived before the Conversations feature was deployed (old messages didn't trigger `upsertConversationForMessage`). The index only updates on NEW inbound messages. A one-time backfill script can populate historical rows if needed.
- **Territory-filtered contacts list returns nothing for a collaborator** — their membership doc may not have a `territoryId` assigned, which causes the server to treat them as having no territory (returns empty). Check Settings → Members and assign a territory.
- **`STRIPE_FOUNDERS_PRICE_ID` not recognized** — this env var is only read by the founders-cohort checkout flow in `src/lib/stripe/checkout.ts`. If you don't have a founders cohort, leave it unset — the standard `STRIPE_PRO_PRICE_ID` flow is unaffected.

## The new-user standard: no guessing

Every surface a new agent can reach is built for someone who has never used
a CRM, has never edited DNS, and does not know what a "sub-account", "A2P",
"CNAME", or "blueprint" is. They are not stupid and they are not lazy — they
have simply never seen this before, and they are running a business while
they learn it. Guidance is not a nicety here; it is the product.

Apply this to any onboarding, setup, migration, or first-run surface.

**Never ask the user for something the app can find out.** If a value is
readable — their DNS records, who hosts their site, what their domain
resolves to, what is already in their profile — read it and show it. Asking
someone to "enter your MX records" when the server can look them up is
handing them a task they will get wrong.

**Never leave a screen without a next action.** Every state, including the
finished ones, ends in something to click. "There is nothing to do here" is a
dead end; say where to go and link to it. A completed state shows what was
saved, offers the next step, and offers a way to change it.

**Say what is missing by name.** "Locked", "incomplete", and "3 items left"
tell a first-timer nothing. Name the specific thing, say why it is blocked,
and link to where it is fixed.

**Never mark work complete that the user did not do.** Skipping is not doing.
Clicking Next is not doing. A false "you're done" is worse than no guidance,
because it removes the only signal that anything remains. Derive completion
from real state wherever possible; where it cannot be derived, record an
explicit, dated, attributed confirmation and label it as one.

**Order steps so a mistake is impossible, and enforce the order.** Where
doing things in the wrong sequence causes damage — changing nameservers
before copying MX records, cancelling an old platform before porting a phone
number — the dangerous step is *locked* until the protective one is
confirmed. A warning the user can click past is not enough.

**Absence of evidence is never evidence of success.** A check that cannot
confirm something returns "unknown" and asks; it never returns "fine". Show
the evidence so the user can judge it themselves.

**Label with the noun the user is looking at.** A sidebar item, a button, and
the screen it opens must agree. Mismatched labels teach users that the
interface cannot be trusted, and then they start guessing.

**Name the destination.** "Log into GoDaddy" beats "log into your DNS
provider"; "Open Website Studio" beats "continue". Where a third party is
involved, identify which one and link to it.

Reference implementations: `components/dashboard/dns-cutover-wizard.tsx`
(enforced ordering, read-don't-ask), `lib/site-health/migration-independence.ts`
(verified vs. attested completion), `components/dashboard/domain-connect.tsx`
(numbered steps that stay visible when locked, naming what is missing).

## AgentStack and customer businesses are separate entities

AgentStack is the SaaS platform — a CRM and business-management product for
real-estate businesses. Its customers are separate businesses that use it —
an individual agent's or brokerage's own real-estate sales website is one
such customer. A customer and the platform are not the same entity, are not
affiliated for legal purposes, and must never be blended in code, content,
tests, or documents. That includes naming a real customer in this file: the
rule is stated with generic examples on purpose.

This has gone wrong twice and both failures looked harmless in the diff:

**Customer identity shipped as platform content.** A Website Studio starter
preset carried a real customer's business name, positioning, tagline, bio,
and meta copy, and was offered to every subscriber in the template gallery —
including competing agents in the same market. Starters, templates, demo
data, and fixtures are platform content and must be generic. A customer's
site belongs in that customer's sub-account and nowhere else.

**Customer data in the vendor's test suite.** A live customer domain was used
across ten test files. Use reserved example domains (`.test`, `example.com`)
and invented business names. A real customer's domain in a fixture invites a
test that actually resolves it, and it embeds a commercial relationship in
the source tree.

Legal documents follow the same split, and the distinction is load-bearing:

- `/privacy`, `/terms`, `/licensing` are AGENTSTACK'S OWN policies, governing
  the SaaS. They name the AgentStack entity and are configured from
  `config/legal.ts`.
- A customer's website needs ITS OWN privacy policy and terms, naming that
  customer's entity. AgentStack's policies are the wrong document for a
  customer site — different controller, different data practices, different
  entity. The publish-readiness `privacyPolicyUrl` / `termsUrl` fields are
  the customer's URLs, never AgentStack's.

When writing anything user-facing, be explicit about which entity is meant.
"The company" is ambiguous here and gets it wrong.
