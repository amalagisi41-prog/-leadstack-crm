import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { META_STATE_TTL_MS, metaRedirectUri, metaScopeList, signMetaState, verifyMetaState } from "./meta";
import { splitRequestedScopes } from "./meta-capabilities";

const env = { ...process.env };
beforeEach(() => {
  process.env.AUTOMATIONS_TOKEN_SECRET = "test-secret-for-meta-state";
  process.env.NEXT_PUBLIC_APP_URL = "https://app.example.com/";
});
afterEach(() => {
  process.env = { ...env };
});

const base = { subAccountId: "sa_123", uid: "uid_9", inbox: true, publish: false };

describe("Meta OAuth state", () => {
  it("round-trips the workspace, admin and requested features", () => {
    const r = verifyMetaState(signMetaState(base));
    expect(r.ok).toBe(true);
    if (r.ok) expect(r.state).toMatchObject(base);
  });

  it("rejects missing, unsigned and malformed state", () => {
    expect(verifyMetaState(null)).toEqual({ ok: false, reason: "malformed" });
    expect(verifyMetaState("")).toEqual({ ok: false, reason: "malformed" });
    const payload = Buffer.from(JSON.stringify({ sa: "sa_123", u: "uid_9", t: Date.now() })).toString("base64url");
    expect(verifyMetaState(payload).ok).toBe(false);
    expect(verifyMetaState(`${payload}.`).ok).toBe(false);
  });

  it("rejects a tampered workspace even with the original signature", () => {
    const [, sig] = signMetaState(base).split(".");
    const forged = Buffer.from(JSON.stringify({ sa: "sa_victim", u: "uid_9", i: 1, p: 1, t: Date.now(), n: "x" })).toString("base64url");
    expect(verifyMetaState(`${forged}.${sig}`)).toEqual({ ok: false, reason: "bad_signature" });
  });

  it("rejects state signed with a different secret", () => {
    const s = signMetaState(base);
    process.env.AUTOMATIONS_TOKEN_SECRET = "rotated";
    expect(verifyMetaState(s)).toEqual({ ok: false, reason: "bad_signature" });
  });

  it("expires after the TTL", () => {
    const iat = Date.now() - META_STATE_TTL_MS - 1;
    expect(verifyMetaState(signMetaState({ ...base, iat }))).toEqual({ ok: false, reason: "expired" });
  });

  it("refuses to sign without a secret", () => {
    delete process.env.AUTOMATIONS_TOKEN_SECRET;
    expect(() => signMetaState(base)).toThrow();
  });
});

describe("one stable redirect URI", () => {
  it("never contains a workspace id", () => {
    expect(metaRedirectUri()).toBe("https://app.example.com/api/oauth/meta/callback");
  });
});

describe("permissions follow the enabled features", () => {
  it("inbox only: discovery + messaging, no publishing", () => {
    const s = metaScopeList({ inbox: true, publish: false });
    expect(s).toContain("pages_messaging");
    expect(s).not.toContain("pages_manage_posts");
    expect(s).not.toContain("instagram_content_publish");
  });
  it("Social Planner only: discovery + publishing, no messaging", () => {
    const s = metaScopeList({ inbox: false, publish: true });
    expect(s).toContain("pages_manage_posts");
    expect(s).not.toContain("pages_messaging");
    expect(s).not.toContain("instagram_manage_messages");
  });
  it("records exactly what was granted and declined of what we asked for", () => {
    const requested = metaScopeList({ inbox: true, publish: true }).split(",");
    const out = splitRequestedScopes(requested, new Set(["pages_show_list", "pages_messaging", "user_birthday"]));
    expect(out.grantedScopes).toEqual(["pages_show_list", "pages_messaging"]);
    expect(out.declinedScopes).toContain("pages_manage_posts");
    expect(out.grantedScopes).not.toContain("user_birthday");
  });
});
