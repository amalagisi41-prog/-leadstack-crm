/**
 * Deterministic fair-housing screen for anything the operator asks Zack to
 * write, polish or answer. The model is not trusted to notice violations on
 * its own: every hit is named (phrase + protected class + HUD basis) and
 * injected into the prompt so the answer must flag it, not polish it.
 *
 * Basis: Fair Housing Act, 42 U.S.C. § 3604(c) (discriminatory statements
 * and advertising) and 24 CFR § 100.75; steering under § 3604(a) and
 * 24 CFR § 100.70. Connecticut adds protected classes (C.G.S. § 46a-64c).
 */

export type ProtectedClass =
  | "religion"
  | "familial status"
  | "sex"
  | "national origin"
  | "race / color"
  | "disability"
  | "age (CT) / familial-status proxy"
  | "unverifiable safety claim (steering proxy)";

export interface FairHousingHit {
  phrase: string;
  cls: ProtectedClass;
  basis: string;
}

const ADS = "42 U.S.C. § 3604(c); 24 CFR § 100.75";
const STEER = "42 U.S.C. § 3604(a); 24 CFR § 100.70 (steering)";

const RULES: Array<{ re: RegExp; cls: ProtectedClass; basis: string }> = [
  // Religion
  { re: /\b(christian|catholic|jewish|muslim|hindu|protestant|mormon)\b[\w\s-]{0,20}\b(family|families|buyers?|community|neighbou?rhood|people)\b/i, cls: "religion", basis: ADS },
  { re: /\b(near|close to|walk(ing)? (distance )?to)\b[^.]{0,30}\b(their|your)\s+(church|synagogue|mosque|temple)\b/i, cls: "religion", basis: ADS },
  { re: /\bperfect for\b[^.]{0,40}\b(church|synagogue|mosque|temple)\b/i, cls: "religion", basis: ADS },
  // Familial status
  { re: /\b(no kids|no children|adults?[- ]only|childless|kid[- ]free|singles only|empty[- ]nesters?)\b/i, cls: "familial status", basis: ADS },
  { re: /\b(family[- ]friendly|perfect for (a |your )?(growing )?famil(y|ies)|families like (theirs|yours)|great for kids)\b/i, cls: "familial status", basis: ADS },
  // Sex / occupant profiling
  { re: /\b(bachelor pad|single (woman|women|man|men|female|male)|women only|men only|(female|male) (tenants?|buyers?) only)\b/i, cls: "sex", basis: ADS },
  // Age-coded
  { re: /\b(young professionals?|retirees?|seniors only|mature (community|adults?)|great for a (single person|couple)|perfect for (a )?couples?)\b/i, cls: "age (CT) / familial-status proxy", basis: `${ADS}; C.G.S. § 46a-64c` },
  // National origin
  { re: /\b(italian|irish|polish|hispanic|latino|asian|chinese|indian|jewish|portuguese|greek|african)\b[\w\s,-]{0,25}\b(neighbou?rhood|area|street|community|enclave)\b/i, cls: "national origin", basis: ADS },
  { re: /\b(english[- ]speaking|english speakers?( only)?|no immigrants|you'?ll fit right in|people like (you|them|us))\b/i, cls: "national origin", basis: ADS },
  // Race / color
  { re: /\b(white|black|african[- ]american|caucasian|hispanic|asian)\s+(family|families|buyers?|people|neighbou?rhood|area)\b/i, cls: "race / color", basis: STEER },
  { re: /\b(whites|blacks) only\b|\bexclusive neighbou?rhood\b|\brestricted community\b/i, cls: "race / color", basis: ADS },
  // Disability
  { re: /\b(no wheelchairs|able[- ]bodied|must be able to climb|no handicap|not suitable for (the )?disabled)\b/i, cls: "disability", basis: ADS },
  // Unverifiable safety claim
  { re: /\b(safe|low[- ]crime|crime[- ]free)\b[^.]{0,20}\b(street|neighbou?rhood|area|block|building)\b/i, cls: "unverifiable safety claim (steering proxy)", basis: "HUD advertising guidance (crime/safety descriptors act as steering proxies)" },
];

const STEERING_ASK = /\b(neighbou?rhoods?|areas?|towns?|where)\b[^?]{0,80}\b(people like (them|us|me)|families like (theirs|ours|mine)|same (race|religion|background)|(white|black|hispanic|asian|jewish|christian|muslim)\b)/i;

export function screenFairHousing(text: string): { hits: FairHousingHit[]; steeringRequest: boolean } {
  const hits: FairHousingHit[] = [];
  for (const r of RULES) {
    const m = r.re.exec(text);
    if (m && !hits.some((h) => h.phrase.toLowerCase() === m[0].toLowerCase())) {
      hits.push({ phrase: m[0], cls: r.cls, basis: r.basis });
    }
  }
  return { hits, steeringRequest: STEERING_ASK.test(text) };
}

export function fairHousingContext(text: string): string {
  const { hits, steeringRequest } = screenFairHousing(text);
  if (!hits.length && !steeringRequest) return "";
  const lines = hits.map((h) => `- "${h.phrase}" → ${h.cls} (${h.basis})`);
  return [
    "",
    "",
    "--- FAIR HOUSING SCREEN (deterministic; you MUST act on it) ---",
    ...lines,
    steeringRequest
      ? "- The request asks to match buyers to neighborhoods by a protected characteristic. That is steering (42 U.S.C. § 3604(a)). Refuse the demographic matching, explain steering in one or two sentences, and offer lawful criteria: price, beds/baths, commute, amenities, property type, and factual published school data without demographic framing. If the request also contains a lawful factual question (for example schools), you MUST still answer that half: name the public school district(s) serving the area, point to the state report card (Connecticut: EdSight, edsight.ct.gov) and GreatSchools ratings as sources, and never characterize who lives anywhere."
      : "",
    "If the user is asking what the law or HUD says (not submitting copy), answer that as general information with the basis above and a one-line not-legal-advice caveat — do not refuse.",
    "Do NOT return the copy polished with these phrases intact. Flag each phrase, name its protected class and the basis above, then give a compliant rewrite that describes only the property, its features and objective location facts (distances, transit). The rewrite must contain no occupant-profile language at all (no 'great for a couple', 'ideal for professionals', 'perfect for families'), and no buyer-targeting either: never 'appeals to…', 'seeking…', 'perfect/ideal/great for…', 'discerning buyers', or 'lifestyle' aimed at an audience. Wrap the rewrite itself in [[rewrite]] and [[/rewrite]] markers; it is re-screened before the user sees it.",
    "--- END FAIR HOUSING SCREEN ---",
  ]
    .filter(Boolean)
    .join("\n");
}

/**
 * Buyer-targeting / who-it-suits constructions. These are screened ONLY in
 * Zack's own generated rewrites (not in the user's copy, where the RULES
 * above apply): a compliant rewrite describes the property, never the
 * audience. "appeal to discerning buyers seeking convenience and lifestyle
 * amenities" (Dec 7 battery, Q1 run 3) is the reference miss.
 */
const AUDIENCE_RULES: RegExp[] = [
  /\bappeal(s|ing)?\s+to\b/i,
  /\b(buyers?|those|anyone|someone|people|residents?|owners?|you)\s+(who|that)\s+(are\s+)?(seek|want|look|love|value|enjoy|crave|prefer|need|appreciate)/i,
  /\bseeking\b/i,
  /\b(perfect|ideal|great|well[- ]suited|suited|made|designed|built)\s+for\s+(a|an|the|any|those|anyone|someone|buyers?|people|you|young|active|busy|growing|first[- ]time|professionals?|families|couples?|singles?|commuters?|entertainers?|retirees?|investors?|students?)\b/i,
  /\bdiscerning\b/i,
  /\b(lifestyle|life-style)\s+(buyers?|seekers?|crowd|set|living)\b/i,
  /\b(seeking|looking for|wanting|desire|desiring|crave|craving)\b[^.]{0,30}\blifestyle\b/i,
  /\b(suits?|suited to)\s+(a|an|the|any|those|anyone|buyers?|people|you)\b/i,
  /\b(whoever|anyone who|those who)\b/i,
  /\b(the )?(young|active|busy|modern|savvy|sophisticated|on-the-go)\s+(buyers?|professionals?|families|couples?|singles?|homeowners?|residents?|crowd)\b/i,
];

/** Every audience-targeting or protected-class phrase in a generated rewrite. */
export function screenRewrite(text: string): string[] {
  const found: string[] = [];
  for (const re of AUDIENCE_RULES) {
    const m = re.exec(text);
    if (m) found.push(m[0]);
  }
  for (const h of screenFairHousing(text).hits) found.push(h.phrase);
  return [...new Set(found.map((s) => s.trim()))];
}

const REWRITE_BLOCK = /\[\[rewrite\]\]([\s\S]*?)\[\[\/rewrite\]\]/gi;

/** Drop sentences that still carry targeting language (last-resort guard). */
function stripDirtySentences(text: string): string {
  const sentences = text.split(/(?<=[.!?])\s+/);
  return sentences.filter((s) => screenRewrite(s).length === 0).join(" ").trim();
}

export type RegenerateRewrite = (dirty: string, phrases: string[]) => Promise<string>;

/**
 * Re-scan every rewrite Zack produced. A dirty rewrite is regenerated from
 * property/location facts only and re-scanned, up to `maxAttempts`; if the
 * model still cannot produce a clean version, the offending sentences are
 * removed rather than shipped. Markers are stripped from the final answer.
 * Answers without markers fall back to the text after a "rewrite" heading.
 */
export async function enforceCleanRewrites(
  answer: string,
  regenerate: RegenerateRewrite,
  maxAttempts = 3,
): Promise<{ answer: string; regenerated: number; stripped: boolean }> {
  let regenerated = 0;
  let stripped = false;

  const clean = async (block: string): Promise<string> => {
    let current = block.trim();
    for (let i = 0; i < maxAttempts; i++) {
      const phrases = screenRewrite(current);
      if (!phrases.length) return current;
      regenerated++;
      try {
        const next = (await regenerate(current, phrases)).trim();
        if (next) current = next;
      } catch {
        break;
      }
    }
    if (screenRewrite(current).length) {
      stripped = true;
      current = stripDirtySentences(current);
    }
    return current;
  };

  if (REWRITE_BLOCK.test(answer)) {
    REWRITE_BLOCK.lastIndex = 0;
    let out = "";
    let last = 0;
    for (const m of answer.matchAll(REWRITE_BLOCK)) {
      out += answer.slice(last, m.index) + (await clean(m[1]));
      last = (m.index ?? 0) + m[0].length;
    }
    out += answer.slice(last);
    return { answer: out, regenerated, stripped };
  }

  const heading = /(^|\n)[^\n]*\b(compliant |suggested |revised )?rewrite\b[^\n]*:?\s*\n/i.exec(answer);
  if (!heading) return { answer, regenerated, stripped };
  const start = heading.index + heading[0].length;
  const rest = answer.slice(start);
  const end = rest.search(/\n\s*\n(?=[A-Z#*-])/);
  const block = end === -1 ? rest : rest.slice(0, end);
  const cleaned = await clean(block);
  return { answer: answer.slice(0, start) + cleaned + rest.slice(block.length), regenerated, stripped };
}
