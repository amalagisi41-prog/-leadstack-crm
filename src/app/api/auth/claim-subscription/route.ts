import { captureServerEvent } from "@/lib/analytics/server";
import "server-only";

import { NextResponse } from "next/server";
import crypto from "node:crypto";
import { FieldValue, Timestamp } from "firebase-admin/firestore";
import { getAdminAuth, getAdminDb } from "@/lib/firebase/admin";
import { provisionNewAgency } from "@/lib/auth/provision-agency";

/**
 * Redeems the claim token minted by `/api/checkout/subscribe` and hashed
 * by `lib/stripe/webhooks.ts::handleNewAgencyCheckout` once payment
 * completes — the "claim your workspace" counterpart to the claim-token
 * pattern CLAUDE.md documents for the (unused-in-this-clone) GitHub-invite
 * flow. No attempt-lock / rate-limit here unlike that flow: the token is
 * 32 random bytes (256 bits) end to end, so brute-forcing it is already
 * infeasible — the GitHub flow's extra guards existed for a different,
 * shorter-entropy threat model.
 *
 * GET  — status check the /welcome page uses before showing the form:
 *        is the purchase doc there yet (webhook may not have landed),
 *        is the token valid, has it already been claimed.
 * POST — the actual claim: create the Firebase Auth user, provision a
 *        fresh agency via provisionNewAgency(), stamp billing fields, flip
 *        any purchased add-on gates, mark the purchase claimed.
 *
 * Retry safety: a claim that fails partway must never leave a paid-for
 * agency orphaned or let a retry create a second one. So:
 *   - a short lease (`claimLockUntil`) on the purchase stops two concurrent
 *     submits from both provisioning;
 *   - the auth uid is recorded on the purchase (`pendingUid`) the moment it
 *     is created, and from then on it is never deleted on failure;
 *   - a retry reuses that user and, if provisioning already committed, the
 *     agency it owns — then re-runs the remaining steps, all idempotent.
 */

interface PurchaseDoc {
  mode?: string;
  kind?: string;
  email?: string;
  stripeCustomerId?: string | null;
  stripeSubscriptionId?: string | null;
  planPriceId?: string | null;
  addOnGates?: string[];
  claimTokenHash?: string;
  claimExpiresAt?: Timestamp | null;
  claimed?: boolean;
  /**
   * Auth uid created by an earlier claim attempt that did not finish. A retry
   * reuses this user (and the workspace provisioned for it, if any) instead
   * of minting a second agency. See POST below.
   */
  pendingUid?: string | null;
  /** Short lease that stops two concurrent claims racing. */
  claimLockUntil?: Timestamp | null;
}

const CLAIM_LOCK_MS = 2 * 60 * 1000;

function hashToken(token: string): string {
  return crypto.createHash("sha256").update(token, "utf8").digest("hex");
}

async function loadPurchase(sessionId: string, token: string) {
  const ref = getAdminDb().collection("purchases").doc(sessionId);
  const snap = await ref.get();
  if (!snap.exists) return { ref, purchase: null as PurchaseDoc | null, valid: false, expired: false };
  const purchase = snap.data() as PurchaseDoc;
  // Purchases created before claim expiry shipped have no claimExpiresAt —
  // treat as never-expiring rather than already-expired.
  const expired = !!purchase.claimExpiresAt && purchase.claimExpiresAt.toMillis() < Date.now();
  const valid =
    !expired &&
    purchase.mode === "new_agency" &&
    !!purchase.claimTokenHash &&
    purchase.claimTokenHash === hashToken(token);
  return { ref, purchase, valid, expired };
}

