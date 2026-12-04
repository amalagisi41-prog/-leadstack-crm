import "server-only";

import { NextResponse } from "next/server";
import { getAdminDb } from "@/lib/firebase/admin";
import type { SubAccountDoc } from "@/types";
import type { DirectMailRateCard } from "@/types/direct-mail";
import { validateRateCard } from "./rate-card";

/**
 * Direct Mail access rules.
 *
 * PILOT GATE: until the Phase 1 pilot (Casey's Property Group) verifies, the
 * add-on is pilot-only. A sub-account can use Direct Mail only when BOTH:
 *   1. the agency owner turned `directMailEnabledByAgency` on, AND
 *   2. its id is on `DIRECT_MAIL_PILOT_SUB_ACCOUNT_IDS` (comma-separated),
 *      unless `DIRECT_MAIL_LIVE=1` has been set after the pilot passes.
 * The feature-gates route refuses to turn the gate on for anyone else, so no
 * other workspace can enable it.
 */

export function directMailIsLive(): boolean {
  return process.env.DIRECT_MAIL_LIVE === "1";
}

export function pilotAllowlist(): string[] {
  return (process.env.DIRECT_MAIL_PILOT_SUB_ACCOUNT_IDS ?? "")
    .split(",")
    .map((s) => s.trim())
    .filter(Boolean);
}

export function subAccountMayUseDirectMail(subAccountId: string): boolean {
  return directMailIsLive() || pilotAllowlist().includes(subAccountId);
}

export type DirectMailAccess =
  | { ok: true; sub: SubAccountDoc }
  | { ok: false; response: NextResponse };

export async function requireDirectMailEnabled(subAccountId: string): Promise<DirectMailAccess> {
  const snap = await getAdminDb().doc(`subAccounts/${subAccountId}`).get();
  if (!snap.exists) {
    return { ok: false, response: NextResponse.json({ error: "Sub-account not found" }, { status: 404 }) };
  }
  const sub = snap.data() as SubAccountDoc;
  if (sub.directMailEnabledByAgency !== true || !subAccountMayUseDirectMail(subAccountId)) {
    return {
      ok: false,
      response: NextResponse.json(
        { error: "Direct Mail is in a limited pilot and isn't turned on for this workspace." },
        { status: 403 },
      ),
    };
  }
  return { ok: true, sub };
}

export const RATE_CARD_DOC = "system/directMailRateCard";

/** The operator-maintained rate card, or null when none is saved / valid. */
export async function loadRateCard(): Promise<DirectMailRateCard | null> {
  const snap = await getAdminDb().doc(RATE_CARD_DOC).get();
  if (!snap.exists) return null;
  const v = validateRateCard(snap.data());
  return v.ok ? v.card : null;
}
