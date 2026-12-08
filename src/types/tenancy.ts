export type AgencyRole = "owner" | "staff";
export type SubAccountRole = "admin" | "collaborator";
export type SubAccountStatus = "active" | "archived";

import type { Timestamp, FieldValue } from "firebase/firestore";
import type { SubscriptionStatus, MemberStatus } from "./firebase";
import type { LaunchPriority, RealtorRole } from "./onboarding-answers";

export interface AgencyDoc {
  id: string;
  name: string;
  ownerUid: string;
  createdAt: Date;
  updatedAt: Date;
  // Billing lives at agency scope.
  stripeCustomerId: string | null;
  subscriptionStatus: SubscriptionStatus;
  subscriptionPriceId: string | null;
  /**
   * The Stripe Subscription object id (distinct from `subscriptionPriceId`,
   * which is just the base plan's price). Needed to add a subscription item
   * (an add-on) to an already-active subscription via the Subscription
   * Items API — see `lib/stripe/webhooks.ts` (stamped on checkout complete)
   * and `/api/sub-accounts/[id]/add-ons/purchase` (reads it to extend the
   * live subscription). Null until the agency's first paid checkout
   * completes.
   */
  subscriptionId?: string | null;
  /**
   * Optional URL of the agency's logo. When set, the dashboard sidebar +
   * browser tab title swap AgentStack's chevron mark + wordmark for the
   * agency's brand. The URL is rendered as <img src="…" />, so any public
   * https URL works (CDN, S3, the agency's own site). Null = AgentStack's
   * default mark.
   */
  logoUrl: string | null;
  /**
   * Public support / contact email for the agency. Surfaced on the custom
   * landing page ("Talk to us" CTAs, FAQ "email us" line, footer). Null
   * falls back to CUSTOM_BRAND.supportEmail from src/config/landing.ts.
   */
  supportEmail: string | null;
  /**
   * Agency's public domain — used in landing footer + canonical URL. No
   * scheme, no trailing slash (e.g. "leadmachine.com"). Null falls back to
   * CUSTOM_BRAND.primaryDomain.
   */
  primaryDomain: string | null;
  /**
   * Per-step onboarding walkthrough video URLs, keyed by the step ids in
   * lib/onboarding/steps.ts (`contacts`, `sms`, `form`, `automation`,
   * `pipeline`, `ai`). The agency owner pastes these under Agency → Settings
   * → Onboarding videos; the new-agent checklist renders a "Watch" button
   * per step that has a URL. Absent / null = no videos configured yet.
   */
  onboardingVideos?: import("../lib/onboarding/steps").OnboardingVideos | null;
  /**
   * Solo simplification gate. `undefined`/`false` (the default for
   * every new agency, including the one created at first signup) means the
   * agency is treated as a single-operator workspace: the Agency home,
   * sub-account switcher, and agency-level nav are hidden, and the owner is
   * routed straight into their one sub-account. Flips to `true`
   * automatically the moment a second sub-account is created (see
   * `POST /api/agency/sub-accounts`) — that's the "Team/Brokerage
   * intentionally introduced" moment the product spec calls for. Never
   * flips back to `false` automatically.
   */
  multiAccountModeEnabled?: boolean;
}

