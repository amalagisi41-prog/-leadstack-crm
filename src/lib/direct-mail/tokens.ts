import { createHmac, timingSafeEqual } from "node:crypto";

/**
 * Per-piece QR tokens: `${subAccountId}.${campaignId}.${contactId}.${sig}`
 * signed with AUTOMATIONS_TOKEN_SECRET (the same secret as unsubscribe and
 * quote links). Each piece's QR points at `/dm/<token>`, which logs the scan
 * against exactly that piece and campaign, then redirects to the workspace's
 * own landing page. A token can't be forged to inflate another workspace's
 * scan counts.
 */

function secret(): string | null {
  const s = process.env.AUTOMATIONS_TOKEN_SECRET;
  return s && s.length >= 16 ? s : null;
}

function sign(payload: string, key: string): string {
  return createHmac("sha256", key).update(payload).digest("base64url").slice(0, 22);
}

const SAFE = /^[A-Za-z0-9_-]{1,128}$/;

export function mintPieceToken(subAccountId: string, campaignId: string, contactId: string): string | null {
  const key = secret();
  if (!key) return null;
  if (![subAccountId, campaignId, contactId].every((p) => SAFE.test(p))) return null;
  const payload = `${subAccountId}.${campaignId}.${contactId}`;
  return `${payload}.${sign(payload, key)}`;
}

export function verifyPieceToken(
  token: string,
): { subAccountId: string; campaignId: string; contactId: string } | null {
  const key = secret();
  if (!key) return null;
  const parts = (token ?? "").split(".");
  if (parts.length !== 4 || !parts.slice(0, 3).every((p) => SAFE.test(p))) return null;
  const payload = parts.slice(0, 3).join(".");
  const expected = Buffer.from(sign(payload, key));
  const given = Buffer.from(parts[3]);
  if (expected.length !== given.length || !timingSafeEqual(expected, given)) return null;
  return { subAccountId: parts[0], campaignId: parts[1], contactId: parts[2] };
}

/**
 * Lob webhook signature check: HMAC-SHA256(key = webhook secret,
 * message = `${timestamp}.${rawBody}`), hex-encoded, compared to the
 * `Lob-Signature` header; timestamp (ms) within `toleranceMs`.
 */
export function verifyLobSignature(input: {
  rawBody: string;
  signature: string | null;
  timestamp: string | null;
  secret: string;
  nowMs?: number;
  toleranceMs?: number;
}): boolean {
  const { rawBody, signature, timestamp, secret: key } = input;
  if (!signature || !timestamp || !key) return false;
  const ts = Number(timestamp);
  if (!Number.isFinite(ts)) return false;
  const now = input.nowMs ?? Date.now();
  const tol = input.toleranceMs ?? 5 * 60 * 1000;
  // Lob sends milliseconds; tolerate a seconds-based header too.
  const tsMs = ts < 1e12 ? ts * 1000 : ts;
  if (Math.abs(now - tsMs) > tol) return false;
  const expected = createHmac("sha256", key).update(`${timestamp}.${rawBody}`).digest("hex");
  const a = Buffer.from(expected);
  const b = Buffer.from(signature);
  return a.length === b.length && timingSafeEqual(a, b);
}

/** Landing URL with the campaign's attribution params appended. */
export function attributedLandingUrl(landingUrl: string, campaignCode: string, token: string): string | null {
  let url: URL;
  try {
    url = new URL(landingUrl);
  } catch {
    return null;
  }
  if (url.protocol !== "https:" && url.protocol !== "http:") return null;
  url.searchParams.set("utm_source", "direct_mail");
  url.searchParams.set("utm_medium", "print");
  url.searchParams.set("utm_campaign", campaignCode);
  url.searchParams.set("dm", token);
  return url.toString();
}
