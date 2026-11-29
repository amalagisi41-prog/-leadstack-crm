import { beforeEach, describe, expect, it, vi } from "vitest";

/** A tiny path-keyed fake Firestore: proves isolation by the paths actually touched. */
const store = new Map<string, Record<string, unknown>>();
let seq = 0;
const touched: string[] = [];
function colApi(path: string) {
  const docs = () => [...store.entries()].filter(([k]) => k.startsWith(`${path}/`) && !k.slice(path.length + 1).includes("/"));
  const docApi = (id: string) => {
    const full = `${path}/${id}`;
    return {
      path: full,
      get: async () => { touched.push(full); const d = store.get(full); return { exists: !!d, id, data: () => d }; },
      delete: async () => { touched.push(full); store.delete(full); },
      set: async (v: Record<string, unknown>) => { touched.push(full); store.set(full, v); },
    };
  };
  const q = {
    get: async () => { touched.push(path); return { docs: docs().map(([k, v]) => ({ id: k.split("/").pop()!, data: () => v })) }; },
    limit: () => q,
  };
  return {
    orderBy: () => q,
    count: () => ({ get: async () => ({ data: () => ({ count: docs().length }) }) }),
    add: async (v: Record<string, unknown>) => { const id = `m${++seq}`; const full = `${path}/${id}`; touched.push(full); store.set(full, v); return { id }; },
    doc: docApi,
  };
}
const db = {
  collection: (p: string) => colApi(p),
  runTransaction: async <T,>(fn: (tx: unknown) => Promise<T>) =>
    fn({
      get: (ref: { get: () => Promise<unknown> }) => ref.get(),
      set: (ref: { path: string }, v: Record<string, unknown>) => { touched.push(ref.path); store.set(ref.path, v); },
    }),
};
vi.mock("@/lib/firebase/admin", () => ({ getAdminDb: () => db }));

import { addMemory, deleteMemory, listMemory, replaceMemory } from "./memory-store";

const user = { type: "user_stated", via: "chat" } as const;

beforeEach(() => { store.clear(); touched.length = 0; seq = 0; });

describe("isolation", () => {
  it("never reads or writes outside the workspace it was given", async () => {
    await addMemory("saA", { category: "market", fact: "Farm: Stamford", source: user, uid: "u1" });
    await addMemory("saB", { category: "market", fact: "Farm: Boston", source: user, uid: "u2" });
    touched.length = 0;
    const a = await listMemory("saA");
    expect(a.map((e) => e.fact)).toEqual(["Farm: Stamford"]);
    expect(touched.every((p) => p.startsWith("subAccounts/saA/zackMemory"))).toBe(true);
  });
  it("can't delete or replace another workspace's entry by id", async () => {
    const b = await addMemory("saB", { category: "market", fact: "Farm: Boston", source: user, uid: "u2" });
    await expect(deleteMemory("saA", b.id)).rejects.toThrow(/no longer exists/);
    await expect(replaceMemory("saA", b.id, { fact: "Hijacked", source: user, uid: "u1" })).rejects.toThrow(/no longer exists/);
    expect((await listMemory("saB"))[0].fact).toBe("Farm: Boston");
  });
  it("rejects ids that could walk the path", async () => {
    await expect(listMemory("saA/../saB")).rejects.toThrow();
    await expect(deleteMemory("saA", "../../saB/zackMemory/m1")).rejects.toThrow(/Invalid/);
  });
});

describe("writes", () => {
  it("refuses a secret at the store, whatever the caller", async () => {
    await expect(addMemory("saA", { category: "business_profile", fact: "EIN 12-3456789", source: user, uid: "u" })).rejects.toThrow(/never stored/);
    expect(store.size).toBe(0);
  });
  it("replacement keeps the old value in history with its timestamp and source", async () => {
    const e = await addMemory("saA", { category: "market", fact: "Farm: Stamford", source: user, uid: "u" });
    const r = await replaceMemory("saA", e.id, { fact: "Farm: Stamford and Darien", source: user, uid: "u" });
    expect(r.fact).toBe("Farm: Stamford and Darien");
    expect(r.history).toHaveLength(1);
    expect(r.history[0]).toMatchObject({ fact: "Farm: Stamford", source: user });
    expect(r.history[0].replacedAt).toBeTruthy();
  });
  it("forget deletes and returns what was removed", async () => {
    const e = await addMemory("saA", { category: "decisions", fact: "Text first, never email", source: user, uid: "u" });
    const removed = await deleteMemory("saA", e.id);
    expect(removed.fact).toBe("Text first, never email");
    expect(await listMemory("saA")).toEqual([]);
  });
});
