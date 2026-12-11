import "server-only";

import { getAdminDb } from "@/lib/firebase/admin";

/**
 * A Google import return that arrived while the workspace could not reach the
 * import page (for example, billing not yet active). The one-time code is kept
 * server-side, never in a URL, and expires after 24 hours. It is taken exactly
 * once, when the Blueprint page next loads for this workspace.
 *
 * Lives in `subAccounts/{id}/secrets/googleReturn`: server-only, no client reads.
 */

const TTL_MS = 24 * 60 * 60 * 1000;

const ref = (subAccountId: string) =>
  getAdminDb().doc(`subAccounts/${subAccountId}/secrets/googleReturn`);

export async function savePendingGoogleReturn(
  subAccountId: string,
  input: { code: string; state: string }
): Promise<void> {
  await ref(subAccountId).set({
    code: input.code,
    state: input.state,
    expiresAt: Date.now() + TTL_MS,
  });
}

/** Returns the pending return once, or null when there is none or it expired. */
export async function takePendingGoogleReturn(
  subAccountId: string,
  now: number = Date.now()
): Promise<{ code: string; state: string } | null> {
  const doc = ref(subAccountId);
  return getAdminDb().runTransaction(async (tx) => {
    const snap = await tx.get(doc);
    if (!snap.exists) return null;
    const data = snap.data() as { code?: string; state?: string; expiresAt?: number };
    tx.delete(doc);
    if (!data.code || !data.state || !data.expiresAt || data.expiresAt < now) return null;
    return { code: data.code, state: data.state };
  });
}