export interface SubAccountDoc {
  id: string;
  agencyId: string;
  /**
   * Sequential, human-readable identifier per agency. Assigned at creation
   * via a counter doc at agencies/{agencyId}/counters/subAccount, starting
   * at 1000 (so Main = 1000, next = 1001, ...). Doc IDs in URLs are still
   * Firestore auto-IDs; this number is a UI-only label.
   */
  accountNumber: number;
  name: string;
  slug: string;
  status: SubAccountStatus;
  timezone: string;
  createdByUid: string;
  createdAt: Date;
  updatedAt: Date;
  // Reserved for the upcoming Workflow Recipes feature. Populated null/empty in
  // v1; the per-sub-account credential UI lands when Workflows ships.
  twilioConfig: TwilioConfig | null;
  /**
   * Per-sub-account dedicated email sending domain (platform-managed model).
   * When `status === "verified"`, email sent on behalf of this sub-account
   * goes out from `emailFrom` on the tenant's own verified (sub)domain — all
   * through the agency's single shared Resend account/API key, varying only
   * the From address. Null (or any non-verified status) falls back to the
   * deployment-wide EMAIL_FROM shared sender, preserving v1 behavior.
   * Orthogonal to `replyToEmail`, which only sets the Reply-To header.
   */
  resendConfig: ResendConfig | null;
  /**
   * Per-sub-account Google Workspace (Gmail) email sending configuration.
   * Set via OAuth flow at `/api/sub-accounts/[id]/email/google-oauth` and
   * callback at `/api/email/google-oauth-callback`. Null/undefined = not
   * connected. When present with `status === "connected"`, email sent on
   * behalf of this sub-account goes from the stored senderEmail via Google
   * Workspace. Orthogonal to `resendConfig` — a sub-account can have both
   * configured, but only one is used for sending at a time (determined by
   * the order in `tenantFrom()` or per-send route logic).
   */
  googleWorkspaceConfig: GoogleWorkspaceConfig | null;
  /**
   * Agency-controlled gate for the dedicated email sending domain feature.
   * Only the agency owner can flip this (PATCH /api/agency/sub-accounts/[id]/
   * feature-gates). When `false`, sub-account admins CAN'T register or verify
   * a sending domain — the settings card shows a locked state, and the
   * POST/verify routes return 403. `tenantFrom()` also short-circuits on a
   * falsy gate, so sending falls back to the shared EMAIL_FROM even if a
   * verified resendConfig somehow persists. Defaults to `false` at creation
   * (explicit allowlist). May be undefined on docs created before the gate
   * shipped — read `=== true` so legacy docs stay locked.
   */
  emailDomainEnabledByAgency?: boolean;
  /**
   * Agency-controlled gate for the public API (slice 1-9 v1). Only the
   * agency owner can flip this (PATCH /api/agency/sub-accounts/[id]/
   * feature-gates). When `false` (or undefined on legacy docs): every
   * `/api/v1/*` request from this sub-account's keys returns 403
   * `api_access_disabled`, AND new keys / webhook subscriptions can't be
   * minted. Existing keys + subscriptions are PRESERVED — flipping the
   * gate back on resumes them instantly (vs the email gate which tears
   * down the verified Resend domain). Defaults to `false` at creation
   * (explicit allowlist). Read `=== true` so legacy docs stay locked.
   */
  apiAccessEnabledByAgency?: boolean;
  /**
   * Agency-controlled gate for bulk email broadcasts. When `false` (or
   * undefined on legacy docs): the broadcasts send route returns 403 and
   * the sidebar's Broadcasts entry renders as a disabled "Locked" item
   * the sub-account admin can't click. Defaults to `false` at creation
   * (explicit allowlist) so a tenant can't accidentally blast 25k emails
   * before the agency owner has signed off on the feature. Disabling does
   * NOT delete historical broadcast docs — re-enabling restores full
   * functionality immediately. Read `=== true` so legacy docs stay locked.
   */
  broadcastsEnabledByAgency?: boolean;
  /**
   * Agency-controlled gate for Quotes, Invoices and the Products catalog
   * (a Broker-package add-on). Off by default; while off the sidebar entries
   * are hidden and create routes 403. No tear-down — existing docs are kept.
   */
  quotesEnabledByAgency?: boolean;
  /**
   * Agency-controlled gate for outbound AI voice calling (operator-
   * initiated click-to-call). When `false` (or undefined on legacy docs)
   * the /api/comms/voice/call route returns 403 and the Voice settings'
   * Outbound subsection renders a "Locked by your agency" state. Gated
   * separately from inbound voice because outbound consumes Vapi minutes
   * proactively and carries compliance weight. No tear-down on disable —
   * the linked assistant/number are shared with inbound. Defaults to
   * `false` at creation (explicit allowlist). Read `=== true`.
   */
  outboundVoiceEnabledByAgency?: boolean;
  /**
   * Agency-controlled gate for the WhatsApp channel (Twilio-delivered).
   * Only the agency owner can flip this (PATCH /api/agency/sub-accounts/[id]/
   * feature-gates). When `false` (or undefined on legacy docs): the WhatsApp
   * AI channel can't be enabled (channels route 403s), the inbound WhatsApp
   * webhook ignores messages for this sub-account, and the channel settings
   * card renders a "Locked by your agency" state. No tear-down on disable —
   * the sub-account's Twilio creds + sender number are preserved (shared with
   * SMS), so re-enabling resumes instantly. Defaults to `false` at creation
   * (explicit allowlist). Read `=== true` so legacy docs stay locked.
   */
  whatsappEnabledByAgency?: boolean;
  /**
   * Agency-controlled gate for the preview Facebook Messenger + Instagram DM
   * unified-inbox channels (both ride one Meta connection, so they flip
   * together). Only the agency owner can flip this (PATCH
   * /api/agency/sub-accounts/[id]/feature-gates). When `false` (or undefined
   * on legacy docs — the default for every existing sub-account) the feature
   * is INERT and INVISIBLE: no Meta inbound webhook, send route, settings, or
   * channel badge surfaces anywhere. This gate is the master switch for a
   * feature that can't be fully self-tested without a connected Meta account,
   * so it ships off and an agency lights it up only for a sub-account that has
   * the Meta setup and opts into preview access. No tear-down on disable —
   * nothing is provisioned until the consumer slices land. Read `=== true` so
   * legacy docs stay locked. See the "Facebook + Instagram inbox" plan.
   */
  metaInboxEnabledByAgency?: boolean;
  /**
   * Agency-controlled gate for the website builder (gitpage.site). Only the
   * agency owner can flip this (PATCH /api/agency/sub-accounts/[id]/
   * feature-gates). When `false` (or undefined on legacy docs): the website
   * build route 403s and the Website sidebar entry renders a "Locked by your
   * agency" state. No tear-down on disable — the existing website config +
   * published site are preserved, so re-enabling resumes instantly. Builds
   * consume the agency's shared gitpage build quota (30/hour), which is why
   * it's agency-controlled. Defaults to `false` at creation (explicit
   * allowlist). Read `=== true` so legacy docs stay locked.
   */
  websiteEnabledByAgency?: boolean;
  /**
   * Agency-controlled gate for **Website Studio** — the AI-guided, premium-
   * template agent website builder (plus its bundled setup assists: A2P
   * guidance, chat-widget help, SEO, etc.). Sold as a paid add-on, so only
   * the agency owner can flip it on for a sub-account that has paid (PATCH
   * /api/agency/sub-accounts/[id]/feature-gates). When `false` (or undefined
   * on legacy docs): the Website Studio sidebar entry renders a "Locked by
   * your agency" state and the /agent-site routes 403. No tear-down on
   * disable — the site doc + published page are preserved, so re-enabling
   * resumes instantly. Defaults to `false` at creation; read `=== true`.
   */
  websiteStudioEnabledByAgency?: boolean;
  /**
   * Agency-controlled gate for the Social Planner (schedule + auto-publish
   * posts to the connected Facebook Page / Instagram Business via the shared
   * `metaConfig` connection). Only the agency owner can flip it (PATCH
   * /api/agency/sub-accounts/[id]/feature-gates). When `false` (or undefined
   * on legacy docs): the Social Planner sidebar entry renders a "Locked by
   * your agency" state, the connect/create/publish routes 403, and the whole
   * surface stays invisible. No tear-down on disable — scheduled posts +
   * the Meta connection are preserved, so re-enabling resumes instantly.
   * Defaults to `false` at creation (explicit allowlist). Read `=== true` so
   * legacy docs stay locked. Posting reuses the same Meta App Review-gated
   * connection as the inbox, plus the extra publish scopes requested at
   * connect time. See the "Social Planner v1" plan.
   */
  socialPlannerEnabledByAgency?: boolean;
  /**
   * Direct Mail add-on (fulfilled by Lob on the workspace's OWN Lob account).
   * Agency-owner-only gate. PILOT-GATED: while Direct Mail is pilot-only the
   * server also requires this sub-account to be on the deployment's pilot
   * allowlist (`DIRECT_MAIL_PILOT_SUB_ACCOUNT_IDS`) — see
   * `lib/direct-mail/gate.ts`. No tear-down on disable: campaigns, the
   * ledger, the suppression list, and the Lob connection are preserved.
   */
  directMailEnabledByAgency?: boolean;
  /** Market Meter geography chosen by the workspace owner (Prompt 67 Part C).
   *  Unset = default from the service area. See lib/market-meter/area.ts. */
  marketMeterArea?: { level: "zip" | "county" | "state" | "national"; code: string } | null;
  /** PUBLIC half of the workspace's Lob connection. Keys + webhook secrets
   *  live in `subAccounts/{id}/secrets/lob`. */
  directMailConfig?: import("./direct-mail").DirectMailConfig | null;
  /**
   * Agency-controlled gate for the Community + Courses feature (Skool-style
   * groups: feed + classroom + gamification, with magic-link members served at
   * the public `/c/[saId]/...` surface). Only the agency owner can flip it
   * (PATCH /api/agency/sub-accounts/[id]/feature-gates). When `false` (or
   * undefined on legacy docs): the Community sidebar entry renders a "Locked by
   * your agency" state AND every `/c/*` page + community API 404s/403s so a
   * disabled sub-account's groups are unreachable by direct URL. No tear-down on
   * disable — members, posts, and courses are preserved, so re-enabling resumes
   * instantly. Defaults to `false` at creation (explicit allowlist). Read
   * `=== true` so legacy docs stay locked. See "Community + Courses v1".
   */
  communityEnabledByAgency?: boolean;
  /**
   * Agency-controlled gate for the IDX Listings feature — a realtor's own
   * IDX Broker account synced into a branded public listings search + detail
   * page, with lead capture wired into Contacts. Only the agency owner can
   * flip it (PATCH /api/agency/sub-accounts/[id]/feature-gates). When `false`
   * (or undefined on legacy docs): the IDX Listings sidebar entry renders a
   * "Locked by your agency" state, the Settings credential section is locked,
   * and the sync job / public pages / inquire route all 403. No tear-down on
   * disable — `idxConfig` + synced `idxListings` are preserved, so re-enabling
   * resumes instantly. Defaults to `false` at creation. Read `=== true` so
   * legacy docs stay locked. See "IDX Listings (IDX Broker) v1".
   */
  idxEnabledByAgency?: boolean;
  /**
   * Per-feature "hide instead of lock" overrides for the sidebar-gated features
   * (Broadcasts, Website, Social Planner, Community, IDX Listings). They ONLY
   * take effect when the matching `*EnabledByAgency` gate is off. Default
   * behavior (field undefined / `false`) is the legacy one: a disabled feature
   * renders a greyed-out "Locked" sidebar entry so the tenant can see it exists
   * (an upsell hook). When set `true`, a disabled feature's sidebar entry is
   * omitted entirely so the sub-account never knows the feature exists — some
   * agency owners prefer this. No effect while the feature is enabled. Only the
   * agency owner can flip these (same PATCH route as the gates). Read `=== true`
   * so legacy docs keep the visible-Locked behavior.
   */
  broadcastsHiddenWhenDisabled?: boolean;
  websiteHiddenWhenDisabled?: boolean;
  socialPlannerHiddenWhenDisabled?: boolean;
  communityHiddenWhenDisabled?: boolean;
  idxHiddenWhenDisabled?: boolean;
  /**
   * Preview Facebook Messenger + Instagram DM connection. Null/undefined until the
   * sub-account admin connects a Page (only possible when
   * `metaInboxEnabledByAgency` is on). See {@link MetaConfig}.
   */
  metaConfig?: MetaConfig | null;
  /** Authorized external calendar connection. OAuth tokens live in the server-only secrets subcollection. */
  calendarConfig?: CalendarConnectionConfig | null;
  /** Unified "Google Profile" connection (profile, Gmail, Calendar, Business Profile). Public half only. */
  googleAccountConfig?: GoogleAccountConfig | null;
  bookingConfig: BookingConfig | null;
  sendWindow: SendWindow | null;
  /**
   * Generic booking-page URL surfaced via the {{bookingLink}} merge tag in
   * email + SMS templates. Calendly is the canonical case but any URL works
   * (Cal.com, TidyCal, SavvyCal, Stripe Payment Link, etc.). Null when the
   * sub-account hasn't set one — {{bookingLink}} resolves to empty string.
   */
  bookingLink: string | null;
  /**
   * Single source of truth for the Reply-To header on every email AgentStack
   * sends on behalf of this sub-account — automation lead-step emails AND
   * manual contact-profile sends. Null falls back to no Reply-To (current
   * default behavior). One address per sub-account by design — keeps
   * replies from one client landing consistently in one inbox regardless
   * of which teammate triggered the send.
   */
  replyToEmail: string | null;
  /**
   * Sub-account-level kill switch for the automation engine. When true:
   *   - fireTriggers() returns early without creating any execution docs
   *   - in-flight executions short-circuit at their next step with
   *     skippedReason: "automation_disabled"
   * Reset to false to resume firing. Defaults to false on creation; the
   * "Pause all automations" toggle on the Automations page drives it.
   */
  automationsPaused: boolean;
  /**
   * Opts this sub-account into the Daily Briefing — a once-a-day email
   * summarizing new leads, tasks due/overdue, today's appointments, deals
   * won, and escalated AI conversations, sent to active admin members at
   * ~7am in `timezone`. Undefined/false = off (default at creation).
   * Self-serve toggle (any admin, not agency-gated) since it costs the
   * agency nothing beyond one Resend send/day and reads no third-party
   * credential. See `lib/briefing/`.
   */
  dailyBriefingEnabled?: boolean;
  /**
   * Local calendar date (`YYYY-MM-DD` in `timezone`) the briefing last sent
   * on — the dedup guard for the hourly sweep so a sub-account only gets one
   * email per local day even though the cron checks every sub-account every
   * hour looking for whoever's local clock just hit 7am. Null/undefined =
   * never sent.
   */
  lastBriefingSentDate?: string | null;
  /**
   * ISO timestamp the Weekly Digest last sent — the dedup guard for the
   * weekly cron (a fixed UTC time, once a week, unlike the daily briefing's
   * per-timezone hourly sweep) so a re-run of the same week's cron tick
   * never double-sends. Null/undefined = never sent. Reuses
   * `dailyBriefingEnabled` as its opt-in toggle — no separate settings UI.
   * See `lib/digest/`.
   */
  lastDigestSentAt?: string | null;
  /**
   * Primary point of contact at the client this sub-account belongs to —
   * the person the agency speaks to about this workspace. All fields
   * optional. Sub-accounts used for internal teams (not external clients)
   * can leave this null entirely. Surfaced on the sub-account dashboard
   * as a slim header strip and edited from Settings.
   */
  accountContact: AccountContact | null;
  /**
   * Per-sub-account payment collection link (see `PaymentPortalConfig`) —
   * powers the Pay CTA on invoices, paid booking-page deposits, and paid
   * community group/course purchases. Optional: legacy/undefined docs
   * read as "no portal connected," same as every other optional
   * feature-config field in this doc.
   */
  paymentPortalConfig?: PaymentPortalConfig | null;
  /**
   * The Placid.app template id the operator designed once in Placid's own
   * editor for this brand (listing photo + price + beds/baths layers). Not a
   * secret — Placid auth lives in the agency-level PLACID_API_TOKEN env var;
   * this is just which template to fill. Null until the operator sets one.
   */
  placidTemplateId?: string | null;
  /**
   * Google review-request config (SMS / WhatsApp "leave us a review" sends
   * after payment or on demand). Optional — legacy/undefined reads as off.
   */
  googleReviewConfig?: GoogleReviewConfig | null;
  /**
   * Public https URL of this sub-account's brand logo. Renders on
   * quote/invoice emails, public /q/[token] pages, and PDFs — the
   * external surfaces this client's customers see. Distinct from
   * agency.logoUrl (which is internal CRM chrome). Null = no logo, the
   * sub-account name shows alone.
   */
  logoUrl: string | null;
  /** Accent used by lead-facing forms, funnels, and confirmation states. */
  accentColor?: string | null;
  /** Optional lead-facing favicon URL. */
  faviconUrl?: string | null;
  /**
   * Opt-in territory scoping. When true, collaborators only see deals
   * and contacts whose `territoryId` is in their `assignedTerritoryIds`.
   * Admins and the agency owner are unaffected. When false (the
   * default), territory data is preserved but ignored — the UI hides
   * every territory chip / column / picker, and rules short-circuit to
   * the existing per-sub-account access check. Strictly additive.
   * May be undefined on docs created before the feature shipped — read
   * `=== true` so the missing-field path stays off.
   */
  territoryScopingEnabled?: boolean;
  territoryScopingEnabledAt?: Date | null;
  territoryScopingEnabledByUid?: string | null;
  /**
   * Optional per-sub-account overrides for the deal pipeline's stage labels +
   * order. ONLY label/order are editable; ids + won/lost terminals always come
   * from the canonical {@link PipelineStage} set, so this is a pure display
   * layer. Absent/undefined (the default for every existing sub-account) →
   * the canonical stages render unchanged. Set via PATCH
   * /api/sub-accounts/[id]/pipeline-stages (admin). See "Phase 2 (2A)".
   */
  pipelineStages?: import("./deals").PipelineStageOverride[];
  /**
   * Setup-checklist progress for this sub-account. Holds the ids of the
   * onboarding steps (see lib/onboarding/steps.ts) the operator has marked
   * done. Persisted so the checklist survives reloads and the dashboard can
   * force a new customer onto the /get-started checklist at login until every
   * step is complete. Absent/empty on a fresh sub-account.
   */
  onboardingStepsCompleted?: string[];
  /**
   * When the operator finished the first-run wizard (/get-started).
   *
   * This is a SEPARATE signal from `onboardingStepsCompleted` and it is what
   * gates the dashboard redirect. The two are not the same question:
   *
   *   - "Has the operator been walked through setup?"  → this field
   *   - "Is every checklist item done?"                → onboardingStepsCompleted
   *
   * Conflating them deadlocked the first-run flow. The dashboard used to
   * redirect until all NINE ids in ONBOARDING_STEP_IDS were present, but the
   * wizard only ever marks six of them (`contacts`, `sms`, and `booking` have
   * no wizard step), so the condition could never be satisfied — a user who
   * completed the entire wizard was bounced straight back to it, forever. The
   * /get-started page had a third, also-unsatisfiable definition: it looked
   * for the method keys "build"/"connect"/…, which the onboarding PATCH route
   * silently drops because they are not in ONBOARDING_STEP_IDS.
   *
   * Recording the wizard's completion explicitly keeps the checklist honest —
   * `contacts` / `sms` / `booking` stay genuinely outstanding and keep showing
   * as work to do — while letting someone who has been through the wizard
   * actually reach their dashboard. Absent = never finished the wizard.
   */
  onboardingWizardCompletedAt?: Date | null;
  /**
   * What the agent told first-run setup about their business — the answers to
   * "what kind of operation is this?" and "what do you want first?".
   *
   * The wizard collected both from day one and the PATCH route dropped them,
   * so setup could not adapt to anything it had just been told. Persisting
   * them lets later screens derive what to offer instead of showing every
   * feature to everyone, and lets the wizard resume where the agent left off
   * instead of restarting at screen one on a refresh.
   *
   * Absent is normal and permanent for anyone who closed the tab partway —
   * never treat a missing answer as an error or as an incomplete setup. It
   * only means nothing can be derived from it.
   */
  realtorRole?: RealtorRole | null;
  launchPriority?: LaunchPriority | null;
  /**
   * Step ids the operator explicitly chose to skip in the account-first
   * setup flow (components/dashboard/setup-modal.tsx) — "listings",
   * "social", "payments", "domain". A skip is a recorded, explicit choice,
   * distinct from a step nobody has gotten to yet: the setup flow never
   * re-locks a skipped step behind itself, and no surface treats a skip as
   * evidence the step is actually done. Absent/empty on a fresh sub-account.
   */
  setupSkippedSteps?: string[];
  /**
   * The custom domain the sub-account wants to front their published website
   * (e.g. "janedoe-homes.com"). Bare host, no scheme. Saved during the domain
   * setup step; the actual DNS + Vercel domain hookup is an ops step the
   * Connect Domain guide walks the operator through. Null = using the default
   * deployment URL.
   */
  customDomain?: string | null;
  /**
   * What the last DNS check actually found for `customDomain`, from
   * POST /api/sub-accounts/[id]/domain/verify.
   *
   *   live             — points at this deployment; the site is reachable
   *   points_elsewhere — resolves, but somewhere that isn't us
   *   no_records       — no A or CNAME yet (or DNS hasn't propagated)
   *   unknown          — we could not determine it, and say so
   *
   * "unknown" is a first-class outcome on purpose. The DNS step used to tell
   * agents their domain "already points where it should" based only on which
   * host they'd picked from a dropdown, which confirmed broken setups as
   * correct. A check that cannot confirm something must not report success.
   *
   * Absent = never checked. Not the same as failing.
   */
  customDomainState?:
    | "live"
    | "points_elsewhere"
    | "no_records"
    | "unknown"
    | null;
  /** When the check above last ran. Absent = never. */
  customDomainCheckedAt?: Date | null;
  /**
   * IDX Broker connection for the realtor's own MLS listings. Holds the
   * Platinum API access key (server-only, stored like `twilioConfig.authToken`)
   * + the approved MLS id it searches. Null until connected; preserved (not
   * torn down) when the agency `idxEnabledByAgency` gate is disabled. See
   * "IDX Listings (IDX Broker) v1".
   */
  idxConfig?: IdxConfig | null;
  /**
   * Provider-neutral listing sources for this sub-account. Each source owns
   * how listings enter AgentStack; source-specific credentials stay in the
   * existing server-only secrets model rather than this member-readable doc.
   * Undefined/empty preserves the legacy IDX-only behavior until the tenant
   * configures additional sources.
   */
  listingSources?: ListingSourceConfig[];
  /**
   * RPR (Realtors Property Resource) MLS-SSO board code, e.g. "ctconnm-n"
   * for SmartMLS/connectMLS in Connecticut. Powers the "View on RPR" link's
   * entry-point URL (`narrpr.com/home?cbcode={rprOrgId}`) — a fixed, public
   * per-MLS-board constant baked into RPR's own URLs, not a credential, so
   * it's safe on this member-readable document (unlike `idxConfig.accessKey`
   * or the other secrets that moved to `subAccounts/{id}/secrets/*`). Null
   * until the operator sets it. RPR's API is off-limits for third-party
   * data extraction — this is an SSO entry-point link only. See "RPR deep
   * link" in CLAUDE.md.
   */
  rprOrgId?: string | null;
  /**
   * What this client pays the agency each month — manual figure, not derived
   * from anything else. AgentStack's own Stripe billing is the agency's
   * subscription to AgentStack, not a "bill my client" flow (that's the
   * planned Stripe Connect v2 upgrade under Products + Invoices — not built),
   * so there is no live source for this; the operator types it in on the
   * sub-account's "Ad Spend & Billing" page. Sits next to `adAccounts` (see
   * `src/types/ad-accounts.ts`) so a client's revenue and ad-spend cost are
   * visible together. Integer cents. Null/undefined = not set.
   */
  monthlyRetainerCents?: number | null;
  /** ISO 4217. Defaults to "USD". Only meaningful when `monthlyRetainerCents` is set. */
  monthlyRetainerCurrency?: string | null;
  monthlyRetainerUpdatedAt?: Timestamp | FieldValue | null;
  /**
   * Guided A2P 10DLC setup state for this sub-account's texting number. Holds
   * the business details, use-case summary, sample copy, and current
   * carrier-review status so operators can finish setup over multiple
   * sessions.
   */
  a2pRegistration?: A2pRegistration | null;
  /**
   * Lifecycle setup-email state for the day 0 / 1 / 3 / 7 onboarding
   * sequence. Used to ensure each cadence sends once at most, track which
   * Method step the email pointed at, and stop the sequence once onboarding
   * is complete.
   */
  onboardingLifecycleEmails?: OnboardingLifecycleEmails | null;
}

