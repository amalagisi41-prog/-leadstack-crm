/**
 * Zack's per-workspace memory — the pure, client-safe half.
 *
 * Memory holds facts and preferences the agent has STATED (or that were
 * derived from workspace data, with the derivation named). Two things it can
 * never hold:
 *   1. Secrets — credentials, keys, tax IDs, payment details. Refused.
 *   2. Live system state — connection status, A2P status, setup progress.
 *      Refused, because state is always read live; a remembered "texting is
 *      connected" is exactly how Zack once told users they were registered.
 *
 * Nothing here touches storage; see memory-store.ts (server-only).
 */

export const MEMORY_CATEGORIES = [
  { id: "business_profile", label: "Business profile" },
  { id: "market", label: "Market & farm" },
  { id: "preferences", label: "Preferences" },
  { id: "people", label: "People & context" },
  { id: "decisions", label: "Decisions" },
] as const;

export type MemoryCategory = (typeof MEMORY_CATEGORIES)[number]["id"];

export type MemorySource =
  | { type: "user_stated"; via: "chat" | "settings" }
  | { type: "derived"; derivation: string };

export interface MemoryHistoryEntry {
  fact: string;
  category: MemoryCategory;
  replacedAt: string;
  source: MemorySource;
}

export interface MemoryEntry {
  id: string;
  category: MemoryCategory;
  fact: string;
  source: MemorySource;
  createdAt: string;
  updatedAt: string;
  /** Previous values, oldest first. A replacement never erases what it replaced. */
  history: MemoryHistoryEntry[];
}

export const MAX_FACT_LENGTH = 300;
export const MAX_ENTRIES = 100;

export function isMemoryCategory(v: unknown): v is MemoryCategory {
  return MEMORY_CATEGORIES.some((c) => c.id === v);
}

export function categoryLabel(c: MemoryCategory): string {
  return MEMORY_CATEGORIES.find((x) => x.id === c)?.label ?? c;
}

function luhn(digits: string): boolean {
  let sum = 0;
  let dbl = false;
  for (let i = digits.length - 1; i >= 0; i--) {
    let d = Number(digits[i]);
    if (dbl) {
      d *= 2;
      if (d > 9) d -= 9;
    }
    sum += d;
    dbl = !dbl;
  }
  return sum % 10 === 0;
}

const SECRET_CHECKS: { re: RegExp; what: string }[] = [
  { re: /\b(sk|rk|pk)_(live|test)_[A-Za-z0-9]{8,}/, what: "an API key" },
  { re: /\blsk_(live|test)_\w+/, what: "an API key" },
  { re: /\b(AC|SK)[0-9a-f]{32}\b/i, what: "a Twilio account ID or key" },
  { re: /\b(gp|fc|whsec|ghp|github_pat|xox[bp])[_-][A-Za-z0-9_-]{8,}/, what: "an API key or token" },
  { re: /\beyJ[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}\./, what: "an access token" },
  { re: /-----BEGIN [A-Z ]*PRIVATE KEY-----/, what: "a private key" },
  { re: /\b(password|passcode|passwd|api[ _-]?key|secret key|auth token|access token|pin code)\b\s*(is|:|=)/i, what: "a password or key" },
  { re: /\b(EIN|tax ?id|TIN|SSN|social security)\b/i, what: "a tax ID or Social Security number" },
  { re: /\b\d{2}-\d{7}\b/, what: "a tax ID (EIN)" },
  { re: /\b\d{3}-\d{2}-\d{4}\b/, what: "a Social Security number" },
  { re: /\b(cvv|cvc|card number|routing number|account number|iban)\b/i, what: "payment details" },
  { re: /\b[A-Za-z0-9+/]{40,}={0,2}\b/, what: "something that looks like a key or token" },
];

