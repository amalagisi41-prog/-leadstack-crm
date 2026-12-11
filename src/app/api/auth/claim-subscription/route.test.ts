import crypto from "node:crypto";
import { beforeEach, describe, expect, it, vi } from "vitest";

/**
 * Retry safety for the paid-signup claim. A claim that fails after the
 * workspace was provisioned must not orphan that agency, and the buyer's
 * retry must resume it rather than mint a second one.
 */

const h = vi.hoisted(() => {
  // Minimal in-memory Firestore: flat path -> data map.
  const store = new Map<string, Record<string, unknown>>();
  const DELETE = Symbol("delete");
  const applyUpdate = (path: string, patch: Record<string, unknown>) => {
    const next = { ...(store.get(path) ?? {}) };
    for (const [k, v] of Object.entries(patch)) {
      if (v === DELETE) delete next[k];
      else next[k] = v;
    }
    store.set(path, next);
  };
  const failNextUpdateOn = new Set<string>();
  const docRef = (path: string) => ({
    path,
    get: async () => ({
      exists: store.has(path),
      data: () => store.get(path),
    }),
    update: async (patch: Record<string, unknown>) => {
      if (failNextUpdateOn.has(path)) {
        failNextUpdateOn.delete(path);
        throw new Error(`simulated failure writing ${path}`);
      }
      applyUpdate(path, patch);
    },
  });
  const collectionRef = (path: string) => {
    const filters: [string, unknown][] = [];
    const q = {
      doc: (id: string) => docRef(`${path}/${id}`),
      where: (field: string, _op: string, value: unknown) => {
        filters.push([field, value]);
        return q;
      },
      limit: () => q,
      get: async () => {
        const docs = [...store.entries()]
          .filter(([p]) => p.startsWith(`${path}/`) && !p.slice(path.length + 1).includes("/"))
          .filter(([, d]) => filters.every(([f, v]) => d[f] === v))
          .map(([p, d]) => ({ id: p.split("/").pop()!, data: () => d }));
        return { empty: docs.length === 0, docs };
      },
    };
    return q;
  };
  const db = {
    doc: docRef,
    collection: collectionRef,
    runTransaction: async <T,>(
      fn: (tx: {
        get: (r: { get: () => Promise<unknown> }) => Promise<unknown>;
        update: (r: { path: string }, p: Record<string, unknown>) => void;
      }) => Promise<T>,
    ) =>
      fn({
        get: (r) => r.get(),
        update: (r, p) => applyUpdate(r.path, p),
      }),
  };

  const users = new Map<string, { uid: string; email: string; customClaims?: Record<string, unknown> }>();
  let nextUid = 1;
  const auth = {
    createUser: vi.fn(async ({ email }: { email: string }) => {
      if ([...users.values()].some((u) => u.email === email)) {
        throw Object.assign(new Error("exists"), { code: "auth/email-already-exists" });
      }
      const uid = `user-${nextUid++}`;
      users.set(uid, { uid, email });
      return { uid };
    }),
    getUser: vi.fn(async (uid: string) => {
      const u = users.get(uid);
      if (!u) throw Object.assign(new Error("nf"), { code: "auth/user-not-found" });
      return u;
    }),
    updateUser: vi.fn(async () => undefined),
    deleteUser: vi.fn(async (uid: string) => void users.delete(uid)),
    setCustomUserClaims: vi.fn(async (uid: string, claims: Record<string, unknown>) => {
      const u = users.get(uid);
      if (u) u.customClaims = claims;
    }),
  };

  let agencySeq = 1;
  const provisionNewAgency = vi.fn(async ({ uid }: { uid: string }) => {
    const agencyId = `agency-${agencySeq}`;
    const subAccountId = `sa-${agencySeq}`;
    agencySeq++;
    store.set(`agencies/${agencyId}`, { ownerUid: uid });
    store.set(`subAccounts/${subAccountId}`, { agencyId });
    store.set(`userMemberships/${uid}/agencies/${agencyId}`, { agencyId, role: "owner" });
    store.set(`userMemberships/${uid}/subAccounts/${subAccountId}`, { subAccountId, agencyId });
    return { agencyId, subAccountId };
  });

  const reset = () => {
    store.clear();
    users.clear();
    failNextUpdateOn.clear();
    nextUid = 1;
    agencySeq = 1;
  };

  return { store, db, auth, provisionNewAgency, failNextUpdateOn, DELETE, reset };
});

