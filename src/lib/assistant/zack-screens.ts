/**
 * The screens Zack may name, with their real sidebar group, label and path.
 *
 * One list drives three things, so they cannot drift apart:
 *   1. the navigation section of Zack's product guide (what the model reads),
 *   2. the "Open this screen" links attached to every answer that names a
 *      screen (`linksForAnswer`), and
 *   3. a test that checks every entry against the real sidebar source.
 *
 * A live audit found Zack inventing labels ("Business → Connect",
 * "Clients → People") because its guide described a sidebar that no longer
 * existed. Labels here must match `components/dashboard/sidebar.tsx` exactly.
 */

export type ZackScreenGroup =
  | "Main"
  | "Marketing"
  | "Grow My Business"
  | "Connect & Set Up";

export interface ZackScreen {
  /** Exact sidebar label. */
  label: string;
  group: ZackScreenGroup;
  /** Sub-account-relative path (prefix with /sa/{id}). */
  path: string;
  /** Extra phrases that also mean this screen when they appear in an answer. */
  aliases?: string[];
  /** False for screens reached from another page rather than the sidebar. */
  inSidebar?: boolean;
}

export const ZACK_SCREENS: readonly ZackScreen[] = [
  { label: "Today", group: "Main", path: "/dashboard" },
  { label: "People", group: "Main", path: "/contacts", aliases: ["contacts list"] },
  { label: "Deals", group: "Main", path: "/pipeline", aliases: ["pipeline"] },
  { label: "Listings", group: "Main", path: "/idx" },

  { label: "Campaigns", group: "Marketing", path: "/marketing/campaigns" },
  { label: "Lead Capture", group: "Marketing", path: "/forms" },
  { label: "Follow-Up Plans", group: "Marketing", path: "/workflows" },
  { label: "Marketing Pages", group: "Marketing", path: "/funnels" },
  { label: "Broadcasts", group: "Marketing", path: "/broadcasts" },
  { label: "Social Planner", group: "Marketing", path: "/social" },
  { label: "Ad Spend & Billing", group: "Marketing", path: "/marketing/ad-spend" },
  { label: "Direct Mail", group: "Marketing", path: "/marketing/direct-mail", inSidebar: false },

  { label: "Calendar", group: "Grow My Business", path: "/calendar" },
  { label: "Booking", group: "Grow My Business", path: "/booking", aliases: ["booking page"] },
  { label: "Conversations", group: "Grow My Business", path: "/conversations" },
  { label: "Tasks", group: "Grow My Business", path: "/tasks" },
  { label: "AI Agents", group: "Grow My Business", path: "/ai-agents" },
  { label: "Review Requests", group: "Grow My Business", path: "/review-requests" },
  { label: "Quotes", group: "Grow My Business", path: "/quotes" },
  { label: "Analytics", group: "Grow My Business", path: "/reports" },

  { label: "Setup", group: "Connect & Set Up", path: "/agency/get-started", aliases: ["Get started", "Get Started hub"] },
  { label: "Business Blueprint", group: "Connect & Set Up", path: "/business-profile" },
  { label: "Connect", group: "Connect & Set Up", path: "/connect" },
  { label: "Site Health", group: "Connect & Set Up", path: "/site-health" },
  { label: "Media Library", group: "Connect & Set Up", path: "/media" },
  { label: "Domain", group: "Connect & Set Up", path: "/domain" },
  { label: "Website Studio", group: "Connect & Set Up", path: "/website-studio" },
  { label: "Templates", group: "Connect & Set Up", path: "/templates" },
  { label: "Products", group: "Connect & Set Up", path: "/products" },
  { label: "Community", group: "Connect & Set Up", path: "/community" },
  { label: "Logs", group: "Connect & Set Up", path: "/logs" },
  { label: "Workspace Settings", group: "Connect & Set Up", path: "/dashboard/settings" },

  // Reached inside Workspace Settings, not from the sidebar.
  {
    label: "Messaging & email",
    group: "Connect & Set Up",
    path: "/dashboard/settings?tab=messaging",
    inSidebar: false,
  },
  {
    label: "Google reviews",
    group: "Connect & Set Up",
    path: "/dashboard/settings?tab=messaging#google-reviews",
    inSidebar: false,
  },
  {
    label: "Zack's memory",
    group: "Connect & Set Up",
    path: "/dashboard/settings?tab=admin#zack-memory",
    inSidebar: false,
  },
  {
    label: "Texting registration",
    group: "Connect & Set Up",
    path: "/dashboard/settings?tab=messaging#a2p",
    aliases: ["A2P registration", "A2P wizard"],
    inSidebar: false,
  },
];

export function zackNavigationGuide(): string {
  const groups: ZackScreenGroup[] = ["Main", "Marketing", "Grow My Business", "Connect & Set Up"];
  const lines = groups.map((g) => {
    const items = ZACK_SCREENS.filter((s) => s.group === g && s.inSidebar !== false)
      .map((s) => s.label)
      .join(", ");
    return g === "Main" ? `- Top of the sidebar: ${items}.` : `- ${g}: ${items}.`;
  });
  return [
    "## Main navigation (the real sidebar — use these labels exactly)",
    ...lines,
    '- Write a path as "Sidebar group → Item", e.g. "Grow My Business → Review Requests", "Marketing → Lead Capture", "Connect & Set Up → Business Blueprint". Top-of-sidebar items have no group: just "People".',
    "- Inside Workspace Settings: the Messaging & email tab holds Business email, SMS, Texting registration (A2P) and Google reviews.",
    '- Real buttons: People has "Import CSV"; Booking has "+ New booking page"; Lead Capture creates forms.',
    "- There is no sidebar group called Business, Clients, Growth or Your Day. Never use those names.",
  ].join("\n");
}

export interface ZackLink {
  label: string;
  href: string;
}

function escapeRe(s: string) {
  return s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

/**
 * The screens an answer names, as links. Deterministic: the model is never
 * trusted to produce a URL, only to name a screen, and every named screen
 * gets a link. Longer labels win so "Review Requests" doesn't also link
 * "Requests", and generic one-word labels only match when capitalised as
 * in the sidebar.
 */
export function linksForAnswer(answer: string, subAccountId: string | null, max = 3): ZackLink[] {
  if (!subAccountId || !answer) return [];
  const candidates = ZACK_SCREENS.flatMap((s) =>
    [s.label, ...(s.aliases ?? [])].map((name) => ({ name, screen: s })),
  ).sort((a, b) => b.name.length - a.name.length);
  // Sidebar group names are not screens; blank them so "Connect & Set Up"
  // doesn't link the Connect screen.
  let remaining = answer.replace(/Connect\s*&\s*Set Up|Grow My Business/gi, (m) => " ".repeat(m.length));
  const hits: { index: number; screen: ZackScreen }[] = [];
  for (const { name, screen } of candidates) {
    const generic = name.split(" ").length === 1;
    const re = new RegExp(`(^|[^\\w])${escapeRe(name)}(?![\\w])`, generic ? "" : "i");
    const m = re.exec(remaining);
    if (!m) continue;
    if (!hits.some((h) => h.screen === screen)) hits.push({ index: m.index, screen });
    // Blank the match so a shorter label inside it can't match again.
    remaining = remaining.replace(re, (whole) => " ".repeat(whole.length));
  }
  return hits
    .sort((a, b) => a.index - b.index)
    .slice(0, max)
    .map(({ screen }) => ({
      label: `Open ${screen.label}`,
      href: screen.path.startsWith("/agency/")
        ? `${screen.path}?sa=${encodeURIComponent(subAccountId)}`
        : `/sa/${subAccountId}${screen.path}`,
    }));
}
