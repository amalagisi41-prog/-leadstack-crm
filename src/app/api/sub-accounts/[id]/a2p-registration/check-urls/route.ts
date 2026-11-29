import "server-only";

import { NextResponse } from "next/server";
import { FieldValue } from "firebase-admin/firestore";
import { requireSubAccountAdmin } from "@/lib/auth/require-tenancy";
import { getAdminDb } from "@/lib/firebase/admin";
import { normalizeImportUrl } from "@/lib/website/import-converter";
import type { SubAccountDoc } from "@/types";

/**
 * Live reachability check for the privacy policy and terms links carriers
 * review, plus a plain-language check that the privacy policy covers mobile
 * numbers (carriers reject campaigns whose policy may share phone numbers).
 */

// Phrases a carrier-ready privacy policy uses about mobile data.
const MOBILE_RE =
  /(mobile|phone number|sms|text messag)[^.]{0,200}(not be shared|will not (be )?(share|sold|sell)|never (share|sell)|no .{0,30}third part)|(not (share|sell)|never (share|sell))[^.]{0,200}(mobile|phone number|sms|text messag)/i;

async function probe(raw: string): Promise<{ ok: boolean; text: string }> {
  let url: URL;
  try {
    url = normalizeImportUrl(raw);
  } catch {
    return { ok: false, text: "" };
  }
  const ctrl = new AbortController();
  const t = setTimeout(() => ctrl.abort(), 8000);
  try {
    const r = await fetch(url, { redirect: "follow", signal: ctrl.signal, headers: { "user-agent": "AgentStack link check" } });
    const text = r.ok ? (await r.text()).slice(0, 400_000).replace(/<[^>]+>/g, " ") : "";
    return { ok: r.ok, text };
  } catch {
    return { ok: false, text: "" };
  } finally {
    clearTimeout(t);
  }
}

export async function POST(
  request: Request,
  ctx: { params: Promise<{ id: string }> },
) {
  const { id: subAccountId } = await ctx.params;
  const access = await requireSubAccountAdmin(request, subAccountId);
  if (access instanceof NextResponse) return access;

  const ref = getAdminDb().doc(`subAccounts/${subAccountId}`);
  const reg = ((await ref.get()).data() as SubAccountDoc | undefined)?.a2pRegistration;
  const privacyUrl = reg?.privacyUrl ?? "";
  const termsUrl = reg?.termsUrl ?? "";

  const [privacy, terms] = await Promise.all([
    privacyUrl ? probe(privacyUrl) : Promise.resolve({ ok: false, text: "" }),
    termsUrl ? probe(termsUrl) : Promise.resolve({ ok: false, text: "" }),
  ]);
  const result = {
    privacyUrlOk: privacyUrl ? privacy.ok : null,
    termsUrlOk: termsUrl ? terms.ok : null,
    privacyMentionsMobile: privacy.ok ? MOBILE_RE.test(privacy.text) : null,
  };
  await ref.set(
    { a2pRegistration: { ...result, urlsCheckedAt: FieldValue.serverTimestamp() } },
    { merge: true },
  );
  return NextResponse.json({ ok: true, ...result });
}
