import type { BusinessProfileContent } from "@/types/business-profile";

/**
 * Starter / template values (Prompt 70 B4). These are the Blueprint's own
 * example placeholders; when one is saved as if it were real it is treated
 * as EMPTY everywhere — completeness, the compiled profile, Zack, and AI
 * generation — and the Blueprint lists it under "Starter content".
 * Matching is case-insensitive on the trimmed value; `startsWith` entries
 * catch placeholders that end in "…".
 */
export const TEMPLATE_VALUES: Partial<Record<keyof BusinessProfileContent, { exact?: string[]; startsWith?: string[] }>> = {
  agentName: { exact: ["Jane Agent"] },
  title: { exact: ["Realtor®, Broker Associate"] },
  brokerage: { exact: ["Keller Williams Metro"] },
  licenseStates: { exact: ["NJ, NY"] },
  licenseNumber: { exact: ["1234567"] },
  phone: { exact: ["(555) 123-4567"] },
  email: { exact: ["jane@brokerage.com", "name@example.com"] },
  website: { exact: ["https://janesells.com"] },
  languages: { exact: ["English, Spanish"] },
  serviceAreas: { exact: ["Maplewood, South Orange, Millburn, Montclair"] },
  priceRanges: { exact: ["$400k–$1.2M"] },
  specialties: { exact: ["Historic homes, first-time buyers"] },
  businessHours: { exact: ["Mon–Fri 9–6, Sat by appointment"] },
  responsePreference: { exact: ["Text first, then call within an hour"] },
  googleBusinessProfileUrl: { exact: ["https://g.page/your-business"] },
  brokerageDisclosure: { exact: ["Jane Agent, Keller Williams — Lic# 1234567"], startsWith: ["Jane Agent, Keller Williams"] },
  bio: { startsWith: ["11 years serving Essex County"] },
  vendors: { exact: ["Lender: Sam at Rate Inc. · Inspector: Ace Home Inspections"], startsWith: ["Lender: Sam at Rate Inc", "Sam at Rate Inc"] },
  testimonials: { startsWith: ["“Jane sold our home in 6 days over asking.”", "\"Jane sold our home in 6 days over asking.\"", "Jane sold our home in 6 days over asking"] },
  scripts: { startsWith: ["Cold-call opener: Hi, this is Jane with Keller Williams", "Hi, this is Jane with Keller Williams"] },
  logoUrl: { startsWith: ["https://yourcdn.com/"] },
  headshotUrl: { startsWith: ["https://yourcdn.com/"] },
};

export const TEMPLATE_FIELD_LABELS: Partial<Record<keyof BusinessProfileContent, string>> = {
  agentName: "Agent name", title: "Professional title", brokerage: "Brokerage", licenseStates: "Licensed states",
  licenseNumber: "License number", phone: "Phone", email: "Email", website: "Website", languages: "Languages",
  serviceAreas: "Service areas", priceRanges: "Price ranges", specialties: "Specialties", businessHours: "Business hours",
  responsePreference: "Lead response preference", googleBusinessProfileUrl: "Google Business Profile link",
  brokerageDisclosure: "Brokerage disclosure", bio: "Bio", vendors: "Preferred vendors", testimonials: "Testimonials",
  scripts: "Scripts", logoUrl: "Logo", headshotUrl: "Headshot",
};

/** Lowercase letters/digits only, so quotes, dashes, "·" and spacing variants all match. */
function norm(x: string): string {
  return x.toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();
}

/**
 * Phrases that only appear in our starter text, matched anywhere in the
 * value (Prompt 71: the live Artisan values were variants of the shipped
 * strings, so exact/prefix matching missed them).
 */
const STARTER_PHRASES: Partial<Record<keyof BusinessProfileContent, string[][]>> = {
  brokerageDisclosure: [["jane agent", "keller williams"], ["lic 1234567"]],
  testimonials: [["jane sold our home"], ["rivers family"]],
  scripts: [["this is jane", "keller williams"], ["hi this is jane"]],
  vendors: [["sam at rate inc"], ["ace home inspections"]],
  bio: [["essex county", "maplewood"], ["11 years serving essex county"]],
  logoUrl: [["yourcdn com"]],
  headshotUrl: [["yourcdn com"]],
};

export function isTemplateValue(key: keyof BusinessProfileContent, value: unknown): boolean {
  if (typeof value !== "string") return false;
  const v = value.trim().toLowerCase();
  if (!v) return false;
  const n = norm(v);
  if (STARTER_PHRASES[key]?.some((all) => all.every((ph) => n.includes(ph)))) return true;
  const t = TEMPLATE_VALUES[key];
  if (!t) return false;
  return Boolean(t.exact?.some((e) => norm(e) === n) || t.startsWith?.some((p) => n.startsWith(norm(p))));
}

/** Fields still holding a starter value. */
export function templateFields(p: Partial<BusinessProfileContent>): (keyof BusinessProfileContent)[] {
  // Prompt 72: the stored provenance flag is the source of truth; the
  // detector only backfills it once and still catches seeded variants.
  const flagged = (p.starterFields ?? []).filter((k) => String(p[k as keyof BusinessProfileContent] ?? "").trim()) as (keyof BusinessProfileContent)[];
  const detected = (Object.keys(TEMPLATE_VALUES) as (keyof BusinessProfileContent)[]).filter((k) => isTemplateValue(k, p[k]));
  return [...new Set([...flagged, ...detected])];
}

/** The profile with every starter value blanked — what everything downstream reads. */
export function withoutTemplates<T extends Partial<BusinessProfileContent>>(p: T): T {
  const next = { ...p };
  for (const k of templateFields(p)) (next as Record<string, unknown>)[k] = "";
  return next;
}
