import { beforeEach, describe, expect, it, vi } from "vitest";

const finalize = vi.fn();
const docGet = vi.fn();
vi.mock("@/lib/firebase/admin", () => ({ getAdminDb: () => ({ doc: () => ({ get: docGet }) }) }));
vi.mock("@/lib/auth/require-tenancy", () => ({
  requireSubAccountAdmin: vi.fn(async (req: Request) => ({ uid: req.headers.get("x-user-uid") ?? "" })),
}));
vi.mock("@/lib/comms/meta-connect", () => ({ finalizeMetaConnection: (...a: unknown[]) => finalize(...a) }));
vi.mock("@/lib/comms/sub-account-secrets", () => ({ writeMetaPending: vi.fn() }));
vi.mock("@/lib/comms/meta", async (orig) => {
  const real = await orig<typeof import("@/lib/comms/meta")>();
  return {
    ...real,
    metaAppConfigured: () => true,
    exchangeCodeForUserToken: vi.fn(async () => "short"),
    exchangeForLongLivedUserToken: vi.fn(async () => ({ accessToken: "long", expiresInSeconds: 1 })),
    getGrantedScopes: vi.fn(async () => new Set(["pages_show_list", "pages_messaging", "pages_manage_metadata"])),
    listMetaPages: vi.fn(async () => [
      { id: "pg1", name: "CPG", accessToken: "pt", instagramBusinessAccountId: null, instagramUsername: null },
    ]),
  };
});

import { signMetaState } from "@/lib/comms/meta";
import { GET } from "./route";

const call = (qs: string, uid = "uid_9") =>
  GET(new Request(`https://app.example.com/api/oauth/meta/callback?${qs}`, { headers: { "x-user-uid": uid } }));

beforeEach(() => {
  process.env.AUTOMATIONS_TOKEN_SECRET = "s";
  process.env.NEXT_PUBLIC_APP_URL = "https://app.example.com";
  finalize.mockReset().mockResolvedValue({ subscribed: true });
  docGet.mockReset().mockResolvedValue({ exists: true, data: () => ({ metaInboxEnabledByAgency: true }) });
});

describe("stable Meta callback", () => {
  it("connects only after the signed state verifies and Meta returns a token", async () => {
    const state = signMetaState({ subAccountId: "sa_1", uid: "uid_9", inbox: true, publish: false });
    const res = await call(`code=abc&state=${encodeURIComponent(state)}`);
    expect(res.headers.get("location")).toContain("/sa/sa_1/dashboard/settings?meta=connected");
    expect(finalize).toHaveBeenCalledTimes(1);
    expect(finalize.mock.calls[0][0]).toMatchObject({
      subAccountId: "sa_1",
      capabilities: { inbox: true, publish: false },
      grantedScopes: ["pages_show_list", "pages_messaging", "pages_manage_metadata"],
    });
  });

  it("rejects tampered state without reading the workspace or connecting", async () => {
    const state = signMetaState({ subAccountId: "sa_1", uid: "uid_9", inbox: true, publish: false });
    const forged = `${Buffer.from(JSON.stringify({ sa: "sa_other", u: "uid_9", i: 1, t: Date.now() })).toString("base64url")}.${state.split(".")[1]}`;
    const res = await call(`code=abc&state=${encodeURIComponent(forged)}`);
    expect(res.headers.get("location")).toContain("/agency?meta=bad_state");
    expect(docGet).not.toHaveBeenCalled();
    expect(finalize).not.toHaveBeenCalled();
  });

  it("rejects a missing state", async () => {
    const res = await call("code=abc");
    expect(res.headers.get("location")).toContain("meta=bad_state");
    expect(finalize).not.toHaveBeenCalled();
  });

  it("rejects a different signed-in user than the one who started", async () => {
    const state = signMetaState({ subAccountId: "sa_1", uid: "uid_9", inbox: true, publish: false });
    const res = await call(`code=abc&state=${encodeURIComponent(state)}`, "uid_attacker");
    expect(res.headers.get("location")).toContain("meta=bad_state");
    expect(finalize).not.toHaveBeenCalled();
  });

  it("does not connect when the admin cancels on Facebook", async () => {
    const state = signMetaState({ subAccountId: "sa_1", uid: "uid_9", inbox: true, publish: false });
    const res = await call(`error=access_denied&state=${encodeURIComponent(state)}`);
    expect(res.headers.get("location")).toContain("meta=cancelled");
    expect(finalize).not.toHaveBeenCalled();
  });
});
