import "server-only";

import { NextResponse } from "next/server";
import { FieldValue } from "firebase-admin/firestore";
import { getAdminDb } from "@/lib/firebase/admin";
import { requireAgencyOwner } from "@/lib/auth/require-tenancy";
import { RATE_CARD_DOC } from "@/lib/direct-mail/gate";
import { validateRateCard } from "@/lib/direct-mail/rate-card";

/**
 * The Direct Mail rate card — Lob's published prices, copied in by the
 * operator because Lob has no pricing API. Agency owner only; editable
 * without a deploy. Every cost review and ledger entry reads from here.
 */

async function requireOwner(request: Request): Promise<{ uid: string } | NextResponse> {
  // One agency per deployment (v1): the rate card is deployment-wide, owned
  // by that agency's owner.
  const appConfig = (await getAdminDb().doc("appConfig/main").get()).data();
  const agencyId = typeof appConfig?.firstAgencyId === "string" ? appConfig.firstAgencyId : "";
  if (!agencyId) return NextResponse.json({ error: "Agency not set up." }, { status: 409 });
  const caller = await requireAgencyOwner(request, agencyId);
  if (caller instanceof NextResponse) return caller;
  return { uid: caller.uid };
}

export async function GET(request: Request) {
  const owner = await requireOwner(request);
  if (owner instanceof NextResponse) return owner;
  const snap = await getAdminDb().doc(RATE_CARD_DOC).get();
  return NextResponse.json({ rateCard: snap.exists ? snap.data() : null });
}

export async function PUT(request: Request) {
  const owner = await requireOwner(request);
  if (owner instanceof NextResponse) return owner;
  const body = await request.json().catch(() => null);
  const v = validateRateCard(body);
  if (!v.ok) return NextResponse.json({ error: "Rate card is invalid.", errors: v.errors }, { status: 400 });
  await getAdminDb()
    .doc(RATE_CARD_DOC)
    .set({ ...v.card, updatedAt: FieldValue.serverTimestamp(), updatedByUid: owner.uid });
  return NextResponse.json({ ok: true });
}