export type ListingSourceProvider = "idx" | "wordpress" | "manual" | "cms";
export type ListingSourceMode = "read_only" | "managed" | "publish";

export interface ListingSourceConfig {
  id: string;
  provider: ListingSourceProvider;
  mode: ListingSourceMode;
  enabled: boolean;
  /** Human-readable label chosen by the sub-account. */
  name: string;
  /** Provider-specific connection reference; credentials never belong here. */
  connectionId?: string | null;
  /** Provider-specific mapping/configuration, intentionally schema-light for extensibility. */
  mapping?: Record<string, string> | null;
  /** External collection/type identifier, such as a CMS post type. */
  collectionType?: string | null;
  /** Public source URL when the provider exposes one. */
  publicUrl?: string | null;
  createdAt?: Timestamp | FieldValue | null;
  updatedAt?: Timestamp | FieldValue | null;
}

export interface IdxConfig {
  enabled: boolean;
  /**
   * @deprecated Never write this. The access key lives in the server-only
   * secrets subcollection — `subAccounts/{id}/secrets/idx` — reached through
   * `lib/comms/sub-account-secrets.ts::loadIdxSecrets()`. Retained only so that
   * loader can lazily migrate pre-existing connections; the migration deletes
   * it from this document on first read.
   */
  accessKey?: string;
  /**
   * True once an access key has been stored. Public marker, safe on this
   * member-readable document — it replaces the old "is `accessKey` present?"
   * test, which stops working once the key moves out of here.
   */
  connected?: boolean;
  /** Which of the account's approved MLSs to search. Null until the operator picks one. */
  mlsId: string | null;
  /** "Listings provided by <MLS name>" attribution line shown on public pages. */
  displayName: string | null;
  /**
   * The connected IDX Broker account's own id, as `/clients/accountinfo`
   * reports it. Shown in Settings so the operator can self-verify this key
   * belongs to the account they expect — the app has no way to know which
   * account is "correct" for a given customer, so it surfaces the evidence
   * instead of guessing.
   */
  accountId?: string | null;
  /** The MLS-issued agent id discovered from `/clients/agents`, used to narrow the Featured request to one agent's listings. Null until unambiguously discovered (more than one agent on the account leaves this null). */
  agentMlsId?: string | null;
  lastSyncAt: Timestamp | FieldValue | null;
  lastSyncStatus: "idle" | "syncing" | "success" | "empty" | "failed";
  lastSyncError: string | null;
  listingCount: number;
  /** Per-source listing counts from the last sync — see `lib/idx/sync.ts`. */
  lastSyncSources?: {
    featured: number;
    agentFiltered: number;
    savedLink: number;
    supplemental: number;
  } | null;
  /** Non-fatal issues from the last sync (a source that errored, no saved link found, etc) — shown alongside the source breakdown instead of a single generic message. */
  lastSyncWarnings?: string[] | null;
  /**
   * Opt-in. When true, a sync that finds a listing genuinely new to this
   * workspace's inventory (lib/idx/sync.ts) auto-creates a DRAFT campaign
   * brief for it — never approved, never published; the operator still
   * reviews and approves every channel exactly as if they'd created it by
   * hand. Default false/undefined — an operator who hasn't opted in should
   * never see a draft appear they didn't ask for.
   */
  autoDraftOnNewListing?: boolean;
}

