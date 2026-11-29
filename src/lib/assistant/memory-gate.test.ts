import { readFileSync } from "node:fs";
import { describe, expect, it, vi } from "vitest";

vi.mock("@/lib/firebase/admin", () => ({ getAdminDb: vi.fn(), getAdminAuth: vi.fn() }));
vi.mock("@/lib/auth/require-tenancy", () => ({
  requireSubAccountMember: vi.fn(async () => ({ uid: "u1", subAccountId: "saA" })),
}));
const store = vi.hoisted(() => ({ addMemory: vi.fn(), replaceMemory: vi.fn(), listMemory: vi.fn(), MemoryError: class extends Error {} }));
vi.mock("@/lib/assistant/memory-store", () => store);

import { POST } from "@/app/api/sub-accounts/[id]/zack-memory/route";

const call = (body: unknown) =>
  POST(new Request("https://x/api/sub-accounts/saA/zack-memory", { method: "POST", body: JSON.stringify(body) }), {
    params: Promise.resolve({ id: "saA" }),
  });

describe("confirmation gate", () => {
  it("writes nothing without explicit confirmation", async () => {
    const res = await call({ category: "market", fact: "Farm: Stamford" });
    expect(res.status).toBe(400);
    expect(store.addMemory).not.toHaveBeenCalled();
  });
  it("writes after the agent confirms", async () => {
    store.addMemory.mockResolvedValue({ id: "m1" });
    const res = await call({ confirmed: true, category: "market", fact: "Farm: Stamford" });
    expect(res.status).toBe(200);
    expect(store.addMemory).toHaveBeenCalledWith("saA", expect.objectContaining({ fact: "Farm: Stamford" }));
  });
  it("Zack's own route can only read memory, never write it", () => {
    const src = readFileSync("src/app/api/assistant/route.ts", "utf8");
    expect(src).toMatch(/listMemory/);
    expect(src).not.toMatch(/\b(addMemory|replaceMemory|deleteMemory)\b/);
  });
});

describe("state beats memory", () => {
  it("workspace state comes from the live doc, and a stored state claim can't be saved at all", async () => {
    const { workspaceStateContext } = await import("./workspace-state");
    const { checkMemoryFact } = await import("./memory");
    expect(checkMemoryFact("Texting is connected and A2P is approved").ok).toBe(false);
    expect(workspaceStateContext({ twilioConfig: { enabled: false } })).toContain("not connected");
  });
});
