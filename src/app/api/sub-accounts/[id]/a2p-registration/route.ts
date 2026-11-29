import "server-only";

import { NextResponse } from "next/server";
import { FieldValue } from "firebase-admin/firestore";
import { requireSubAccountAdmin } from "@/lib/auth/require-tenancy";
import { getAdminDb } from "@/lib/firebase/admin";
import { writeA2pEin } from "@/lib/comms/sub-account-secrets";
import { normalizeEin, MAX_SAMPLES } from "@/lib/a2p/registration";
import type { A2pRegistration, SubAccountDoc } from "@/types";

/**
 * Saves the A2P wizard's draft. Phase 1–2: collection only.
 *
 * Status is NOT client-settable any more. It used to be a dropdown the
 * customer set by hand, which recorded nothing a carrier knew about. Real
 * status arrives with submission (phase 4); until then a registration stays
 * "draft" once any field is saved. A free-text note may still be kept.
 */

function str(value: unknown, max = 500): string {
  return typeof value === "string" ? value.trim().slice(0, max) : "";
}

const TEXT_FIELDS: Array<[keyof A2pRegistration, number]> = [
  ["businessLegalName", 200],
  ["businessType", 100],
  ["entityType", 40],
  ["supportEmail", 200],
  ["supportPhone", 60],
  ["websiteUrl", 300],
  ["street", 200],
  ["city", 100],
  ["state", 2],
  ["zip", 10],
  ["repFirstName", 100],
  ["repLastName", 100],
  ["repEmail", 200],
  ["repPhone", 60],
  ["useCase", 60],
  ["useCaseSummary", 1000],
  ["optInMethod", 40],
  ["optInDescription", 1000],
  ["optInEvidenceUrl", 300],
  ["privacyUrl", 300],
  ["termsUrl", 300],
];

function defaults(): A2pRegistration {
  return {
    status: "not_started",
    businessLegalName: "",
    businessType: "",
    supportEmail: "",
    supportPhone: "",
    websiteUrl: "",
    useCaseSummary: "",
    sampleMessages: ["", ""],
    emailUpdates: true,
    updateEmail: null,
    lastStatusNote: null,
    lastStatusChangedAt: null,
    submittedAt: null,
    approvedAt: null,
    rejectedAt: null,
  };
}

export async function PATCH(
  request: Request,
  ctx: { params: Promise<{ id: string }> },
) {
  const { id: subAccountId } = await ctx.params;
  const access = await requireSubAccountAdmin(request, subAccountId);
  if (access instanceof NextResponse) return access;

  let body: Record<string, unknown>;
  try {
    body = (await request.json()) as Record<string, unknown>;
  } catch {
    return NextResponse.json({ error: "Invalid JSON body" }, { status: 400 });
  }

  const ref = getAdminDb().doc(`subAccounts/${subAccountId}`);
  const snap = await ref.get();
  if (!snap.exists) {
    return NextResponse.json({ error: "Workspace not found" }, { status: 404 });
  }
  const sub = snap.data() as SubAccountDoc;
  const next: A2pRegistration = { ...defaults(), ...(sub.a2pRegistration ?? {}) };

  for (const [key, max] of TEXT_FIELDS) {
    if (key in body) {
      let v = str(body[key], max);
      if (key === "state") v = v.toUpperCase();
      (next as unknown as Record<string, unknown>)[key] = v;
    }
  }
  if (Array.isArray(body.sampleMessages)) {
    next.sampleMessages = body.sampleMessages
      .filter((m): m is string => typeof m === "string")
      .map((m) => m.trim().slice(0, 640))
      .slice(0, MAX_SAMPLES);
  }
  if (typeof body.emailUpdates === "boolean") next.emailUpdates = body.emailUpdates;
  if ("updateEmail" in body) next.updateEmail = str(body.updateEmail, 200) || null;
  if ("lastStatusNote" in body) next.lastStatusNote = str(body.lastStatusNote, 500) || null;
  if (typeof body.wizardStep === "number" && body.wizardStep >= 1 && body.wizardStep <= 5) {
    next.wizardStep = Math.round(body.wizardStep);
  }
  // Changing a URL invalidates its last reachability check.
  if ("privacyUrl" in body && body.privacyUrl !== sub.a2pRegistration?.privacyUrl) {
    next.privacyUrlOk = null;
    next.privacyMentionsMobile = null;
  }
  if ("termsUrl" in body && body.termsUrl !== sub.a2pRegistration?.termsUrl) {
    next.termsUrlOk = null;
  }

  // EIN: validated, stored server-only, only the last four kept on the doc.
  if (typeof body.ein === "string" && body.ein.trim()) {
    const ein = normalizeEin(body.ein);
    if (!ein) {
      return NextResponse.json(
        { error: "That EIN doesn't look right. It's 9 digits, written like 12-3456789." },
        { status: 400 },
      );
    }
    await writeA2pEin(subAccountId, ein);
    next.einSet = true;
    next.einLast4 = ein.slice(-4);
  }

  // Phase 1–2 never submits, so the only status the server sets is "draft".
  if (next.status === "not_started") next.status = "draft";

  await ref.set(
    { a2pRegistration: next, updatedAt: FieldValue.serverTimestamp() },
    { merge: true },
  );
  return NextResponse.json({ ok: true, registration: next });
}