export type A2pCarrierStatus =
  | "not_started"
  | "draft"
  | "submitted"
  | "in_review"
  | "approved"
  | "rejected";

export interface A2pRegistration {
  status: A2pCarrierStatus;
  businessLegalName: string;
  businessType: string;
  supportEmail: string;
  supportPhone: string;
  websiteUrl: string;
  useCaseSummary: string;
  sampleMessages: string[];
  emailUpdates: boolean;
  updateEmail: string | null;
  lastStatusNote: string | null;
  lastStatusChangedAt: Timestamp | FieldValue | null;
  submittedAt: Timestamp | FieldValue | null;
  approvedAt: Timestamp | FieldValue | null;
  rejectedAt: Timestamp | FieldValue | null;
  // ── Wizard fields (phase 1–2). All optional so older registrations read. ──
  /** Last step the operator was on, for save-and-resume (1–5). */
  wizardStep?: number;
  entityType?: string;
  /** Public markers only — the EIN itself lives in secrets/a2p. */
  einSet?: boolean;
  einLast4?: string | null;
  street?: string;
  city?: string;
  state?: string;
  zip?: string;
  repFirstName?: string;
  repLastName?: string;
  repEmail?: string;
  repPhone?: string;
  /** Uploaded EIN letter (CP-575 / 147C), stored in private Storage. */
  einDocument?: { name: string; path: string; contentType: string; size: number } | null;
  useCase?: string;
  optInMethod?: string;
  optInDescription?: string;
  optInEvidenceUrl?: string;
  privacyUrl?: string;
  termsUrl?: string;
  privacyUrlOk?: boolean | null;
  termsUrlOk?: boolean | null;
  privacyMentionsMobile?: boolean | null;
  urlsCheckedAt?: Timestamp | FieldValue | null;
}

