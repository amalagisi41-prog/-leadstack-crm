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

/** Deployment-wide default rate card (deployment operator only). */
export const RATE_CARD_DOC = "system/directMailRateCard";

/**
 * Per-agency rate card, edited by that agency's owner at Agency → Settings.
 * Under the bring-your-own-Lob-account model each agency's workspaces pay
 * Lob directly, so the agency that runs them keeps Lob's published prices
 * current for its own cost reviews.
 */
export function agencyRateCardPath(agencyId: string): string {
  return `agencies/${agencyId}/settings/directMailRateCard`;
}

async function readCard(path: string): Promise<DirectMailRateCard | null> {
  const snap = await getAdminDb().doc(path).get();
  if (!snap.exists) return null;
  const v = validateRateCard(snap.data());
  return v.ok ? v.card : null;
}

/**
 * The rate card a workspace's cost review uses: its agency's own card when
 * one is saved, otherwise the deployment default, otherwise null (review
 * then blocks with a named reason — never a guessed price).
 */
export async function loadRateCard(agencyId?: string | null): Promise<DirectMailRateCard | null> {
  if (agencyId && /^[A-Za-z0-9_-]{1,128}$/.test(agencyId)) {
    const own = await readCard(agencyRateCardPath(agencyId));
    if (own) return own;
  }
  return readCard(RATE_CARD_DOC);
}
