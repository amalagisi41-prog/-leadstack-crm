import {
  BRAND_VOICES,
  DEFAULT_AGENTSTACK_LOGO_SHEET_URL,
  SERVICE_SPECIALTIES,
  type BusinessProfileContent,
} from "@/types/business-profile";
import { templateFields, withoutTemplates } from "./templates";

/**
 * Pure helpers that turn the structured Business Profile into (a) the text
 * block every AI agent reads and (b) a completeness score for the onboarding
 * UI. No I/O — safe to unit-test and to import on client or server.
 */

function labelForVoice(id: string): string {
  return BRAND_VOICES.find((v) => v.id === id)?.label ?? "Professional";
}

function labelsForServices(ids: string[]): string {
  return ids
    .map((id) => SERVICE_SPECIALTIES.find((s) => s.id === id)?.label ?? id)
    .join(", ");
}

/** A labelled line, only when the value is non-empty. */
function line(label: string, value: string | undefined | null): string | null {
  const v = (value ?? "").trim();
  return v ? `${label}: ${v}` : null;
}

/**
 * Compile the profile into a compact system-prompt block. Returns null when
 * the profile is effectively empty so the prompt builder can skip the section
 * entirely. Kept tight (labelled lines, no prose) so it costs few tokens on
 * every AI turn across every channel.
 */
export function compileBusinessProfilePrompt(
  raw: BusinessProfileContent,
): string | null {
  // Starter/template values never reach an agent (Prompt 70 B4).
  const p = withoutTemplates(raw);
  // Guardrails + brand voice are defaults that ride along with a real
  // profile — they must NOT, on their own, cause a near-empty block to be
  // injected into every AI turn. Require at least one substantive field the
  // operator actually typed before emitting anything.
  const hasSubstance =
    [
      p.agentName,
      p.brokerage,
      p.licenseStates,
      p.licenseNumber,
      p.title,
      p.scripts,
      p.phone,
      p.email,
      p.website,
      p.languages,
      p.clientExperience,
      p.idealClientProfile,
      p.clientPromise,
      p.serviceAreas,
      p.priceRanges,
      p.specialties,
      p.businessHours,
      p.responsePreference,
      p.handoffRules,
      p.escalationRules,
      p.qualificationRules,
      p.brokerageDisclosure,
      p.bio,
      p.buyerGuideUrl,
      p.sellerGuideUrl,
      p.googleBusinessProfileUrl,
      p.vendors,
      p.testimonials,
      p.buyerProcess,
      p.sellerProcess,
      p.listingCopyStyle,
    ].some((v) => (v ?? "").trim().length > 0) ||
    p.services.length > 0 ||
    p.faqs.some((f) => f.q.trim() && f.a.trim()) ||
    p.objections.some((o) => o.objection.trim() && o.response.trim()) ||
    p.documents.some((d) => d.label.trim() && d.url.trim());
  if (!hasSubstance) return null;

  const identity = [
    line("Agent", p.agentName),
    line("Professional title", p.title),
    line("Business legal name", p.businessLegalName),
    line("Brokerage", p.brokerage),
    line("Licensed in", p.licenseStates),
    line("License number", p.licenseNumber),
    line("Phone", p.phone),
    line("Email", p.email),
    line("Website", p.website),
    line("Office address", [p.officeStreet, p.officeCity, [p.officeState, p.officeZip].filter((x) => (x ?? "").trim()).join(" ")].filter((x) => (x ?? "").trim()).join(", ")),
    line("Languages", p.languages),
  ].filter(Boolean);

  // Brand DNA — placed right after identity so it shapes the tone and
  // audience of everything that follows, the same way it's meant to shape
  // every AI surface, website, and marketing asset.
  const brandDna = [
    line("Every interaction should feel", p.clientExperience),
    line("Ideal client", p.idealClientProfile),
    line("Client promise", p.clientPromise),
  ].filter(Boolean);

  const market = [
    line("Service areas", p.serviceAreas),
    line("Typical price ranges", p.priceRanges),
    line(
      "Services",
      p.services.length ? labelsForServices(p.services) : "",
    ),
    line("Specialties", p.specialties),
  ].filter(Boolean);

  const rules = [
    line("Brand voice", p.brandVoice ? labelForVoice(p.brandVoice) : ""),
    line("Business hours", p.businessHours),
    line("Lead response preference", p.responsePreference),
    line("Hand off to a human when", p.handoffRules),
    line("Escalate (alert the agent) when", p.escalationRules),
    line("Qualify leads on", p.qualificationRules),
  ].filter(Boolean);

  const compliance: string[] = [];
  if (p.fairHousing) {
    compliance.push(
      "Follow Fair Housing at all times — never steer, never reference or imply preferences about race, color, religion, sex, disability, familial status, or national origin.",
    );
  }
  if (p.noLegalTaxAdvice) {
    compliance.push(
      "Never give legal, tax, or financial advice — recommend the appropriate licensed professional instead.",
    );
  }
  if (p.brokerageDisclosure.trim()) {
    compliance.push(`Required disclosure: ${p.brokerageDisclosure.trim()}`);
  }
  if (p.optOutLanguage.trim()) {
    compliance.push(`Opt-out language: ${p.optOutLanguage.trim()}`);
  }

  const process = [
    line("Buyer process", p.buyerProcess),
    line("Seller process", p.sellerProcess),
    line("Listing description style", p.listingCopyStyle),
    line("Approved scripts", p.scripts),
  ].filter(Boolean);

  const documentLines = p.documents
    .filter((d) => d.label.trim() && d.url.trim())
    .map((d) => line(`Document: ${d.label.trim()}`, d.url));

  const assets = [
    line("Agent bio", p.bio),
    line(
      "Brand logo sheet",
      p.logoUrl || DEFAULT_AGENTSTACK_LOGO_SHEET_URL,
    ),
    line("Buyer guide link", p.buyerGuideUrl),
    line("Seller guide link", p.sellerGuideUrl),
    line("Google Business Profile", p.googleBusinessProfileUrl),
    line("Preferred vendors", p.vendors),
    line("Testimonials", p.testimonials),
    ...documentLines,
  ].filter(Boolean);

  const faqs = p.faqs
    .filter((f) => f.q.trim() && f.a.trim())
    .map((f) => `Q: ${f.q.trim()}\nA: ${f.a.trim()}`);

  const objections = p.objections
    .filter((o) => o.objection.trim() && o.response.trim())
    .map((o) => `Objection: ${o.objection.trim()}\nResponse: ${o.response.trim()}`);

  const groups: string[] = [];
  if (identity.length) groups.push(identity.join("\n"));
  if (brandDna.length) groups.push(brandDna.join("\n"));
  if (market.length) groups.push(market.join("\n"));
  if (rules.length) groups.push(rules.join("\n"));
  if (compliance.length)
    groups.push(`Compliance guardrails (never break these):\n- ${compliance.join("\n- ")}`);
  if (process.length) groups.push(process.join("\n"));
  if (assets.length) groups.push(assets.join("\n"));
  if (faqs.length)
    groups.push(`Approved FAQ answers (you may use these directly):\n${faqs.join("\n\n")}`);
  if (objections.length)
    groups.push(`Common objections and how to respond:\n${objections.join("\n\n")}`);

  if (groups.length === 0) return null;

  return `--- AGENT BUSINESS PROFILE ---
This is the agent's business playbook. Treat it as authoritative fact about who you represent. Speak as this agent, honor the rules and compliance guardrails, and use these details when relevant. If asked something not covered here, say you'll check with the agent and follow up.

${groups.join("\n\n")}
--- END BUSINESS PROFILE ---`;
}

