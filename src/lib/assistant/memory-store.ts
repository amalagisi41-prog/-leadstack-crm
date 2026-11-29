import "server-only";

import { getAdminDb } from "@/lib/firebase/admin";
import {
  MAX_ENTRIES,
  checkMemoryFact,
  type MemoryCategory,
  type MemoryEntry,
  type MemorySource,
} from "./memory";

/**
 * Storage for Zack's memory: `subAccounts/{subAccountId}/zackMemory/{entryId}`.
 *
 * Isolation is structural. Every function takes ONE subAccountId and builds
 * the path from it; there is no collectionGroup query, no list-all, and an
 * entry id is validated so it can't walk the path. A caller can only ever
 * reach the workspace whose id it passed — and every route passes the id it
 * has just verified membership for. Firestore rules deny all client access.
 */

const ID_RE = /^[A-Za-z0-9_-]{1,64}$/;

function col(subAccountId: string) {
  if (!ID_RE.test(subAccountId)) throw new Error("Invalid workspace id");
  return getAdminDb().collection(`subAccounts/${subAccountId}/zackMemory`);
}

export class MemoryError extends Error {
  constructor(public status: number, message: string) {
    super(message);
  }
}

export async function listMemory(subAccountId: string): Promise<MemoryEntry[]> {
  const snap = await col(subAccountId).orderBy("createdAt", "asc").limit(MAX_ENTRIES).get();
  return snap.docs.map((d) => ({ ...(d.data() as Omit<MemoryEntry, "id">), id: d.id }));
}

export async function addMemory(
  subAccountId: string,
  input: { category: MemoryCategory; fact: string; source: MemorySource; uid: string },
): Promise<MemoryEntry> {
  const check = checkMemoryFact(input.fact);
  if (!check.ok) throw new MemoryError(422, check.message);
  const c = col(subAccountId);
  const count = (await c.count().get()).data().count;
  if (count >= MAX_ENTRIES) throw new MemoryError(409, `Zack can keep up to ${MAX_ENTRIES} memories. Delete one first.`);
  const now = new Date().toISOString();
  const doc: Omit<MemoryEntry, "id"> & { createdByUid: string; updatedByUid: string } = {
    category: input.category,
    fact: check.fact,
    source: input.source,
    createdAt: now,
    updatedAt: now,
    history: [],
    createdByUid: input.uid,
    updatedByUid: input.uid,
  };
  const ref = await c.add(doc);
  return { ...doc, id: ref.id };
}

/** Replace a fact, keeping the old value in history. */
export async function replaceMemory(
  subAccountId: string,
  entryId: string,
  input: { category?: MemoryCategory; fact: string; source: MemorySource; uid: string },
): Promise<MemoryEntry> {
  if (!ID_RE.test(entryId)) throw new MemoryError(400, "Invalid memory id");
  const check = checkMemoryFact(input.fact);
  if (!check.ok) throw new MemoryError(422, check.message);
  const ref = col(subAccountId).doc(entryId);
  return getAdminDb().runTransaction(async (tx) => {
    const snap = await tx.get(ref);
    if (!snap.exists) throw new MemoryError(404, "That memory no longer exists.");
    const prev = snap.data() as Omit<MemoryEntry, "id">;
    const now = new Date().toISOString();
    const next: Omit<MemoryEntry, "id"> = {
      ...prev,
      category: input.category ?? prev.category,
      fact: check.fact,
      source: input.source,
      updatedAt: now,
      history: [
        ...(prev.history ?? []),
        { fact: prev.fact, category: prev.category, replacedAt: now, source: prev.source },
      ].slice(-20),
    };
    tx.set(ref, { ...next, updatedByUid: input.uid });
    return { ...next, id: entryId };
  });
}

export async function deleteMemory(subAccountId: string, entryId: string): Promise<MemoryEntry> {
  if (!ID_RE.test(entryId)) throw new MemoryError(400, "Invalid memory id");
  const ref = col(subAccountId).doc(entryId);
  const snap = await ref.get();
  if (!snap.exists) throw new MemoryError(404, "That memory no longer exists.");
  await ref.delete();
  return { ...(snap.data() as Omit<MemoryEntry, "id">), id: entryId };
}