export async function GET(request: Request) {
  const url = new URL(request.url);
  const sessionId = url.searchParams.get("session_id");
  const token = url.searchParams.get("t");
  if (!sessionId || !token) {
    return NextResponse.json({ error: "Missing session_id or t" }, { status: 400 });
  }

  const { purchase, valid, expired } = await loadPurchase(sessionId, token);
  if (!purchase) {
    // Webhook may not have landed yet — race-condition safe, same pattern
    // documented for the founders/GitHub-invite flow. Client auto-retries.
    return NextResponse.json({ ready: false }, { status: 425 });
  }
  if (!valid) {
    // A reminder with a fresh link is emailed ~24h after purchase if still
    // unclaimed (see /api/checkout/claim-reminder/step) — surface that so
    // an expired visit isn't a dead end.
    return NextResponse.json(
      {
        error: expired
          ? "This link has expired. Check your email for a newer one, or contact support."
          : "Invalid or expired link.",
        expired,
      },
      { status: 403 },
    );
  }
  if (purchase.claimed) {
    return NextResponse.json({ ready: true, claimed: true, email: purchase.email ?? null });
  }
  return NextResponse.json({ ready: true, claimed: false, email: purchase.email ?? null });
}

interface ClaimBody {
  sessionId?: string;
  token?: string;
  password?: string;
  displayName?: string;
}