const STATE_CHECKS: RegExp[] = [
  /\b(a2p|10dlc|texting registration|carrier registration)\b.{0,40}\b(approved|registered|submitted|pending|rejected|done|complete|verified)\b/i,
  /\b(registered|approved)\b.{0,30}\b(a2p|10dlc|carriers?)\b/i,
  /\b(sms|texting|twilio|email|gmail|calendar|domain|facebook|instagram|meta|idx|stripe|phone number)\b.{0,30}\b(is |are )?(connected|disconnected|set up|configured|verified|live|working|enabled|disabled|turned on|turned off)\b/i,
  /\b(setup|onboarding|step|steps)\b.{0,30}\b(complete|completed|done|finished|\d+ of \d+)\b/i,
  /\breview requests?\b.{0,30}\b(live|log only|off|on)\b/i,
];

export type FactCheck =
  | { ok: true; fact: string }
  | { ok: false; reason: "empty" | "too_long" | "secret" | "state"; message: string };

/** The single gate every memory write passes through (chat and settings alike). */
export function checkMemoryFact(raw: unknown): FactCheck {
  const fact = typeof raw === "string" ? raw.replace(/\s+/g, " ").trim() : "";
  if (!fact) return { ok: false, reason: "empty", message: "There's nothing to remember." };
  if (fact.length > MAX_FACT_LENGTH) {
    return { ok: false, reason: "too_long", message: `Keep a memory under ${MAX_FACT_LENGTH} characters.` };
  }
  for (const { re, what } of SECRET_CHECKS) {
    if (re.test(fact)) {
      return {
        ok: false,
        reason: "secret",
        message: `I can't remember that: it looks like ${what}. Passwords, keys, tax IDs and payment details are never stored in memory. They belong in the secure fields on the screen that needs them.`,
      };
    }
  }
  const digits = fact.replace(/[\s-]/g, "").match(/\d{13,19}/g) ?? [];
  if (digits.some(luhn)) {
    return {
      ok: false,
      reason: "secret",
      message: "I can't remember that: it looks like a card number. Payment details are never stored in memory.",
    };
  }
  if (STATE_CHECKS.some((re) => re.test(fact))) {
    return {
      ok: false,
      reason: "state",
      message: "I don't store connection, registration or setup status in memory. I read those live from your workspace every time, so they're always current.",
    };
  }
  return { ok: true, fact };
}

export function describeSource(s: MemorySource): string {
  if (s.type === "derived") return `Derived: ${s.derivation}`;
  return s.via === "settings" ? "Added in settings" : "You told Zack";
}

/** The memory block for Zack's system prompt. Entry ids let Zack propose replace/forget. */
export function memoryContext(entries: MemoryEntry[]): string {
  const body = entries.length
    ? entries.map((e) => `- [${e.id}] (${categoryLabel(e.category)}) ${e.fact}`).join("\n")
    : "(nothing stored yet)";
  return `\n\n--- ZACK MEMORY (facts this agent confirmed earlier; use them to personalise answers) ---\n${body}\nLive WORKSPACE STATE and SETUP PROGRESS always win over memory. Never treat memory as connection, registration or setup status.\n--- END ZACK MEMORY ---`;
}

export function asksForRecall(q: string): boolean {
  return /\bwhat (do|did) you (remember|know|recall)\b|\bwhat('s| is) in (your )?memory\b|\bshow (me )?(your|my) memor(y|ies)\b|\bwhat have you (saved|stored|remembered)\b/i.test(q);
}

/** Deterministic recall: the store, verbatim, never a model's paraphrase. */
export function recallAnswer(entries: MemoryEntry[]): string {
  if (!entries.length) {
    return "I don't have anything saved about your business yet. When you tell me something worth keeping, like your farm area, price range or how you like to follow up, I'll ask before saving it. You can see and edit everything I remember in **Workspace Settings → Admin → Zack's memory**.";
  }
  const lines: string[] = ["Here's everything I remember about your business:"];
  for (const c of MEMORY_CATEGORIES) {
    const inCat = entries.filter((e) => e.category === c.id);
    if (!inCat.length) continue;
    lines.push("", `**${c.label}**`);
    for (const e of inCat) lines.push(`- ${e.fact}`);
  }
  lines.push("", "You can edit or delete any of these in **Workspace Settings → Admin → Zack's memory**, or tell me to forget one.");
  return lines.join("\n");
}
