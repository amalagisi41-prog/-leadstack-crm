import "server-only";

import { NextResponse } from "next/server";
import { FieldValue } from "firebase-admin/firestore";
import { getAdminDb } from "@/lib/firebase/admin";
import { requireSubAccountAdmin } from "@/lib/auth/require-tenancy";
import { requireDirectMailEnabled } from "@/lib/direct-mail/gate";
import { loadDirectMailSetup } from "@/lib/direct-mail/setup-state";

/**
 * POST { step: "account" | "payment", confirmed: boolean }
 * Records (or withdraws) a person's confirmation of a step AgentStack can't
 * check in Lob. Stored with who confirmed and when, and always shown as
 * "confirmed by you", never as verified.
 */
export async function POST(request: Request, ctx: { params: Promise<{ id: string }> }) {
  const { id: subAccountId } = await ctx.params;
  const access = await requireSubAccountAdmin(request, subAccountId);
  if (access instanceof NextResponse) return access;
  const gate = await requireDirectMailEnabled(subAccountId);
  if (!gate.ok) return gate.response;
  const body = (await request.json().catch(() => ({}))) as { step?: unknown; confirmed?: unknown };
  if (body.step !== "account" && body.step !== "payment") {
    return NextResponse.json({ error: "Only the account and payment steps are confirmed by hand." }, { status: 400 });
  }
  const value =
    body.confirmed === false
      ? null
      : { byUid: access.uid, byEmail: (access as { email?: string }).email || null, at: new Date().toISOString() };
  await getAdminDb()
    .doc(`subAccounts/${subAccountId}`)
    .update({
      [`directMailConfig.setupAttestations.${body.step}`]: value,
      updatedAt: FieldValue.serverTimestamp(),
    });
  const fresh = (await getAdminDb().doc(`subAccounts/${subAccountId}`).get()).data();
  return NextResponse.json({ progress: await loadDirectMailSetup(subAccountId, { ...gate.sub, ...fresh } as typeof gate.sub) });
}
