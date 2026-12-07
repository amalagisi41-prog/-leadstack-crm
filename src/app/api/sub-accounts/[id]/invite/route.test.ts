import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));
vi.mock("firebase-admin/firestore", () => ({ FieldValue: { serverTimestamp: () => "ts" } }));
let sendImpl: () => Promise<unknown> = async () => ({});
let sendCalls = 0;
vi.mock("@/lib/comms/resend", () => ({
  emailIsConfigured: () => !!process.env.RESEND_API_KEY?.trim() && !!process.env.EMAIL_FROM?.trim(),
  sendEmail: () => { sendCalls++; return sendImpl(); },
}));
vi.mock("@/lib/comms/google-workspace", () => ({ googleWorkspaceIsConfigured: () => false }));
vi.mock("@/lib/api/webhooks/dispatch", () => ({ emitWebhookEvent: vi.fn() }));
vi.mock("@/lib/auth/require-tenancy", () => ({ requireSubAccountAdmin: async () => ({ uid: "owner" }) }));
const emptyQuery = { where: () => emptyQuery, limit: () => emptyQuery, get: async () => ({ empty: true, docs: [] }) };
vi.mock("@/lib/firebase/admin", () => ({
  getAdminAuth: () => ({ getUserByEmail: async () => { throw Object.assign(new Error("nf"), { code: "auth/user-not-found" }); } }),
  getAdminDb: () => ({
    doc: () => ({ get: async () => ({ exists: true, data: () => ({ name: "Example Realty", agencyId: "ag" }) }) }),
    collection: () => ({ ...emptyQuery, add: async () => ({ id: "inv1" }) }),
  }),
}));

const { POST } = await import("./route");
const call = () =>
  POST(new Request("http://x/api", { method: "POST", body: JSON.stringify({ email: "new.agent@example.com", role: "collaborator" }) }), {
    params: Promise.resolve({ id: "sa1" }),
  }).then((r) => r.json());

const saved = { key: process.env.RESEND_API_KEY, from: process.env.EMAIL_FROM };
beforeEach(() => { sendCalls = 0; sendImpl = async () => ({}); });
afterEach(() => {
  process.env.RESEND_API_KEY = saved.key ?? "";
  process.env.EMAIL_FROM = saved.from ?? "";
});

describe("invite email: the reason is never hidden", () => {
  it("names the missing setting when email isn't configured", async () => {
    process.env.RESEND_API_KEY = "re_set";
    process.env.EMAIL_FROM = "";
    const r = await call();
    expect(r.mailed).toBe(false);
    expect(r.mailError).toBe("Email sending isn't set up on this deployment (EMAIL_FROM not set).");
    expect(sendCalls).toBe(0);
  });
  it("passes the provider's rejection through", async () => {
    process.env.RESEND_API_KEY = "re_set";
    process.env.EMAIL_FROM = "AgentStack <hello@mail.example.com>";
    sendImpl = async () => { throw new Error("The example.com domain is not verified."); };
    const r = await call();
    expect(r.mailError).toBe("Resend rejected the email: The example.com domain is not verified.");
  });
  it("reports mailed when the send succeeds", async () => {
    process.env.RESEND_API_KEY = "re_set";
    process.env.EMAIL_FROM = "AgentStack <hello@mail.example.com>";
    sendImpl = async () => ({ id: "e1" });
    const r = await call();
    expect(r).toMatchObject({ mailed: true, mailError: null });
  });
});