/**
 * A rough 0–100 completeness score. Weighted toward the fields that matter
 * most to grounding the AI. Drives the onboarding "Business Profile: 70%
 * complete" indicator.
 */
/**
 * The launch-essential fields, ONE list for the meter, its detail, and the
 * persona line (Prompt 73 §3). Empty or starter-flagged counts as missing.
 */
export const LAUNCH_ESSENTIALS: Array<{ key: string; label: string; ok: (p: BusinessProfileContent) => boolean }> = [
  { key: "agentName", label: "Agent name", ok: (p) => !!p.agentName.trim() },
  { key: "brokerage", label: "Brokerage", ok: (p) => !!p.brokerage.trim() },
  { key: "phone", label: "Phone or email", ok: (p) => !!(p.phone.trim() || p.email.trim()) },
  { key: "serviceAreas", label: "Service areas", ok: (p) => !!p.serviceAreas.trim() },
  { key: "services", label: "Services", ok: (p) => p.services.length > 0 },
  { key: "bioOrPrice", label: "Bio or price range", ok: (p) => !!(p.bio.trim() || p.priceRanges.trim()) },
  { key: "website", label: "Website", ok: (p) => !!p.website.trim() },
  { key: "brokerageDisclosure", label: "Brokerage disclosure", ok: (p) => !!p.brokerageDisclosure.trim() },
];

/** Launch-essential fields that are empty or still starter text, by name. */
export function launchEssentialGaps(raw: BusinessProfileContent): string[] {
  const p = withoutTemplates(raw);
  const starter = new Set(templateFields(raw).map(String));
  return LAUNCH_ESSENTIALS.filter((f) => !f.ok(p) || (f.key !== "phone" && f.key !== "bioOrPrice" && starter.has(f.key)))
    .map((f) => f.label);
}

export function businessProfileCompleteness(raw: BusinessProfileContent): number {
  const p = withoutTemplates(raw);
  const hasBusinessFacts = Boolean(p.agentName.trim() || p.brokerage.trim() || p.phone.trim() || p.email.trim() || p.serviceAreas.trim() || p.services.length || p.bio.trim() || p.priceRanges.trim() || p.website.trim());
  if (!hasBusinessFacts) return 0;
  const done = LAUNCH_ESSENTIALS.filter((f) => f.ok(p)).length;
  const score = Math.round((done / LAUNCH_ESSENTIALS.length) * 100);
  // Never 100% while a launch-essential field is empty or starter text.
  return launchEssentialGaps(raw).length ? Math.min(score, 99) : score;
}
