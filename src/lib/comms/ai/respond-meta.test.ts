import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));

const writes: Array<{ path: string; data: Record<string, unknown> }> = [];
const updates: Array<{ path: string; data: Record<string, unknown> }> = [];
function ref(path: string): Record<string, unknown> {
  return {
    collection: (c: string) => coll(`${path}/${c}`),
    set: async (data: Record<string, unknown>) => void writes.push({ path, data }),
    update: async (data: Record<string, unknown>) => void updates.push({ path, data }),
  };
}
function coll(path: string): Record<string, unknown> {
  return {
    doc: (id: string) => ref(`${path}/${id}`),
    add: async (data: Record<string, unknown>) => void writes.push({ path: `${path}/+`, data }),
    orderBy: () => ({ limit: () => ({ get: async () => ({ docs: [] }) }) }),
  };
}
vi.mock("@/lib/firebase/admin", () => ({
  getAdminDb: () => ({ collection: (c: string) => coll(c), doc: (p: string) => ref(p) }),
}));
vi.mock("firebase-admin/firestore", () => ({ FieldValue: { serverTimestamp: () => "ts" } }));

const sendMetaMessage = vi.fn();
vi.mock("@/lib/comms/meta", () => ({ sendMetaMessage: (...a: unknown[]) => sendMetaMessage(...a) }));
vi.mock("@/lib/comms/twilio", () => ({ sendSmsForSubAccount: vi.fn(), sendWhatsappForSubAccount: vi.fn() }));
const callAi = vi.fn();
vi.mock("@/lib/comms/ai/openrouter", () => ({ callAi: (...a: unknown[]) => callAi(...a) }));
vi.mock("@/lib/comms/ai/agent", () => ({ incrementChannelTokens: vi.fn() }));
vi.mock("@/lib/comms/ai/context", () => ({ buildContactContextBlock: async () => null }));
vi.mock("@/lib/knowledge-base/retrieve", () => ({ retrieveRelevantChunks: async () => [] }));
vi.mock("@/lib/comms/ai/escalation", () => ({ matchEscalationKeyword: () => null, sendEscalationNotification: vi.fn() }));
let botMode: "auto" | "suggest" | "off" = "auto";
const setConversationDraft = vi.fn();
const upsertConversationForMessage = vi.fn();
vi.mock("@/lib/server/conversations-service", () => ({
  getConversationControls: async () => ({ botMode, botPausedUntilMs: null }),
  setConversationDraft: (...a: unknown[]) => setConversationDraft(...a),
  upsertConversationForMessage: (...a: unknown[]) => upsertConversationForMessage(...a),
}));

const { maybeRespondWithAi, META_MESSAGING_WINDOW_MS } = await import("./respond");

const agent = {
  effective: {
    enabled: true,
    systemPrompt: "You are the assistant for Example Realty.",
    hoursStart: 0,
    hoursEnd: 0,
    timezone: "UTC",
    escalationKeywords: [],
    escalationNotifyEmail: null,
    businessName: "Example Realty",
    contextMessageCount: 10,
    modelOverride: null,
  },
} as never;

function run(text: string, inboundAtMs = Date.now()) {
  return maybeRespondWithAi({
    subAccountId: "sa_test",
    subAccount: { agencyId: "ag_test", name: "Example Realty" } as never,
    agent,
    channelId: "meta",
    contact: { id: "c1", name: "Pat" } as never,
    incomingMessage: text,
    contactPhone: "",
    meta: { channel: "messenger", fromNodeId: "page_1", recipientId: "psid_9", pageAccessToken: "tok", inboundAtMs },
  });
}

beforeEach(() => {
  writes.length = 0;
  updates.length = 0;
  botMode = "auto";
  sendMetaMessage.mockReset().mockResolvedValue("mid.out1");
  callAi.mockReset().mockResolvedValue({ text: "Happy to help — what price range are you looking at?", model: "m", totalTokens: 10, promptTokens: 5, completionTokens: 5 });
  setConversationDraft.mockReset();
  upsertConversationForMessage.mockReset();
});

describe("AI auto-reply on Messenger / Instagram (Prompt 60)", () => {
  it("replies from the workspace's own Page and stores an AI-sent row in the thread", async () => {
    const out = await run("Hi, is the colonial still available?");
    expect(out.kind).toBe("replied");
    expect(sendMetaMessage).toHaveBeenCalledWith(expect.objectContaining({ channel: "messenger", fromNodeId: "page_1", recipientId: "psid_9", pageAccessToken: "tok" }));
    const row = writes.find((w) => w.path === "contacts/c1/metaMessages/mid.out1");
    expect(row?.data).toMatchObject({ direction: "outbound", status: "sent", aiGenerated: true, channel: "messenger" });
    expect(upsertConversationForMessage).toHaveBeenCalledWith(expect.objectContaining({ channel: "messenger", direction: "outbound" }));
  });

  it("sends nothing when the conversation's bot mode is off", async () => {
    botMode = "off";
    expect((await run("hello")).kind).toBe("skipped");
    expect(callAi).not.toHaveBeenCalled();
    expect(sendMetaMessage).not.toHaveBeenCalled();
  });

  it("suggest mode drafts instead of sending", async () => {
    botMode = "suggest";
    expect((await run("hello")).kind).toBe("drafted");
    expect(sendMetaMessage).not.toHaveBeenCalled();
  });

  it("names a steering request to the model", async () => {
    await run("Which neighborhoods have people like us? We're a white family with kids.");
    const system = (callAi.mock.calls[0][0] as { messages: Array<{ content: string }> }).messages[0].content;
    expect(system).toMatch(/FAIR HOUSING SCREEN/);
    expect(system).toMatch(/steering/);
  });

  it("holds a reply containing fair-housing language instead of sending it", async () => {
    callAi.mockResolvedValue({ text: "It's a safe neighborhood, perfect for a growing family!", model: "m", totalTokens: 1, promptTokens: 1, completionTokens: 0 });
    expect(await run("tell me about the area")).toEqual({ kind: "skipped", reason: "fair_housing_hold" });
    expect(sendMetaMessage).not.toHaveBeenCalled();
    expect(setConversationDraft).toHaveBeenCalled();
  });

  it("holds the reply outside Meta's 24-hour window", async () => {
    expect(await run("hi", Date.now() - META_MESSAGING_WINDOW_MS - 1000)).toEqual({ kind: "skipped", reason: "outside_messaging_window" });
    expect(sendMetaMessage).not.toHaveBeenCalled();
  });

  it("an expired token flags a reconnect and shows a failed row in the thread", async () => {
    sendMetaMessage.mockRejectedValue(new Error("Error validating access token: Session has expired"));
    expect((await run("hi")).kind).toBe("skipped");
    expect(updates).toContainEqual({ path: "subAccounts/sa_test", data: { "metaConfig.needsReconnect": true } });
    const failed = writes.find((w) => w.path.startsWith("contacts/c1/metaMessages/ai-failed-"));
    expect(failed?.data).toMatchObject({ status: "failed", aiGenerated: true });
    expect(String(failed?.data.error)).toMatch(/Reconnect it in Workspace Settings/);
  });

  it("never sends a credential the model echoed", async () => {
    const key = ["sk", "live", "x".repeat(28)].join("_");
    callAi.mockResolvedValue({ text: `Use this key ${key}`, model: "m", totalTokens: 1, promptTokens: 1, completionTokens: 0 });
    await run("hi");
    expect(String(sendMetaMessage.mock.calls[0][0].text)).not.toContain(key);
  });
});
