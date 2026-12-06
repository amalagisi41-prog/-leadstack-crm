/**
 * A2P 10DLC registration — the pure, client-safe half of the wizard.
 *
 * Everything here runs in the browser (live per-step feedback) AND on the
 * server (the save route re-checks), so the two can never disagree about what
 * is missing. No Firestore, no fetch.
 *
 * Phase 1–2 scope: collect a complete, carrier-shaped dataset and say exactly
 * what is missing. Real submission to Twilio's Trust Hub / A2P APIs is phase 4;
 * until then the status step says so plainly instead of offering manual
 * carrier-status controls.
 */

export const A2P_STEPS = [
  { id: "number", label: "Phone number" },
  { id: "business", label: "Business details" },
  { id: "campaign", label: "How you'll text" },
  { id: "review", label: "Review & submit" },
  { id: "status", label: "Status" },
] as const;

export type A2pStepId = (typeof A2P_STEPS)[number]["id"];

export type A2pEntityType =
  | "sole_proprietor"
  | "llc"
  | "corporation"
  | "partnership"
  | "nonprofit";

export const A2P_ENTITY_TYPES: { id: A2pEntityType; label: string; help: string }[] = [
  {
    id: "sole_proprietor",
    label: "Sole proprietor",
    help: "For your own business when you have no EIN. Registers on the Low-Volume Sole Proprietor track using your identity: one number per brand and lower messaging volume. AgentStack's identity does not determine your track.",
  },
  {
    id: "llc",
    label: "LLC",
    help: "A limited liability company registered with your state. Needs the LLC's EIN.",
  },
  {
    id: "corporation",
    label: "Corporation",
    help: "A C-corp or S-corp registered with your state. Needs the corporation's EIN.",
  },
  {
    id: "partnership",
    label: "Partnership",
    help: "Two or more owners operating as a registered partnership. Needs the partnership's EIN.",
  },
  {
    id: "nonprofit",
    label: "Nonprofit 501(c)(3)",
    help: "A tax-exempt nonprofit. Needs its EIN and 501(c)(3) status.",
  },
];

/** Track selection is based on the realtor customer's own legal business identity. */
export type A2pTrack = "standard" | "sole_proprietor";
export function a2pTrackFor(entity: A2pEntityType | "" | null | undefined): A2pTrack {
  return entity === "sole_proprietor" ? "sole_proprietor" : "standard";
}

export const A2P_USE_CASES: { id: string; label: string; help: string }[] = [
  { id: "customer_care", label: "Customer care", help: "Replying to clients and leads who contacted you." },
  { id: "mixed", label: "Mixed", help: "A mix of replies, appointment reminders and occasional updates." },
  { id: "account_notification", label: "Account notifications", help: "Appointment confirmations, reminders and status updates." },
  { id: "marketing", label: "Marketing", help: "New listings, open houses and promotions to people who opted in." },
  { id: "low_volume", label: "Low-volume mixed", help: "Small senders mixing several message types." },
];

export type A2pOptInMethod = "web_form" | "keyword" | "paper" | "verbal" | "other";

export const A2P_OPT_IN_METHODS: { id: A2pOptInMethod; label: string }[] = [
  { id: "web_form", label: "Web form with a consent checkbox" },
  { id: "keyword", label: "They text a keyword to your number" },
  { id: "paper", label: "Paper form they sign" },
  { id: "verbal", label: "Verbal consent you record" },
  { id: "other", label: "Something else" },
];

export interface A2pDraft {
  // Step 2 — business
  businessLegalName: string;
  entityType: A2pEntityType | "";
  /** True once an EIN is stored server-side (the value itself never comes back). */
  einSet: boolean;
  einLast4: string | null;
  street: string;
  city: string;
  state: string;
  zip: string;
  websiteUrl: string;
  supportEmail: string;
  supportPhone: string;
  repFirstName: string;
  repLastName: string;
  repEmail: string;
  repPhone: string;
  einDocumentName: string | null;
  // Step 3 — campaign
  useCase: string;
  useCaseSummary: string;
  sampleMessages: string[];
  optInMethod: A2pOptInMethod | "";
  optInDescription: string;
  optInEvidenceUrl: string;
  privacyUrl: string;
  termsUrl: string;
  /** Result of the live reachability check, set by the server. */
  privacyUrlOk: boolean | null;
  termsUrlOk: boolean | null;
  privacyMentionsMobile: boolean | null;
}

export const MIN_SAMPLES = 2;
export const MAX_SAMPLES = 5;

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;
const ZIP_RE = /^\d{5}(-\d{4})?$/;
const STATE_RE = /^[A-Z]{2}$/;

export function isEmail(v: string): boolean {
  return EMAIL_RE.test(v.trim());
}

/** US phone: 10 digits, optionally with a leading 1 / +1. */
export function isUsPhone(v: string): boolean {
  const digits = v.replace(/\D/g, "");
  return digits.length === 10 || (digits.length === 11 && digits.startsWith("1"));
}

