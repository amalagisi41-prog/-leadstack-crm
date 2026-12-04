import { createHash } from "node:crypto";
import type { MailAddress } from "@/types/direct-mail";

/**
 * Contacts carry a single free-form `address` string. Lob needs structured
 * line1 / city / state / zip, so we parse the common US shapes and SKIP
 * (with a visible reason) anything we can't parse confidently — never guess
 * a destination for paid mail.
 */

const US_STATES = new Set(
  "AL AK AZ AR CA CO CT DE DC FL GA HI ID IL IN IA KS KY LA ME MD MA MI MN MS MO MT NE NV NH NJ NM NY NC ND OH OK OR PA RI SC SD TN TX UT VT VA WA WV WI WY PR".split(
    " ",
  ),
);

export type ParsedAddress =
  | { ok: true; address: Omit<MailAddress, "name"> }
  | { ok: false; reason: string };

/**
 * Accepts "123 Main St, Hartford, CT 06103", "123 Main St\nApt 2\nHartford, CT 06103",
 * "123 Main St, Unit 4, West Hartford, CT 06107-1234".
 */
export function parseUsAddress(raw: string): ParsedAddress {
  const text = (raw ?? "").trim();
  if (!text) return { ok: false, reason: "No mailing address on the contact." };
  const parts = text
    .split(/[\n,]+/)
    .map((p) => p.trim())
    .filter(Boolean);
  if (parts.length < 3) {
    return { ok: false, reason: "Address needs street, city, and state + ZIP." };
  }
  const last = parts[parts.length - 1];
  let state: string | null = null;
  let zip: string | null = null;
  let cityFromLast: string | null = null;

  const sz = /^(?:(.*?)\s+)?([A-Za-z]{2})\s+(\d{5}(?:-\d{4})?)$/.exec(last);
  if (sz) {
    cityFromLast = sz[1]?.trim() || null;
    state = sz[2].toUpperCase();
    zip = sz[3];
  }
  if (!state || !zip || !US_STATES.has(state)) {
    return { ok: false, reason: "Could not read a US state and ZIP code." };
  }
  const city = cityFromLast ?? parts[parts.length - 2];
  const streetParts = cityFromLast ? parts.slice(0, -1) : parts.slice(0, -2);
  if (!city || streetParts.length === 0 || !/\d/.test(streetParts[0])) {
    return { ok: false, reason: "Could not read a street address." };
  }
  return {
    ok: true,
    address: {
      line1: streetParts[0],
      line2: streetParts.slice(1).join(", ") || undefined,
      city,
      state,
      zip,
    },
  };
}

/**
 * Normalized key for the do-not-mail list. Same address in different casing,
 * punctuation, or ZIP+4 maps to one key, so suppression survives re-imports
 * that create fresh contact ids.
 */
export function suppressionKey(addr: Pick<MailAddress, "line1" | "line2" | "zip">): string {
  const norm = (s: string | undefined) =>
    (s ?? "")
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, " ")
      .replace(/\b(street)\b/g, "st")
      .replace(/\b(avenue)\b/g, "ave")
      .replace(/\b(road)\b/g, "rd")
      .replace(/\b(drive)\b/g, "dr")
      .replace(/\b(lane)\b/g, "ln")
      .replace(/\b(court)\b/g, "ct")
      .replace(/\b(apartment|apt|unit|suite|ste|#)\b/g, "unit")
      .replace(/\s+/g, " ")
      .trim();
  const material = `${norm(addr.line1)}|${norm(addr.line2)}|${(addr.zip ?? "").slice(0, 5)}`;
  return createHash("sha256").update(material).digest("hex").slice(0, 32);
}