export type OnboardingLifecycleCadenceId =
  | "day0"
  | "day1"
  | "day3"
  | "day7";

export interface OnboardingLifecycleEmails {
  queuedAt?: Timestamp | FieldValue | null;
  queueLockedAt?: number | null;
  lastQueueAttemptAt?: Timestamp | FieldValue | null;
  completedAt?: Timestamp | FieldValue | null;
  day0SentAt?: Timestamp | FieldValue | null;
  day0MessageId?: string | null;
  day0RecipientEmail?: string | null;
  day0StepId?: string | null;
  day1SentAt?: Timestamp | FieldValue | null;
  day1MessageId?: string | null;
  day1RecipientEmail?: string | null;
  day1StepId?: string | null;
  day3SentAt?: Timestamp | FieldValue | null;
  day3MessageId?: string | null;
  day3RecipientEmail?: string | null;
  day3StepId?: string | null;
  day7SentAt?: Timestamp | FieldValue | null;
  day7MessageId?: string | null;
  day7RecipientEmail?: string | null;
  day7StepId?: string | null;
}

export interface AccountContact {
  name: string | null;
  email: string | null;
  phone: string | null;
}

export interface TwilioConfig {
  /**
   * Master toggle for the dedicated-SMS feature on this sub-account. When
   * true, outbound + inbound SMS use the credentials below and the contact
   * profile renders the Messages tab + chat thread. When false (or this
   * config is null), workspace SMS sends fail closed until a customer-owned
   * Twilio account and sender are configured.
   */
  enabled: boolean;
  accountSid: string;
  /**
   * DEPRECATED on the stored doc — the token lives server-only at
   * `subAccounts/{id}/secrets/twilio`. Present only in memory after
   * `hydrateTwilioConfig()`, or on legacy docs not yet migrated.
   */
  authToken?: string;
  /** Public marker: a token is saved in the secrets store. */
  authTokenSet?: boolean;
  /** E.164 (e.g. "+15551234567"). The number this sub-account sends from. */
  fromNumber: string;
  /**
   * E.164 WhatsApp sender number for this sub-account (the number registered
   * to their Twilio WhatsApp sender / WABA), WITHOUT the `whatsapp:` prefix —
   * the Twilio wrapper adds it at send time. WhatsApp reuses the SMS creds
   * (`accountSid` + `authToken`) above; only the sending number differs.
   * Null/empty = WhatsApp not configured for this sub-account. In sandbox
   * mode this is Twilio's shared sandbox number.
   */
  whatsappFromNumber?: string | null;
  /**
   * True when `whatsappFromNumber` points at Twilio's shared WhatsApp
   * Sandbox (for testing before the WABA sender is approved) rather than a
   * production sender. Surfaced in the UI so operators know inbound only
   * works for numbers that have joined the sandbox via the join code.
   */
  whatsappSandbox?: boolean;
  /**
   * True once we've set the inbound webhook for the WhatsApp sender to point
   * at /api/webhooks/twilio/whatsapp/inbound. False/undefined if auto-config
   * failed or wasn't attempted (operator configures manually in Twilio).
   */
  whatsappInboundWebhookConfigured?: boolean;
  /**
   * True once we've called Twilio's IncomingPhoneNumbers API and set the
   * inbound smsUrl for `fromNumber` to point at our /api/webhooks/twilio/inbound
   * endpoint. False if auto-config failed (operator must configure manually).
   */
  inboundWebhookConfigured: boolean;
  /** Last time we successfully called Twilio's /Accounts/{sid} with the saved creds. */
  lastValidatedAt: Date | null;
  /**
   * Reserved for future use — a per-sub-account secret used to extra-verify
   * inbound webhooks beyond Twilio's signature. Null in v1; we rely on
   * Twilio's standard signature verification with `authToken`.
   */
  inboundWebhookSecret: string | null;
}