export function isHttpUrl(v: string): boolean {
  try {
    const u = new URL(v.trim());
    return u.protocol === "https:" || u.protocol === "http:";
  } catch {
    return false;
  }
}

/** EIN: 9 digits, written XX-XXXXXXX or as 9 digits. */
export function normalizeEin(v: string): string | null {
  const digits = v.replace(/\D/g, "");
  if (digits.length !== 9) return null;
  // The IRS never issues these prefixes.
  const prefix = digits.slice(0, 2);
  if (["00", "07", "08", "09", "17", "18", "19", "28", "29", "49", "69", "70", "78", "79", "89", "96", "97"].includes(prefix)) {
    return null;
  }
  return `${prefix}-${digits.slice(2)}`;
}

export function maskEin(last4: string | null): string {
  return last4 ? `••-•••${last4}` : "";
}

const GSM7 =
  "@£$¥èéùìòÇ\nØø\rÅåΔ_ΦΓΛΩΠΨΣΘΞÆæßÉ !\"#¤%&'()*+,-./0123456789:;<=>?¡ABCDEFGHIJKLMNOPQRSTUVWXYZÄÖÑÜ§¿abcdefghijklmnopqrstuvwxyzäöñüà^{}\\[~]|€";

/** How many SMS segments a message bills as. */
export function smsSegments(text: string): { segments: number; unicode: boolean } {
  const unicode = [...text].some((ch) => !GSM7.includes(ch));
  const len = [...text].length;
  if (len === 0) return { segments: 0, unicode };
  const single = unicode ? 70 : 160;
  const multi = unicode ? 67 : 153;
  return { segments: len <= single ? 1 : Math.ceil(len / multi), unicode };
}

const STOP_RE = /\b(stop|unsubscribe|opt[\s-]?out)\b/i;
const HELP_RE = /\bhelp\b/i;

export interface SampleCheck {
  index: number;
  problems: string[];
  segments: number;
  unicode: boolean;
}

export function checkSamples(samples: string[], businessName: string): {
  perSample: SampleCheck[];
  problems: string[];
} {
  const filled = samples.map((s) => s.trim()).filter(Boolean);
  const problems: string[] = [];
  if (filled.length < MIN_SAMPLES) {
    problems.push(`Add at least ${MIN_SAMPLES} sample messages (you have ${filled.length}).`);
  }
  if (filled.length > 0 && !filled.some((s) => STOP_RE.test(s))) {
    problems.push('At least one sample must tell people how to opt out, e.g. "Reply STOP to opt out."');
  }
  if (filled.length > 0 && !filled.some((s) => HELP_RE.test(s))) {
    problems.push('At least one sample should say how to get help, e.g. "Reply HELP for help."');
  }
  const name = businessName.trim().toLowerCase();
  const perSample = samples.map((raw, index) => {
    const s = raw.trim();
    const p: string[] = [];
    const seg = smsSegments(s);
    if (s && s.length < 20) p.push("Too short to show what you'll send. Write a full, realistic message.");
    if (s && name && !s.toLowerCase().includes(name.split(/\s+/)[0])) {
      p.push("Carriers expect your business name in the message so people know who's texting.");
    }
    if (seg.segments > 3) p.push(`This is ${seg.segments} text segments long; keep samples to 1–2.`);
    return { index, problems: p, segments: seg.segments, unicode: seg.unicode };
  });
  return { perSample, problems };
}

export interface StepGap {
  step: A2pStepId;
  label: string;
  missing: string[];
}

export interface Completeness {
  gaps: StepGap[];
  complete: boolean;
  /** Steps 1–3 that have nothing missing. */
  stepsDone: A2pStepId[];
}

