import "server-only";

import { NextResponse } from "next/server";
import { FieldValue } from "firebase-admin/firestore";
import { getAdminAuth, getAdminDb } from "@/lib/firebase/admin";
import { isDeploymentOperatorEmail } from "@/lib/auth/operator";
import { agencyRateCardPath, RATE_CARD_DOC } from "@/lib/direct-mail/gate";
import { validateRateCard } from "@/lib/direct-mail/rate-card";

/**
 * The Direct Mail rate card — Lob's published prices, copied in by hand
 * because Lob has no pricing API.
 *
 *   GET  → { rateCard (this agency's), defaultCard (deployment fallback), canEditDefault }
 *   PUT  → save THIS agency's card (any agency owner, own agency only)
 *   PUT ?scope=default → save the deployment-wide fallback (deployment
 *        operator only: agency owner whose email is BOOTSTRAP_ADMIN_EMAIL)
 *
 * Cost reviews use the workspace's agency card first, then the default.
 */

interface OwnerCaller {
  uid: string;
  agencyId: string;
  isOperator: boolean;
}

async function readAgencyOwner(request: Request): Promise<OwnerCaller | NextResponse> {
  const uid = request.headers.get("x-user-uid");
  if (!uid) return NextResponse.json({ error: "Not authenticated" }, { status: 401 });
  const record = await getAdminAuth().getUser(uid);
  const claims = (record.customClaims ?? {}) as {
    agencyRole?: string | null;
    agencyId?: string | null;
    status?: string;
  };
  if (claims.status !== "active") {
    return NextResponse.json({ error: "Account inactive" }, { status: 403 });
  }
  if (claims.agencyRole !== "owner" || !claims.agencyId) {
    return NextResponse.json({ error: "Agency owner only" }, { status: 403 });
  }
  return { uid, agencyId: claims.agencyId, isOperator: isDeploymentOperatorEmail(record.email) };
}

function strip(data: FirebaseFirestore.DocumentData | undefined) {
  if (!data) return null;
  const { updatedAt: _u, updatedByUid: _b, ...rest } = data;
  void _u;
  void _b;
  return rest;
}

export async function GET(request: Request) {
  const owner = await readAgencyOwner(request);
  if (owner instanceof NextResponse) return owner;
  const db = getAdminDb();
  const [own, def] = await Promise.all([
    db.doc(agencyRateCardPath(owner.agencyId)).get(),
    db.doc(RATE_CARD_DOC).get(),
  ]);
  return NextResponse.json({
    rateCard: strip(own.data()),
    defaultCard: strip(def.data()),
    canEditDefault: owner.isOperator,
  });
}

export async function PUT(request: Request) {
  const owner = await readAgencyOwner(request);
  if (owner instanceof NextResponse) return owner;
  const scopeDefault = new URL(request.url).searchParams.get("scope") === "default";
  if (scopeDefault && !owner.isOperator) {
    return NextResponse.json(
      { error: "Only the deployment operator can change the default rate card." },
      { status: 403 },
    );
  }
  const body = await request.json().catch(() => null);
  const v = validateRateCard(body);
  if (!v.ok) return NextResponse.json({ error: "Rate card is invalid.", errors: v.errors }, { status: 400 });
  await getAdminDb()
    .doc(scopeDefault ? RATE_CARD_DOC : agencyRateCardPath(owner.agencyId))
    .set({ ...v.card, updatedAt: FieldValue.serverTimestamp(), updatedByUid: owner.uid });
  return NextResponse.json({ ok: true, scope: scopeDefault ? "default" : "agency" });
}