/**
 * Preview Meta (Facebook Messenger + Instagram DM) connection for one sub-account.
 * Null/undefined = not connected. Populated by the OAuth callback
 * (/api/oauth/meta/callback) after the sub-account admin connects a
 * Facebook Page; both Messenger and IG DM ride this single connection. Gated by
 * the agency `metaInboxEnabledByAgency` flag — nothing here is read or written
 * unless that gate is on. Strictly additive; absent on every existing doc.
 */
export interface MetaConfig {
  /** True once a Page has been connected + the webhook subscription attempted. */
  connected: boolean;
  /** Facebook Page id — the inbound webhook routes Messenger events by this. */
  pageId: string;
  /** Page display name, shown in the settings card. */
  pageName: string;
  /**
   * @deprecated Never write this. The token lives in the server-only secrets
   * subcollection — `subAccounts/{id}/secrets/meta` — reached through
   * `lib/comms/sub-account-secrets.ts::loadMetaSecrets()`.
   *
   * This document is readable by every active member down to `collaborator`,
   * and Firestore has no field-level read rules, so a token stored here is
   * readable by anyone who can read the document at all. The field is retained
   * only so `loadMetaSecrets()` can lazily migrate connections made before the
   * move; that migration deletes it from this document on first read.
   */
  pageAccessToken?: string;
  /** Linked Instagram business account id — inbound IG events route by this. Null if the Page has no IG account. */
  instagramBusinessAccountId: string | null;
  /** Linked IG @handle, shown in the settings card. Null when no IG account. */
  instagramUsername: string | null;
  /**
   * What the currently-stored Page token can actually do, derived from the
   * permissions Meta GRANTED at connect time (via /me/permissions) intersected
   * with the agency gates that were on. This is the single source of truth that
   * keeps the inbox and Social Planner from disagreeing about one shared
   * connection:
   *   - `inbox`   — true when the inbox gate is on AND `pages_messaging` was
   *                 granted (Messenger/IG DM send+receive).
   *   - `publish` — true when the Social gate is on AND `pages_manage_posts`
   *                 was granted (Social Planner posting).
   * Optional so legacy connections (made before capability tracking) read as
   * undefined; helpers treat missing `inbox` as true (back-compat — the inbox
   * worked) and missing `publish` as false (must reconnect via the unified
   * card to gain posting). Reconnecting always refreshes this.
   */
  capabilities?: { inbox: boolean; publish: boolean };
  /**
   * The permissions Meta reported GRANTED at connect time, limited to the ones
   * we asked for — shown to the admin so they see exactly what was approved.
   */
  grantedScopes?: string[];
  /** Permissions we asked for that the admin did not grant. */
  declinedScopes?: string[];
  connectedByUid: string | null;
  connectedAt: Timestamp | FieldValue | null;
  /**
   * Set by the weekly auto-refresh job (`lib/comms/meta-refresh.ts`) when it
   * can't renew the stored token (revoked, Page removed, or a legacy
   * connection made before the token-refresh feature existed and so has no
   * stored user token to refresh from). The settings card surfaces this as an
   * explicit "needs reconnect" state rather than letting sends fail silently.
   * Cleared automatically the next time the admin reconnects.
   */
  needsReconnect?: boolean;
  /** Last time the auto-refresh job successfully renewed this connection's token. */
  tokenRefreshedAt?: Timestamp | FieldValue | null;
}

