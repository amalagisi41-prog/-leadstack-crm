"use client";

import { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { toast } from "sonner";
import dynamic from "next/dynamic";
import { CreditCard, Download } from "lucide-react";
import { useAuth } from "@/hooks/use-auth";
import { usePipelineStages } from "@/hooks/use-pipeline-stages";
import { useSubAccount } from "@/context/sub-account-context";
import { realRecords, sampleCount } from "@/lib/sample-data/counting";
import { getUserDoc } from "@/lib/firestore/users";
import { subscribeToContacts } from "@/lib/firestore/contacts";
import { subscribeToDeals } from "@/lib/firestore/deals";
import { serializeCsv, downloadCsv } from "@/lib/csv";
import { toDate } from "@/lib/format";
import { LANDING_VARIANT } from "@/config/landing";
import { SubAccountBrandingSection } from "@/components/settings/sub-account-branding-section";
import { SubAccountContactSection } from "@/components/settings/sub-account-contact-section";
import { SubAccountMembersSection } from "@/components/settings/sub-account-members-section";
import { SubAccountTerritoriesSection } from "@/components/settings/sub-account-territories-section";
import { SubAccountPipelineSection } from "@/components/settings/sub-account-pipeline-section";
import { ZackMemorySection } from "@/components/settings/zack-memory-section";
import { SubAccountIdxSection } from "@/components/settings/sub-account-idx-section";
import { SubAccountRprSection } from "@/components/settings/sub-account-rpr-section";
import { SubAccountMarketMeterSection } from "@/components/settings/sub-account-market-meter-section";
import { SubAccountAddOnsSection } from "@/components/settings/sub-account-add-ons-section";
import { SubAccountDirectMailSection } from "@/components/settings/sub-account-direct-mail-section";
import { SubAccountPaymentPortalSection } from "@/components/settings/sub-account-payment-portal-section";
import { SubAccountCalendarSyncSection } from "@/components/settings/sub-account-calendar-sync-section";
import { Button } from "@/components/ui/button";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import type { UserDoc, SubscriptionStatus } from "@/types";
import type { Contact } from "@/types/contacts";
import { getStage, type Deal } from "@/types/deals";

const PLAN_LABEL: Record<SubscriptionStatus, { label: string; tone: string }> =
  {
    active: {
      label: "Pro · Active",
      tone: "bg-emerald-500/10 text-emerald-700 dark:text-emerald-400",
    },
    trialing: {
      label: "Pro · Trial",
      tone: "bg-blue-500/10 text-blue-700 dark:text-blue-400",
    },
    past_due: {
      label: "Pro · Past due",
      tone: "bg-amber-500/10 text-amber-700 dark:text-amber-400",
    },
    canceled: {
      label: "Canceled",
      tone: "bg-rose-500/10 text-rose-700 dark:text-rose-400",
    },
    inactive: {
      label: "Free plan",
      tone: "bg-muted text-muted-foreground",
    },
  };

function SettingsSectionLoading() {
  return (
    <div
      className="rounded-2xl border bg-card p-5 text-sm text-muted-foreground"
      role="status"
      aria-live="polite"
    >
      Loading settings…
    </div>
  );
}

// Settings panels are split by tab. Radix mounts only the active tab, so
// messaging, API, and custom-field code is fetched when the user opens it.
const SubAccountCustomFieldsSection = dynamic(
  () => import("@/components/settings/sub-account-custom-fields-section").then((module) => module.SubAccountCustomFieldsSection),
  { loading: SettingsSectionLoading },
);
const SubAccountSmsSection = dynamic(
  () => import("@/components/settings/sub-account-sms-section").then((module) => module.SubAccountSmsSection),
  { loading: SettingsSectionLoading },
);
const SubAccountA2pSection = dynamic(
  () => import("@/components/settings/sub-account-a2p-section").then((module) => module.SubAccountA2pSection),
  { loading: SettingsSectionLoading },
);
const SubAccountMetaSection = dynamic(
  () => import("@/components/settings/sub-account-meta-section").then((module) => module.SubAccountMetaSection),
  { loading: SettingsSectionLoading },
);
const SubAccountEmailDomainSection = dynamic(
  () => import("@/components/settings/sub-account-email-domain-section").then((module) => module.SubAccountEmailDomainSection),
  { loading: SettingsSectionLoading },
);
const EmailSetupWizardDialog = dynamic(
  () => import("@/components/settings/email-setup-wizard-dialog").then((module) => module.EmailSetupWizardDialog),
  { loading: SettingsSectionLoading },
);
const SubAccountGoogleReviewSection = dynamic(
  () => import("@/components/settings/sub-account-google-review-section").then((module) => module.SubAccountGoogleReviewSection),
  { loading: SettingsSectionLoading },
);
const SubAccountDailyBriefingSection = dynamic(
  () => import("@/components/settings/sub-account-daily-briefing-section").then((module) => module.SubAccountDailyBriefingSection),
  { loading: SettingsSectionLoading },
);
const SubAccountApiKeysSection = dynamic(
  () => import("@/components/settings/sub-account-api-keys-section").then((module) => module.SubAccountApiKeysSection),
  { loading: SettingsSectionLoading },
);
const SubAccountApiRecipesSection = dynamic(
  () => import("@/components/settings/sub-account-api-recipes-section").then((module) => module.SubAccountApiRecipesSection),
  { loading: SettingsSectionLoading },
);
const SubAccountWebhooksSection = dynamic(
  () => import("@/components/settings/sub-account-webhooks-section").then((module) => module.SubAccountWebhooksSection),
  { loading: SettingsSectionLoading },
);

export default function SettingsPage() {
  const { user, role } = useAuth();
  const { subAccountId, agencyId, subAccount } = useSubAccount();
  const pipelineStages = usePipelineStages();
  const workspaceName = subAccount?.name ?? "this sub-account";
  const [profile, setProfile] = useState<UserDoc | null>(null);
  const [allContacts, setContacts] = useState<Contact[]>([]);
  const [allDeals, setDeals] = useState<Deal[]>([]);
  // Sample records are not the client's data: excluded from the export and
  // its counts, like every headline number (lib/sample-data/counting.ts).
  const contacts = useMemo(() => realRecords(allContacts), [allContacts]);
  const deals = useMemo(() => realRecords(allDeals), [allDeals]);
  const skippedSamples = sampleCount(allContacts) + sampleCount(allDeals);
  const [settingsTab, setSettingsTab] = useState("admin");
  const [emailSetupOpen, setEmailSetupOpen] = useState(false);

  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const emailOAuthStatus = params.get("email_oauth");
    const emailOAuthError = params.get("email_oauth_error");
    const calendarOAuthStatus = params.get("calendar_oauth");
    const calendarOAuthError = params.get("calendar_oauth_error");

    if (emailOAuthStatus === "success") {
      setSettingsTab("messaging");
      setEmailSetupOpen(true);
      toast.success("Google Workspace connected successfully!");
    } else if (emailOAuthError) {
      setSettingsTab("messaging");
      const errorMessages: Record<string, string> = {
        missing_params: "Missing OAuth parameters",
        invalid_state: "Invalid OAuth state",
        unauthorized: "You don't have permission to access this resource",
        token_exchange_failed: "Failed to exchange authorization code",
        userinfo_failed: "Failed to fetch user information",
        server_error: "Server error occurred",
      };
      const errorMsg = errorMessages[emailOAuthError] || emailOAuthError;
      toast.error(`Google email connection failed: ${errorMsg}`);
    }

    if (calendarOAuthStatus === "success") {
      setSettingsTab("admin");
      toast.success("Google Calendar connected successfully!");
    } else if (calendarOAuthError) {
      setSettingsTab("admin");
      const errorMessages: Record<string, string> = {
        access_denied: "Google access was not granted",
        missing_params: "Missing OAuth parameters",
        invalid_state: "Invalid OAuth state",
        unauthorized: "You don't have permission to access this resource",
        not_configured: "Google Calendar is not configured on this deployment",
        token_exchange_failed: "Failed to exchange authorization code",
        refresh_token_missing: "Google did not return a refresh token",
        userinfo_failed: "Failed to fetch Google account information",
        server_error: "Server error occurred",
      };
      const errorMsg = errorMessages[calendarOAuthError] || calendarOAuthError;
      toast.error(`Google Calendar connection failed: ${errorMsg}`);
    }

    if (emailOAuthStatus || emailOAuthError || calendarOAuthStatus || calendarOAuthError) {
      const url = new URL(window.location.href);
      for (const key of [
        "email_oauth",
        "email_oauth_error",
        "calendar_oauth",
        "calendar_oauth_error",
      ]) {
        url.searchParams.delete(key);
      }
      window.history.replaceState(null, "", url);
    }

    const requestedTab = params.get("tab");
    if (
      requestedTab &&
      ["admin", "messaging", "api", "custom-fields"].includes(requestedTab)
    ) {
      setSettingsTab(requestedTab);
    }

    if (params.get("email_setup") === "1") {
      setSettingsTab("messaging");
      setEmailSetupOpen(true);
      const url = new URL(window.location.href);
      url.searchParams.delete("email_setup");
      window.history.replaceState(null, "", url);
    }
  }, []);

  // Admin-tab deep links (#direct-mail, #zack-memory, #data-export) scroll to
  // their section once the tab has rendered.
  useEffect(() => {
    if (settingsTab !== "admin") return;
    const id = window.location.hash.slice(1);
    if (!["direct-mail", "zack-memory", "data-export", "workspace-members", "market-meter"].includes(id)) return;
    const frame = window.requestAnimationFrame(() =>
      document.getElementById(id)?.scrollIntoView({ block: "start" }),
    );
    return () => window.cancelAnimationFrame(frame);
  }, [settingsTab]);

  useEffect(() => {
    if (settingsTab !== "messaging") return;
    const hashTarget =
      window.location.hash === "#business-email"
        ? "business-email"
        : window.location.hash === "#google-reviews"
          ? "google-reviews"
          : window.location.hash === "#sms-connection"
            ? "sms-connection"
            : window.location.hash === "#meta-connection"
              ? "meta-connection"
              : null;
    if (!hashTarget) return;
    const frame = window.requestAnimationFrame(() => {
      document
        .getElementById(hashTarget)
        ?.scrollIntoView({ behavior: "auto", block: "start" });
    });
    return () => window.cancelAnimationFrame(frame);
  }, [settingsTab]);

  function changeSettingsTab(tab: string) {
    setSettingsTab(tab);
    const url = new URL(window.location.href);
    if (tab === "admin") url.searchParams.delete("tab");
    else url.searchParams.set("tab", tab);
    window.history.replaceState(null, "", url);
  }

  useEffect(() => {
    if (!user) return;
    getUserDoc(user.uid).then((d) => setProfile(d));
  }, [user]);

  useEffect(() => {
    if (!user || !agencyId) return;
    const unsub = subscribeToContacts({ agencyId, subAccountId }, setContacts);
    return () => unsub();
  }, [user, agencyId, subAccountId]);

  useEffect(() => {
    if (!user || !agencyId) return;
    const unsub = subscribeToDeals({ agencyId, subAccountId }, setDeals);
    return () => unsub();
  }, [user, agencyId, subAccountId]);

  const contactById = useMemo(
    () => new Map(contacts.map((contact) => [contact.id, contact])),
    [contacts]
  );

  function handleExportWorkspace() {
    if (contacts.length === 0 && deals.length === 0) {
      toast.error(
        skippedSamples
          ? "No contacts or deals to export yet — sample records aren't exported."
          : "No contacts or deals to export yet."
      );
      return;
    }

    const contactHeaders = [
      "name",
      "email",
      "phone",
      "company",
      "source",
      "tags",
      "pipelineStage",
      "createdAt",
    ];
    const contactRows = contacts.map((c) => ({
      name: c.name,
      email: c.email,
      phone: c.phone,
      company: c.company,
      source: c.source,
      tags: c.tags ?? [],
      pipelineStage: c.pipelineStage ?? "",
      createdAt: toDate(c.createdAt)?.toISOString() ?? "",
    }));

    const dealHeaders = [
      "title",
      "value",
      "currency",
      "stage",
      "priority",
      "contactName",
      "contactEmail",
      "territoryId",
      "lostReason",
      "createdAt",
      "updatedAt",
      "stageChangedAt",
    ];
    const dealRows = deals.map((deal) => {
      const contact = contactById.get(deal.contactId);
      return {
        title: deal.title,
        value: deal.value,
        currency: deal.currency,
        stage: getStage(deal.stageId, pipelineStages).label,
        priority: deal.priority,
        contactName: contact?.name ?? "",
        contactEmail: contact?.email ?? "",
        territoryId: deal.territoryId ?? "",
        lostReason: deal.lostReason ?? "",
        createdAt: toDate(deal.createdAt)?.toISOString() ?? "",
        updatedAt: toDate(deal.updatedAt)?.toISOString() ?? "",
        stageChangedAt: toDate(deal.stageChangedAt)?.toISOString() ?? "",
      };
    });

    const stamp = new Date().toISOString().slice(0, 10);
    if (contactRows.length > 0) {
      const contactsCsv = serializeCsv(contactHeaders, contactRows);
      downloadCsv(`agentstack-contacts-${stamp}.csv`, contactsCsv);
    }
    if (dealRows.length > 0) {
      const dealsCsv = serializeCsv(dealHeaders, dealRows);
      window.setTimeout(() => {
        downloadCsv(`agentstack-deals-${stamp}.csv`, dealsCsv);
      }, 150);
    }
    toast.success(
      `Exported ${contactRows.length} contact${contactRows.length === 1 ? "" : "s"} and ${dealRows.length} deal${dealRows.length === 1 ? "" : "s"}.${skippedSamples ? " Sample records were left out." : ""}`
    );
  }

  const plan = profile?.subscriptionStatus
    ? PLAN_LABEL[profile.subscriptionStatus]
    : PLAN_LABEL.inactive;

  return (
    <div className="mx-auto max-w-3xl space-y-6">
      <div>
        <h1 className="text-2xl font-bold tracking-tight">
          {workspaceName} · Workspace Settings
        </h1>
        <p className="text-muted-foreground text-sm">
          Workspace-level configuration for{" "}
          <strong className="text-foreground">{workspaceName}</strong>. For your
          personal profile / password, open{" "}
          <Link href="/me/settings" className="text-primary underline">
            Your account
          </Link>
          .
        </p>
        <div className="mt-4 flex flex-wrap items-center gap-3 rounded-xl border border-blue-200 bg-blue-50/60 p-4 text-sm dark:border-blue-900 dark:bg-blue-950/30">
          <div className="min-w-0 flex-1">
            <p className="font-semibold">Business email</p>
            <p className="text-muted-foreground">
              Choose where replies go and configure your sending domain.
            </p>
          </div>
          <Button
            onClick={() => setEmailSetupOpen(true)}
            className="bg-primary text-primary-foreground"
          >
            Open business email setup
          </Button>
        </div>
      </div>

      <Tabs value={settingsTab} onValueChange={changeSettingsTab}>
        <TabsList>
          <TabsTrigger value="admin">Admin</TabsTrigger>
          <TabsTrigger value="messaging">Messaging &amp; email</TabsTrigger>
          <TabsTrigger value="api">API</TabsTrigger>
          <TabsTrigger value="custom-fields">Custom Fields</TabsTrigger>
        </TabsList>

        {/* ---------- Admin: contact, branding, plan, members, territories,
            calendar, payments, data ---------- */}
        <TabsContent value="admin" className="mt-6 space-y-6">
          {/* The Admin tab is long; these jump links make the sections near
              the bottom (Direct Mail especially) reachable on a phone. */}
          <nav aria-label="On this page" className="bg-card flex flex-wrap gap-2 rounded-2xl border p-3 text-sm">
            <span className="text-muted-foreground w-full text-xs font-medium sm:w-auto sm:self-center">Jump to:</span>
            <a href="#zack-memory" className="hover:bg-muted rounded-full border px-3 py-1.5">Zack&apos;s memory</a>
            {/* Only list sections that exist here — no dead anchors. */}
            {subAccount?.directMailEnabledByAgency === true && role === "admin" && (
              <a href="#direct-mail" className="hover:bg-muted rounded-full border px-3 py-1.5">Direct Mail</a>
            )}
            {role === "admin" && (
              <a href="#market-meter" className="hover:bg-muted rounded-full border px-3 py-1.5">Market Meter</a>
            )}
            <a href="#data-export" className="hover:bg-muted rounded-full border px-3 py-1.5">Export data</a>
          </nav>
          {/* Account contact — the human at the client this sub-account belongs to. */}
          <SubAccountContactSection />

          {/* Branding — the client's logo, used on quote/invoice emails, public
              link pages, and PDFs. Independent of agency-level branding. */}
          <SubAccountBrandingSection />

          {/* What Zack remembers about this workspace — view, edit, delete. */}
          <ZackMemorySection />

          {/* Subscription — admin only, and only on the AgentStack-branded
              deployment. Buyer clones (LANDING_VARIANT === "custom") collect
              payment off-system and provision sub-accounts by invite, so this
              panel is hidden there. */}
          {role === "admin" && LANDING_VARIANT === "agentstack" && (
            <section className="bg-card rounded-2xl border p-5">
              <div className="mb-4 flex items-center gap-2">
                <span className="flex h-8 w-8 items-center justify-center rounded-lg bg-emerald-500/10 text-emerald-600 dark:text-emerald-400">
                  <CreditCard className="h-4 w-4" />
                </span>
                <div>
                  <h2 className="text-sm font-semibold">Subscription</h2>
                  <p className="text-muted-foreground text-xs">
                    This sub-account&apos;s plan with the agency. Defaults to
                    free; upgrade unlocks higher limits + premium features.
                  </p>
                </div>
              </div>

              <div className="bg-background flex flex-wrap items-center justify-between gap-3 rounded-lg border p-4">
                <div className="flex items-center gap-3">
                  <span
                    className={`rounded-full px-2.5 py-1 text-xs font-medium ${plan.tone}`}
                  >
                    {plan.label}
                  </span>
                  <span className="bg-muted text-muted-foreground inline-flex items-center rounded-full px-2 py-0.5 text-[10px] font-semibold tracking-wider uppercase">
                    Roadmap
                  </span>
                </div>
                <span
                  title="Per-sub-account billing is on the roadmap. Coming with the Stripe Connect upgrade."
                  className="cursor-not-allowed"
                >
                  <Button size="sm" disabled className="pointer-events-none">
                    See plans
                  </Button>
                </span>
              </div>
              <p className="text-muted-foreground mt-2 text-[11px]">
                Sub-account billing is on the roadmap — agencies will be able to
                set tiered plans (free / pro / etc.) and clients can upgrade
                from this card. Until then every sub-account is on the free
                plan.
              </p>
            </section>
          )}

          {/* Members — admins (and the agency owner) invite, promote, remove. */}
          <SubAccountMembersSection />

          {/* Territory Scoping — opt-in restriction pinning collaborators to
              the regions they cover. Off by default. */}
          <SubAccountTerritoriesSection />

          {/* Pipeline — rename + reorder deal stages (labels/order only;
              ids + won/lost terminals are fixed). */}
          <SubAccountPipelineSection />

          {/* Calendar connection — provider OAuth; booking ICS remains available separately. */}
          <SubAccountCalendarSyncSection />

          {/* Payments — a generic link to whatever payment portal the
              operator already uses (PayPal.me, Venmo, Square, a Stripe
              Payment Link, etc). Powers the Pay CTA on invoices, paid
              bookings, and paid community purchases. */}
          <SubAccountPaymentPortalSection />

          {/* IDX Listings — realtor MLS search powered by the sub-account's
              own IDX Broker account. Self-gates: renders a "Locked by your
              agency" state until idxEnabledByAgency is on. */}
          <SubAccountIdxSection />

          {/* RPR — public MLS-SSO board code that powers the "View on RPR"
              button on the property workspace. Not gated by an agency
              feature flag; the button self-locks until this is set. */}
          <SubAccountRprSection />

          <SubAccountMarketMeterSection />

          {/* Add-ons — this IS real billing (unlike the roadmap "Subscription"
              card above, which is about agencies billing their own clients).
              Extends the agency's live AgentStack subscription directly. */}
          <SubAccountAddOnsSection />
          <div id="direct-mail" className="scroll-mt-20">
            <SubAccountDirectMailSection />
          </div>

          {/* Data export */}
          <section id="data-export" className="bg-card scroll-mt-20 rounded-2xl border p-5">
            <div className="mb-4 flex items-center gap-2">
              <span className="flex h-8 w-8 items-center justify-center rounded-lg bg-blue-500/10 text-blue-600 dark:text-blue-400">
                <Download className="h-4 w-4" />
              </span>
              <div>
                <h2 className="text-sm font-semibold">Data</h2>
                <p className="text-muted-foreground text-xs">
                  Take your data with you, any time.
                </p>
              </div>
            </div>

            <div className="bg-background flex flex-wrap items-center justify-between gap-3 rounded-lg border p-4">
              <div>
                <p className="text-sm font-medium">Export workspace data</p>
                <p className="text-muted-foreground text-xs">
                  {contacts.length} contact{contacts.length === 1 ? "" : "s"} ·{" "}
                  {deals.length} deal{deals.length === 1 ? "" : "s"} · downloads
                  both CSV files in one click
                  {skippedSamples
                    ? ` · ${skippedSamples} sample record${skippedSamples === 1 ? "" : "s"} not included`
                    : ""}
                </p>
              </div>
              <Button
                variant="outline"
                size="sm"
                onClick={handleExportWorkspace}
                disabled={contacts.length === 0 && deals.length === 0}
              >
                <Download className="mr-1 h-3.5 w-3.5" />
                Export CSVs
              </Button>
            </div>
          </section>
        </TabsContent>

        {/* ---------- Custom Fields: operator-defined fields on contacts + deals
            (the migration-target schema; also useful standalone) ---------- */}
        <TabsContent value="custom-fields" className="mt-6 space-y-6">
          <SubAccountCustomFieldsSection />
        </TabsContent>

        {/* ---------- Messaging: SMS/WhatsApp sender, email domain, reviews ---------- */}
        <TabsContent value="messaging" className="mt-6 space-y-6">
          {/* SMS — opt-in dedicated Twilio number (also hosts the WhatsApp sender). */}
          <SubAccountSmsSection />

          {/* A2P registration — guided 10DLC setup + manual carrier status tracking. */}
          <SubAccountA2pSection />

          {/* Facebook + Instagram inbox preview — self-gates: renders only when
              the agency flipped metaInboxEnabledByAgency on for this sub-account. */}
          <SubAccountMetaSection />

          {/* Email sending domain — opt-in dedicated Resend domain. */}
          <SubAccountEmailDomainSection />

          {/* Google reviews — SMS / WhatsApp review-request sends. */}
          <div id="google-reviews">
            <SubAccountGoogleReviewSection />
          </div>

          {/* Daily briefing — once-a-day summary email, self-serve toggle. */}
          <SubAccountDailyBriefingSection />
        </TabsContent>

        {/* ---------- API: recipes, keys, webhooks ---------- */}
        <TabsContent value="api" className="mt-6 space-y-6">
          {/* Quick start — guided setup for the common integrations. */}
          <SubAccountApiRecipesSection />

          {/* API keys — programmatic access for Zapier, Make, custom pages. */}
          <SubAccountApiKeysSection />

          {/* Webhooks — outbound event delivery to subscriber URLs. */}
          <SubAccountWebhooksSection />
        </TabsContent>
      </Tabs>

      {emailSetupOpen && (
        <EmailSetupWizardDialog
          open={emailSetupOpen}
          onOpenChange={setEmailSetupOpen}
        />
      )}
    </div>
  );
}
