import {
  assessCancellationReadiness,
  buildMigrationIndependenceTasks,
  type CancellationReadiness,
  type MigrationIndependenceInputs,
} from "./migration-independence";

/**
 * Site Health scoring.
 *
 * Pure and I/O-free so the percentage every agent sees in the sidebar can be
 * exercised persona by persona — "new agent with nothing", "agent bringing an
 * existing website", "agent mid-migration" — instead of only through a live
 * Firestore read. The API route (api/sub-accounts/[id]/site-health) does the
 * reads and hands the results straight here.
 */

export interface SiteHealthInputs {
  /** businessProfile/main */
  profile: {
    completeness?: number;
    brokerage?: string;
    licenseNumber?: string;
    fairHousing?: boolean;
    noLegalTaxAdvice?: boolean;
    optOutLanguage?: string;
  };
  /** True when a legacy `website` doc is ready or has a live URL. */
  publishedWebsite: boolean;
  /** True when agentSites/main has status "published". */
  publishedAgentSite: boolean;
  /**
   * True when the agent's own website — hosted anywhere — was verified live
   * over HTTPS at the saved domain. Without this, an agent who keeps their
   * existing site can never clear the website task no matter what they do.
   */
  externalSiteVerified?: boolean;
  /** subAccounts/{id}.customDomain */
  customDomain?: string;
  hasLeadForm: boolean;
  /**
   * Present only for an account that migrated from another platform. When
   * set, its checks join the score so 100% means the old subscription can be
   * cancelled safely rather than merely that AgentStack is configured.
   */
  independence?: MigrationIndependenceInputs;
  hasBookingPage: boolean;
  webChatEnabled: boolean;
  businessEmailVerified: boolean;
  /** Texting registration progress from the A2P wizard; omitted = no task. */
  a2p?: { complete: boolean; label: string };
}

export interface BusinessEmailVerificationInputs {
  replyToEmail?: string;
  accountEmail?: string;
  accountEmailVerified?: boolean;
  resendVerified?: boolean;
  googleWorkspaceConnected?: boolean;
}

/**
 * A Reply-To value alone is not verification. The address is trusted when it
 * is verified by Firebase for the signed-in account, or when a connected
 * sending provider has verified ownership of the sending setup.
 */
export function isBusinessEmailVerified(
  inputs: BusinessEmailVerificationInputs
): boolean {
  const replyToEmail = inputs.replyToEmail?.trim().toLowerCase() ?? "";
  const accountEmail = inputs.accountEmail?.trim().toLowerCase() ?? "";
  const hasReplyTo = /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(replyToEmail);
  if (!hasReplyTo) return false;

  const firebaseVerified =
    inputs.accountEmailVerified === true &&
    !!accountEmail &&
    accountEmail === replyToEmail;

  return (
    firebaseVerified ||
    inputs.resendVerified === true ||
    inputs.googleWorkspaceConnected === true
  );
}

export interface WebChatReadinessInputs {
  /** subAccounts/{id}/aiAgent/web-chat exists and `enabled === true`. */
  chatChannelEnabled: boolean;
  /** True when a legacy `website` doc is ready or has a live URL. */
  publishedWebsite: boolean;
  /** True when agentSites/main has status "published". */
  publishedAgentSite: boolean;
  /** True only for an externally hosted site verified to carry the AgentStack widget tag. */
  agentStackWidgetInstalled?: boolean;
}

/**
 * Whether the "Turn on website chat" task is actually done.
 *
 * A channel toggle alone only proves AgentStack is configured — nothing
 * proves a visitor can reach it. A site AgentStack itself hosts and serves
 * carries the widget by construction, from EITHER builder: the legacy
 * gitpage.site-based Website Studio (`publishedWebsite`) or the newer AI
 * Website Studio (`publishedAgentSite`). This must accept both, exactly as
 * the "website" task itself does — checking only one of the two silently
 * strands every operator who published through the other builder: they can
 * enable chat and this task still never clears, no matter what they do.
 * Only an EXTERNALLY hosted site needs the separate widget-install proof.
 */
export function deriveWebChatEnabled(inputs: WebChatReadinessInputs): boolean {
  return (
    inputs.chatChannelEnabled &&
    (inputs.publishedWebsite ||
      inputs.publishedAgentSite ||
      inputs.agentStackWidgetInstalled === true)
  );
}

export interface SiteHealthTask {
  id: string;
  title: string;
  detail: string;
  complete: boolean;
  href: string;
  action: string;
}

export interface SiteHealthResult {
  score: number;
  completed: number;
  total: number;
  tasks: SiteHealthTask[];
  /** Null when the account did not migrate from anywhere. */
  cancellation: CancellationReadiness | null;
}

/**
 * The chat task's copy depends on WHY it's incomplete, not just that it is.
 * Enabling the channel toggle does nothing for an agent whose site lives
 * outside AgentStack until the chat snippet is actually pasted onto that
 * site and re-verified — before this, the task pointed everyone at the same
 * "Set up chat" link regardless of cause, stranding that persona with no
 * way to tell what was actually missing (the widget-install step lives on
 * the Site Health page's "website" task, not on the chat settings page the
 * generic link sends them to).
 */