/**
 * Per-sub-account payment collection link. Provider-agnostic by design —
 * the operator pastes a link to whatever payment portal they already use
 * (PayPal.me, Venmo, Square, Cash App, a Stripe Payment Link, a bank's own
 * pay page, anything that resolves to a page a customer can pay on) rather
 * than the app integrating with one specific provider. We never parse or
 * template an amount into the URL — every provider formats that
 * differently and some don't support it at all — so the link is always
 * shown as-is, with the amount stated in the surrounding text instead.
 */
export interface PaymentPortalConfig {
  /** The operator's payment portal URL, shown verbatim wherever a payment CTA renders. */
  url: string;
  /** Optional label for the CTA/button, e.g. "Pay via Venmo". Falls back to a generic "Pay now" when unset. */
  label?: string | null;
  connectedAt: Date;
}

/**
 * Per-sub-account Google review-request configuration. The dispatcher
 * (`lib/reviews/request.ts`) sends a "leave us a review" message after a
 * quote/invoice is marked paid (when `triggerOnQuotePaid`) or on demand via the
 * contact-profile button.
 */
export interface GoogleReviewConfig {
  /** Gates the AUTO trigger. The manual button works whenever `reviewUrl` is set. */
  enabled: boolean;
  /** Google review link, e.g. https://g.page/r/<id>/review. */
  reviewUrl: string;
  /**
   * "sms" | "whatsapp_template" (approved template) | "whatsapp_manual"
   * (free-form WhatsApp, in-window only). Legacy docs may store "whatsapp" —
   * normalize via `normalizeReviewChannel`.
   */
  channel: "sms" | "whatsapp_template" | "whatsapp_manual";
  /** Free-form body (SMS + whatsapp_manual). Tags: {{firstName}} / {{businessName}} / {{reviewUrl}}. */
  messageTemplate: string;
  /** Id of an APPROVED whatsappTemplates doc — only for `whatsapp_template`. */
  whatsappTemplateId: string | null;
  /** Skip an AUTO re-ask if the contact was asked within this many days. */
  cooldownDays: number;
  triggerOnQuotePaid: boolean;
  /**
   * Auto-send when a Won deal is ticked "Completed" on the pipeline card.
   * Like `triggerOnQuotePaid`, only meaningful for SMS / WhatsApp Template
   * (WhatsApp Manual can't auto-send). Undefined on legacy docs → off.
   */
  triggerOnDealCompleted?: boolean;
  /**
   * Post-closing automation (deal reaches Closed (won)): "off" | "log_only" |
   * "live". Undefined reads as "log_only" — requests are created, delayed and
   * logged on the Review Requests page, but nothing sends. See lib/reviews/log.ts.
   */
  automationMode?: "off" | "log_only" | "live";
  /** Days after closing before the post-closing request goes out (default 3). */
  delayDaysAfterClosing?: number;
  updatedAt: Date;
}