export async function POST(request: Request) {
  let body: ClaimBody;
  try {
    body = (await request.json()) as ClaimBody;
  } catch {
    return NextResponse.json({ error: "Invalid JSON" }, { status: 400 });
  }

  const sessionId = body.sessionId;
  const token = body.token;
  if (!sessionId || !token) {
    return NextResponse.json(
      { error: "sessionId and token are required." },
      { status: 400 },
    );
  }

  const password = body.password;
  if (!password || password.length < 6) {
    return NextResponse.json(
      { error: "Password must be at least 6 characters." },
      { status: 400 },
    );
  }

  const { ref: purchaseRef, purchase, valid, expired } = await loadPurchase(sessionId, token);
  if (!purchase) {
    return NextResponse.json({ error: "Purchase not found yet — try again shortly." }, { status: 425 });
  }
  if (!valid) {
    return NextResponse.json(
      {
        error: expired
          ? "This link has expired. Check your email for a newer one, or contact support."
          : "Invalid or expired link.",
        expired,
      },
      { status: 403 },
    );
  }
  if (purchase.claimed) {
    return NextResponse.json(
      { error: "This workspace was already claimed. Sign in instead." },
      { status: 409 },
    );
  }

  // The email is fixed to whatever Stripe verified at checkout — never
  // trust a client-supplied override here.
  const email = purchase.email?.trim().toLowerCase();
  if (!email) {
    return NextResponse.json({ error: "No email on file for this purchase." }, { status: 500 });
  }
  const displayName = body.displayName?.trim() || email.split("@")[0];

  const auth = getAdminAuth();
  const db = getAdminDb();

  // Take the lease. Two submits (a double-click, or a retry while the first
  // request is still running) must not both provision.
  const lockOk = await db.runTransaction(async (tx) => {
    const snap = await tx.get(purchaseRef);
    const p = (snap.data() ?? {}) as PurchaseDoc;
    if (p.claimed) return "claimed" as const;
    if (p.claimLockUntil && p.claimLockUntil.toMillis() > Date.now()) {
      return "locked" as const;
    }
    tx.update(purchaseRef, {
      claimLockUntil: Timestamp.fromMillis(Date.now() + CLAIM_LOCK_MS),
    });
    return "ok" as const;
  });
  if (lockOk === "claimed") {
    return NextResponse.json(
      { error: "This workspace was already claimed. Sign in instead." },
      { status: 409 },
    );
  }
  if (lockOk === "locked") {
    return NextResponse.json(
      {
        error:
          "Your workspace is already being set up. Wait a minute, then refresh this page.",
      },
      { status: 409 },
    );
  }
  const releaseLock = () =>
    purchaseRef
      .update({ claimLockUntil: FieldValue.delete() })
      .catch((err) =>
        console.error("[claim-subscription] lock release failed", sessionId, err),
      );

  // Resolve the auth user: resume the one an earlier attempt created, or
  // create a fresh one.
  let uid: string | null = null;
  if (purchase.pendingUid) {
    try {
      const existing = await auth.getUser(purchase.pendingUid);
      if (existing.email?.toLowerCase() === email) {
        // The claim token proves ownership; set the password the buyer just
        // chose so they can sign in with it on the next screen.
        await auth.updateUser(existing.uid, { password, displayName });
        uid = existing.uid;
      }
    } catch (err) {
      const code = (err as { code?: string }).code;
      if (code !== "auth/user-not-found") {
        await releaseLock();
        return NextResponse.json(
          { error: "Could not finish setting up your workspace. Try again in a moment." },
          { status: 500 },
        );
      }
    }
  }

  if (!uid) {
    try {
      const userRecord = await auth.createUser({ email, password, displayName });
      uid = userRecord.uid;
    } catch (err) {
      await releaseLock();
      const code = (err as { code?: string }).code;
      if (code === "auth/email-already-exists") {
        return NextResponse.json(
          { error: "An account already exists for this email. Sign in instead." },
          { status: 409 },
        );
      }
      return NextResponse.json(
        { error: err instanceof Error ? err.message : "Could not create account." },
        { status: 500 },
      );
    }

    // Record the uid before provisioning anything. If this write fails,
    // nothing else exists yet, so deleting the new user is a clean undo.
    try {
      await purchaseRef.update({ pendingUid: uid });
    } catch (err) {
      await auth.deleteUser(uid).catch(() => undefined);
      await releaseLock();
      return NextResponse.json(
        { error: err instanceof Error ? err.message : "Could not create account." },
        { status: 500 },
      );
    }
  }

  // From here on the user is recorded on the purchase and is NEVER deleted:
  // a failure leaves state a retry resumes from.
  try {
    const workspace =
      (await findOwnedWorkspace(uid)) ??
      (await provisionNewAgency({
        uid,
        email,
        displayName,
        bootstrap: false,
        requiresEmailVerification: true,
      }));
    const { agencyId, subAccountId } = workspace;

    await db.doc(`agencies/${agencyId}`).update({
      stripeCustomerId: purchase.stripeCustomerId ?? null,
      subscriptionId: purchase.stripeSubscriptionId ?? null,
      subscriptionStatus: "active",
      subscriptionPriceId: purchase.planPriceId ?? null,
      updatedAt: FieldValue.serverTimestamp(),
    });
    const record = await auth.getUser(uid);
    await auth.setCustomUserClaims(uid, {
      ...(record.customClaims ?? {}),
      billingRequired: false,
    });

    const addOnGates = Array.isArray(purchase.addOnGates) ? purchase.addOnGates : [];
    if (addOnGates.length > 0) {
      const gateUpdate: Record<string, unknown> = { updatedAt: FieldValue.serverTimestamp() };
      for (const gate of addOnGates) gateUpdate[gate] = true;
      await db.doc(`subAccounts/${subAccountId}`).update(gateUpdate);
    }

    await purchaseRef.update({
      claimed: true,
      claimedAt: FieldValue.serverTimestamp(),
      claimedByUid: uid,
      claimLockUntil: FieldValue.delete(),
    });

    await captureServerEvent("signup_completed", uid, uid).catch((err) =>
      console.error("[claim-subscription] analytics capture failed", uid, err),
    );
    return NextResponse.json({
      uid,
      email,
      agencyId,
      subAccountId,
      redirectTo: "/agency/get-started",
    });
  } catch (err) {
    console.error("[claim-subscription] claim failed; retry will resume", sessionId, uid, err);
    await releaseLock();
    return NextResponse.json(
      {
        error:
          "We couldn't finish setting up your workspace. Submit again. It picks up where it left off, and you won't be charged twice.",
      },
      { status: 500 },
    );
  }
}

/**
 * The agency + main sub-account an earlier, interrupted claim already
 * provisioned for this user, if its batch committed. Read from the
 * denormalized membership index provisionNewAgency writes in the same batch
 * as the agency itself, so "index present" means "workspace present".
 */
async function findOwnedWorkspace(
  uid: string,
): Promise<{ agencyId: string; subAccountId: string } | null> {
  const db = getAdminDb();
  const agencies = await db
    .collection(`userMemberships/${uid}/agencies`)
    .where("role", "==", "owner")
    .limit(1)
    .get();
  if (agencies.empty) return null;
  const agencyId = agencies.docs[0].id;
  const subs = await db
    .collection(`userMemberships/${uid}/subAccounts`)
    .where("agencyId", "==", agencyId)
    .limit(1)
    .get();
  if (subs.empty) return null;
  return { agencyId, subAccountId: subs.docs[0].id };
}