function chatTaskCopy(
  inputs: SiteHealthInputs
): Pick<SiteHealthTask, "detail" | "href" | "action"> {
  const anySitePublished = inputs.publishedWebsite || inputs.publishedAgentSite;
  if (inputs.webChatEnabled || anySitePublished) {
    return {
      detail: "Answer common questions and capture leads while you are busy.",
      href: "/ai-agents/web-chat",
      action: "Set up chat",
    };
  }
  if (inputs.externalSiteVerified) {
    // Verified live, but deriveWebChatEnabled() found no widget on it — the
    // channel toggle alone can never satisfy that; the snippet has to be
    // pasted onto the agent's own site and re-verified above.
    return {
      detail:
        'Your site is verified, but the chat snippet is not on it yet. Copy it from Web Chat settings, paste it into your site, then click "I already have a website" on the task above to re-check.',
      href: "/ai-agents/web-chat",
      action: "Get your chat snippet",
    };
  }
  return {
    detail:
      "Publish your website first (above) — chat turns on automatically once it's live.",
    href: "/website-studio",
    action: "Publish your website",
  };
}

export function buildSiteHealthTasks(
  inputs: SiteHealthInputs
): SiteHealthTask[] {
  const { profile } = inputs;
  return [
    {
      id: "blueprint",
      title: "Complete your Business Blueprint",
      detail: "Give your website and AI accurate business information.",
      complete: (profile.completeness ?? 0) >= 80,
      href: "/business-profile",
      action: "Complete profile",
    },
    {
      id: "compliance",
      title: "Confirm business and compliance details",
      detail: "Add brokerage, license, disclosure, and opt-out information.",
      complete: Boolean(
        profile.brokerage &&
        profile.licenseNumber &&
        profile.fairHousing === true &&
        profile.noLegalTaxAdvice === true &&
        profile.optOutLanguage
      ),
      href: "/business-profile",
      action: "Review details",
    },
    {
      id: "website",
      title: "Publish your website",
      detail: inputs.externalSiteVerified
        ? "Your website is live at your own domain."
        : "Put a website online — build one here, or connect the one you already have.",
      complete:
        inputs.publishedWebsite ||
        inputs.publishedAgentSite ||
        inputs.externalSiteVerified === true,
      href: "/website-studio",
      action: "Open Website Studio",
    },
    {
      id: "domain",
      title: "Connect your domain",
      detail: "Use a web address that belongs to your business.",
      complete: Boolean(inputs.customDomain),
      href: "/domain",
      action: "Connect domain",
    },
    {
      id: "lead-capture",
      title: "Create a lead-capture form",
      detail: "Give website visitors a simple way to contact you.",
      complete: inputs.hasLeadForm,
      href: "/forms",
      action: "Create form",
    },
    {
      id: "booking",
      title: "Create a booking page",
      detail: "Let qualified leads choose an appointment time.",
      complete: inputs.hasBookingPage,
      href: "/booking",
      action: "Set up booking",
    },
    {
      id: "chat",
      title: "Turn on website chat",
      complete: inputs.webChatEnabled,
      ...chatTaskCopy(inputs),
    },
    {
      id: "email",
      title: "Verify your business email",
      detail: "Send follow-up from a trusted business address.",
      complete: inputs.businessEmailVerified,
      href: "/dashboard/settings",
      action: "Verify email",
    },
    ...(inputs.a2p
      ? [
          {
            id: "a2p",
            title: "Register your business for texting",
            detail: inputs.a2p.complete
              ? "Your texting registration has everything carriers need."
              : `US carriers require this before you text customers. ${inputs.a2p.label}.`,
            complete: inputs.a2p.complete,
            href: "/dashboard/settings?tab=messaging#a2p",
            action: "Continue registration",
          },
        ]
      : []),
  ];
}

export function computeSiteHealth(inputs: SiteHealthInputs): SiteHealthResult {
  // For an account that migrated, 100% has to mean "safe to cancel the old
  // subscription" — so the independence checks are part of the score, not a
  // separate panel someone can miss. An account that started fresh has no
  // independence tasks and is unaffected.
  const tasks = [
    ...buildSiteHealthTasks(inputs),
    ...(inputs.independence
      ? buildMigrationIndependenceTasks(inputs.independence)
      : []),
  ];
  const completed = tasks.filter((task) => task.complete).length;
  const cancellation = inputs.independence
    ? assessCancellationReadiness(inputs.independence)
    : null;
  return {
    score: Math.round((completed / tasks.length) * 100),
    completed,
    total: tasks.length,
    tasks,
    cancellation,
  };
}

/** Ids of everything still blocking 100%, in display order. */
export function remainingSiteHealthTaskIds(inputs: SiteHealthInputs): string[] {
  return buildSiteHealthTasks(inputs)
    .filter((task) => !task.complete)
    .map((task) => task.id);
}