export interface ResendConfig {
  /** Resend Domains-API UUID for this sub-account's dedicated sending domain. */
  domainId: string;
  /** The verified (sub)domain emails send from, e.g. "mail.acmeplumbing.com". */
  domainName: string;
  /** Full From header built on `domainName`, e.g. "Acme Plumbing <hello@mail.acmeplumbing.com>". */
  emailFrom: string;
  /**
   * Verification state from Resend. Only "verified" gates live sending; any
   * other value (or a null `resendConfig`) falls back to the shared EMAIL_FROM.
   */
  status: "pending" | "verified" | "failed";
  /** Last time we successfully polled Resend and confirmed the domain status. */
  lastValidatedAt: Date | null;
}

/**
 * Per-sub-account Google Workspace (Gmail) email sending configuration.
 * Set via OAuth flow at `/api/sub-accounts/[id]/email/google-oauth` and
 * callback at `/api/email/google-oauth-callback`. Null/undefined = not
 * connected. When status === "connected", outbound email sent on behalf of
 * this sub-account goes from the stored senderEmail via Google Workspace.
 */
export interface GoogleWorkspaceConfig {
  /** Always "connected" when this config exists (status is implicit in presence). */
  status: "connected";
  /** Email address this sub-account sends from (e.g. "noreply@company.com"). */
  senderEmail: string;
  /** Display name for the From header (e.g. "Company Support"). */
  senderName: string;
  /**
   * @deprecated MOVED. OAuth tokens are no longer stored on this document.
   *
   * `subAccounts/{id}` is readable by every active member of the sub-account,
   * including collaborators, and Firestore has no field-level read rules — so
   * a refresh token stored here was readable by anyone who could read the
   * document at all. Tokens now live in the server-only secrets subcollection
   * at `subAccounts/{id}/secrets/googleWorkspace` (`allow read, write: if
   * false`), reached only via lib/comms/sub-account-secrets.ts.
   *
   * These three fields remain declared as OPTIONAL solely so the lazy
   * migration in `loadGoogleWorkspaceSecrets()` can read connections made
   * before the move. That migration deletes them from the parent document on
   * first read. Never write them, and never read them for sending — use
   * `resolveGoogleAccessToken(subAccountId)`.
   */
  accessToken?: string;
  /** @deprecated See `accessToken` above. */
  refreshToken?: string | null;
  /** @deprecated See `accessToken` above. */
  expiresAt?: Date;
  /** When this configuration was first connected. */
  connectedAt: Date;
  /** UID of the sub-account admin who connected this. */
  connectedByUid: string;
}

export type CalendarProvider = "google" | "outlook";

export interface GoogleAccountConfig {
  status: "connected";
  email: string;
  name: string;
  picture: string | null;
  scopes: string[];
  gmail: boolean;
  calendar: boolean;
  connectedAt: Date | Timestamp | FieldValue;
  connectedByUid: string;
}

export interface CalendarConnectionConfig {
  provider: CalendarProvider;
  status: "connected";
  email: string;
  displayName: string | null;
  connectedAt: Date | Timestamp | FieldValue;
  connectedByUid: string;
}

export interface BookingConfig {
  defaultPageSlug: string;
  types: Array<{ slug: string; label: string; durationMinutes: number }>;
}

export interface SendWindow {
  startHour: number;
  endHour: number;
  timezone: string;
}

export interface AgencyMemberDoc {
  uid: string;
  agencyId: string;
  role: AgencyRole;
  status: MemberStatus;
  email: string;
  displayName: string;
  addedAt: Date;
  addedByUid: string;
}

export interface SubAccountMemberDoc {
  uid: string;
  subAccountId: string;
  agencyId: string;
  role: SubAccountRole;
  status: MemberStatus;
  email: string;
  displayName: string;
  addedAt: Date;
  addedByUid: string;
  /**
   * Territory ids this member can see deals/contacts for. Empty array
   * (or undefined on legacy rows) = no territory access. Ignored when
   * the member is admin OR the sub-account's `territoryScopingEnabled`
   * is not true.
   */
  assignedTerritoryIds?: string[];
}

export type TerritoryStatus = "active" | "archived";

/**
 * Reserved id for the auto-seeded "Global" territory every sub-account
 * gets when territory scoping is first enabled. Contacts and members
 * default to Global, so flipping scoping on doesn't blank anyone's
 * pipeline — admins then carve out real territories and move reps off
 * Global. Fixed id (not an auto-id) so every default path can reference
 * it without a lookup. Per-sub-account (lives at
 * subAccounts/{saId}/territories/global).
 */
export const GLOBAL_TERRITORY_ID = "global";

/**
 * Sub-account-scoped territory / region / state used by the opt-in
 * territory-scoping feature. Lives at
 *   subAccounts/{saId}/territories/{territoryId}
 * Admin-managed via /api/sub-accounts/[id]/territories/*.
 */
export interface TerritoryDoc {
  id: string;
  subAccountId: string;
  agencyId: string;
  /** Display name, 1–60 chars, unique per sub-account (case-insensitive). */
  name: string;
  /** Optional short code, 1–12 chars (e.g. "CA", "DACH"). */
  code: string | null;
  status: TerritoryStatus;
  createdByUid: string;
  createdAt: Date;
  updatedAt: Date;
}

export interface InviteDocV2 {
  id: string;
  email: string;
  agencyId: string;
  subAccountId: string | null;
  subAccountRole: SubAccountRole | null;
  agencyRole: AgencyRole | null;
  invitedByUid: string;
  createdAt: Date;
  acceptedByUid: string | null;
  acceptedAt: Date | null;
  revokedAt: Date | null;
  /**
   * Territories to pre-assign when this collaborator accepts. Applied to
   * their `subAccountMembers/{uid}.assignedTerritoryIds` at signup. Empty
   * / absent → the new member defaults to Global. Only meaningful for
   * `subAccountRole === "collaborator"` while territory scoping is on;
   * ignored for admin invites (admins always see every territory).
   */
  assignedTerritoryIds?: string[];
}

export interface UserSubAccountMembership {
  subAccountId: string;
  agencyId: string;
  role: SubAccountRole;
  name: string;
  /**
   * Mirror of SubAccountDoc.accountNumber. May be undefined for sub-accounts
   * created before the numbering migration; UI should fall back gracefully.
   */
  accountNumber?: number;
  addedAt: Date;
}

export interface UserAgencyMembership {
  agencyId: string;
  role: AgencyRole;
  name: string;
}

export interface TenantScope {
  agencyId: string;
  subAccountId: string;
}