export function checkCompleteness(
  d: A2pDraft,
  opts: { hasNumber: boolean },
): Completeness {
  const number: string[] = [];
  if (!opts.hasNumber) {
    number.push("A phone number for this workspace. Registration is tied to the number it covers.");
  }

  const business: string[] = [];
  if (!d.businessLegalName.trim()) business.push("Business legal name (exactly as on your IRS records, or your own name if you're a sole proprietor)");
  if (!d.entityType) business.push("Business type");
  if (d.entityType && a2pTrackFor(d.entityType) === "standard" && !d.einSet) business.push("EIN (tax ID)");
  if (!d.street.trim() || !d.city.trim()) business.push("Business street address and city");
  if (!STATE_RE.test(d.state.trim().toUpperCase())) business.push("State (two letters, e.g. CT)");
  if (!ZIP_RE.test(d.zip.trim())) business.push("ZIP code (5 digits)");
  if (!isHttpUrl(d.websiteUrl)) business.push("Website address");
  if (!isEmail(d.supportEmail)) business.push("Support email");
  if (!isUsPhone(d.supportPhone)) business.push("Support phone");
  if (!d.repFirstName.trim() || !d.repLastName.trim()) business.push("Authorized representative's first and last name");
  if (!isEmail(d.repEmail)) business.push("Authorized representative's email");
  if (!isUsPhone(d.repPhone)) business.push("Authorized representative's phone");
  if (d.entityType && a2pTrackFor(d.entityType) === "standard" && !d.einDocumentName) {
    business.push("EIN letter (IRS CP-575 or 147C) upload");
  }

  const campaign: string[] = [];
  if (!d.useCase) campaign.push("What you'll use texting for");
  if (d.useCaseSummary.trim().length < 40) campaign.push("A description of your texting (at least a couple of sentences)");
  campaign.push(...checkSamples(d.sampleMessages, d.businessLegalName).problems);
  if (!d.optInMethod) campaign.push("How people agree to get your texts");
  if (d.optInDescription.trim().length < 40) campaign.push("A description of how people opt in");
  if (d.optInMethod === "web_form" && !isHttpUrl(d.optInEvidenceUrl)) {
    campaign.push("Link to the page with your opt-in form");
  }
  if (!isHttpUrl(d.privacyUrl)) campaign.push("Privacy policy link");
  else if (d.privacyUrlOk === false) campaign.push("Your privacy policy link didn't load. Check it opens in a browser.");
  if (!isHttpUrl(d.termsUrl)) campaign.push("Terms of service link");
  else if (d.termsUrlOk === false) campaign.push("Your terms link didn't load. Check it opens in a browser.");

  const gaps: StepGap[] = [
    { step: "number", label: "Phone number", missing: number },
    { step: "business", label: "Business details", missing: business },
    { step: "campaign", label: "How you'll text", missing: campaign },
  ];
  return {
    gaps,
    complete: gaps.every((g) => g.missing.length === 0),
    stepsDone: gaps.filter((g) => g.missing.length === 0).map((g) => g.step),
  };
}

/** Short progress line for Get started / Site Health. */
export function a2pProgressLabel(c: Completeness, submitted: boolean): string {
  if (submitted) return "Registration submitted";
  if (c.complete) return "Ready to submit";
  return `${c.stepsDone.length} of 3 required sections complete`;
}

/** Structural subset of the stored registration, so this file stays free of app types. */
export interface StoredA2pLike {
  status?: string;
  businessLegalName?: string; entityType?: string; einSet?: boolean; einLast4?: string | null;
  street?: string; city?: string; state?: string; zip?: string;
  websiteUrl?: string; supportEmail?: string; supportPhone?: string;
  repFirstName?: string; repLastName?: string; repEmail?: string; repPhone?: string;
  einDocument?: { name: string } | null;
  useCase?: string; useCaseSummary?: string; sampleMessages?: string[];
  optInMethod?: string; optInDescription?: string; optInEvidenceUrl?: string;
  privacyUrl?: string; termsUrl?: string;
  privacyUrlOk?: boolean | null; termsUrlOk?: boolean | null; privacyMentionsMobile?: boolean | null;
}

export function draftFromStored(r: StoredA2pLike | null | undefined): A2pDraft {
  const samples = r?.sampleMessages?.length ? [...r.sampleMessages] : ["", ""];
  while (samples.length < MIN_SAMPLES) samples.push("");
  return {
    businessLegalName: r?.businessLegalName ?? "",
    entityType: (r?.entityType as A2pEntityType) ?? "",
    einSet: r?.einSet === true,
    einLast4: r?.einLast4 ?? null,
    street: r?.street ?? "", city: r?.city ?? "", state: r?.state ?? "", zip: r?.zip ?? "",
    websiteUrl: r?.websiteUrl ?? "", supportEmail: r?.supportEmail ?? "", supportPhone: r?.supportPhone ?? "",
    repFirstName: r?.repFirstName ?? "", repLastName: r?.repLastName ?? "",
    repEmail: r?.repEmail ?? "", repPhone: r?.repPhone ?? "",
    einDocumentName: r?.einDocument?.name ?? null,
    useCase: r?.useCase ?? "", useCaseSummary: r?.useCaseSummary ?? "",
    sampleMessages: samples,
    optInMethod: (r?.optInMethod as A2pOptInMethod) ?? "",
    optInDescription: r?.optInDescription ?? "", optInEvidenceUrl: r?.optInEvidenceUrl ?? "",
    privacyUrl: r?.privacyUrl ?? "", termsUrl: r?.termsUrl ?? "",
    privacyUrlOk: r?.privacyUrlOk ?? null, termsUrlOk: r?.termsUrlOk ?? null,
    privacyMentionsMobile: r?.privacyMentionsMobile ?? null,
  };
}

/** One-line A2P progress for Get started / Site Health, derived from real saved state. */
export function a2pSummary(r: StoredA2pLike | null | undefined, hasNumber: boolean) {
  const c = checkCompleteness(draftFromStored(r), { hasNumber });
  return { completeness: c, label: a2pProgressLabel(c, false), complete: c.complete };
}