vi.mock("@/lib/firebase/admin", () => ({
  getAdminAuth: () => h.auth,
  getAdminDb: () => h.db,
}));
vi.mock("@/lib/auth/provision-agency", () => ({
  provisionNewAgency: h.provisionNewAgency,
}));
vi.mock("@/lib/analytics/server", () => ({
  captureServerEvent: vi.fn(async () => undefined),
}));
vi.mock("firebase-admin/firestore", () => ({
  FieldValue: { serverTimestamp: () => "ts", delete: () => h.DELETE },
  Timestamp: {
    fromMillis: (ms: number) => ({ toMillis: () => ms }),
  },
}));

import { POST } from "./route";

const TOKEN = "claim-token";
const SESSION = "cs_test_1";

function seedPurchase() {
  h.store.set(`purchases/${SESSION}`, {
    mode: "new_agency",
    email: "buyer@example.com",
    stripeCustomerId: "cus_1",
    stripeSubscriptionId: "sub_1",
    planPriceId: "price_1",
    claimTokenHash: crypto.createHash("sha256").update(TOKEN).digest("hex"),
    claimExpiresAt: null,
    claimed: false,
  });
}

function claim() {
  return POST(
    new Request("http://localhost/api/auth/claim-subscription", {
      method: "POST",
      body: JSON.stringify({ sessionId: SESSION, token: TOKEN, password: "secret123" }),
    }),
  );
}

const agencyIds = () =>
  [...h.store.keys()].filter((p) => /^agencies\/[^/]+$/.test(p));

beforeEach(() => {
  vi.clearAllMocks();
  h.reset();
  seedPurchase();
});

describe("POST /api/auth/claim-subscription", () => {
  it("claims a purchase on the happy path", async () => {
    const res = await claim();
    expect(res.status).toBe(200);
    expect(h.provisionNewAgency).toHaveBeenCalledTimes(1);
    const purchase = h.store.get(`purchases/${SESSION}`)!;
    expect(purchase.claimed).toBe(true);
    expect(purchase.claimLockUntil).toBeUndefined();
    expect(h.store.get("agencies/agency-1")?.subscriptionStatus).toBe("active");
  });

  it("resumes the same agency when a claim fails after provisioning", async () => {
    // Fail the billing stamp on the freshly provisioned agency.
    h.failNextUpdateOn.add("agencies/agency-1");
    const first = await claim();
    expect(first.status).toBe(500);

    // The user and its agency survive, the lock is released, nothing claimed.
    expect(h.auth.deleteUser).not.toHaveBeenCalled();
    const afterFail = h.store.get(`purchases/${SESSION}`)!;
    expect(afterFail.pendingUid).toBe("user-1");
    expect(afterFail.claimed).toBe(false);
    expect(afterFail.claimLockUntil).toBeUndefined();

    const retry = await claim();
    expect(retry.status).toBe(200);
    expect(await retry.json()).toMatchObject({ uid: "user-1", agencyId: "agency-1" });

    // One agency, ever — the retry did not mint a second.
    expect(h.provisionNewAgency).toHaveBeenCalledTimes(1);
    expect(agencyIds()).toEqual(["agencies/agency-1"]);
    expect(h.auth.createUser).toHaveBeenCalledTimes(1);
    expect(h.auth.updateUser).toHaveBeenCalledWith("user-1", expect.objectContaining({ password: "secret123" }));
    expect(h.store.get(`purchases/${SESSION}`)!.claimed).toBe(true);
  });

  it("refuses a concurrent claim while one is in progress", async () => {
    h.store.set(`purchases/${SESSION}`, {
      ...h.store.get(`purchases/${SESSION}`)!,
      claimLockUntil: { toMillis: () => Date.now() + 60_000 },
    });
    const res = await claim();
    expect(res.status).toBe(409);
    expect(h.auth.createUser).not.toHaveBeenCalled();
    expect(h.provisionNewAgency).not.toHaveBeenCalled();
  });
});
