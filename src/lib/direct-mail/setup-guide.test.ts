import { describe, expect, it } from "vitest";
import {
  checkKeyInput,
  classifyLobKeyError,
  computeDirectMailSetup,
  directMailConnectionState,
  containsApiKey,
  directMailSetupContext,
  FAILURE_FIXES,
  redactApiKeys,
  REDACTED_KEY,
} from "./setup-guide";

const paths = { settings: "/sa/x/dashboard/settings", newCampaign: "/sa/x/marketing/direct-mail" };
const statusOf = (p: ReturnType<typeof computeDirectMailSetup>, id: string) => p.steps.find((s) => s.id === id)!.status;

describe("Direct Mail setup state", () => {
  it("summarizes the exact checklist state for the Connect card and Zack", () => {
    const empty = computeDirectMailSetup({}, paths);
    expect(directMailConnectionState(empty)).toBe("not_connected");

    const testOnly = computeDirectMailSetup({ connected: true, testKeyLast4: "ab12" }, paths);
    expect(directMailConnectionState(testOnly)).toBe("test");

    const liveReady = computeDirectMailSetup({
      connected: true,
      testKeyLast4: "ab12",
      liveKeyLast4: "cd34",
      webhookVerified: true,
    }, paths);
    expect(directMailConnectionState(liveReady)).toBe("connected");

    const failed = computeDirectMailSetup({
      lastConnectionError: { field: "testApiKey", code: "key_rejected", message: "Rejected", at: "2026-12-05T00:00:00.000Z" },
    }, paths);
    expect(directMailConnectionState(failed)).toBe("needs_attention");
  });

  it("starts at creating the Lob account", () => {
    const p = computeDirectMailSetup({}, paths);
    expect(p.currentStepId).toBe("account");
    expect(p.hasFailure).toBe(false);
    expect(p.steps.map((s) => s.id)).toEqual(["account", "payment", "test_key", "webhook", "test_campaign", "live_key"]);
  });

  it("never shows a hand-confirmed step as verified", () => {
    const a = { byUid: "u", byEmail: "a@example.test", at: "2026-12-05T00:00:00.000Z" };
    const p = computeDirectMailSetup({ attestations: { account: a, payment: a } }, paths);
    expect(statusOf(p, "account")).toBe("confirmed");
    expect(statusOf(p, "payment")).toBe("confirmed");
    expect(p.steps[0].evidence).toMatch(/can't check this in Lob/);
    expect(p.currentStepId).toBe("test_key");
  });

  it("treats an accepted Test key as proof the account exists", () => {
    const p = computeDirectMailSetup({ connected: true, testKeyLast4: "ab12" }, paths);
    expect(statusOf(p, "account")).toBe("done");
    expect(statusOf(p, "test_key")).toBe("done");
    expect(p.steps.find((s) => s.id === "test_key")!.evidence).toContain("ab12");
  });

  it("names the exact failure and its fix", () => {
    const p = computeDirectMailSetup(
      { lastConnectionError: { field: "testApiKey", code: "key_is_publishable", message: "That's a Publishable key, not a Secret key.", at: "2026-12-05T00:00:00.000Z" } },
      paths,
    );
    const step = p.steps.find((s) => s.id === "test_key")!;
    expect(step.status).toBe("failed");
    expect(step.fix).toBe(FAILURE_FIXES.key_is_publishable);
    expect(p.hasFailure).toBe(true);
  });

  it("waits, rather than claims success, until a signed Lob event arrives", () => {
    const base = { connected: true, testKeyLast4: "ab12", testWebhookSecretSet: true };
    expect(statusOf(computeDirectMailSetup(base, paths), "webhook")).toBe("waiting");
    const debuggerOnly = computeDirectMailSetup({ ...base, lastDebuggerEventAt: "2026-12-05T00:00:00.000Z" }, paths);
    expect(statusOf(debuggerOnly, "webhook")).toBe("waiting");
    expect(debuggerOnly.steps.find((s) => s.id === "webhook")!.evidence).toMatch(/can't confirm your secret/);
    expect(statusOf(computeDirectMailSetup({ ...base, webhookVerified: true }, paths), "webhook")).toBe("done");
  });

  it("flags a signature mismatch and a silent webhook as failures with fixes", () => {
    const base = { connected: true, testKeyLast4: "ab12", testWebhookSecretSet: true };
    const bad = computeDirectMailSetup({ ...base, lastWebhookProblem: { code: "webhook_bad_signature", at: "x" } }, paths);
    expect(bad.steps.find((s) => s.id === "webhook")!.fix).toBe(FAILURE_FIXES.webhook_bad_signature);
    const silent = computeDirectMailSetup(
      { ...base, testCampaignSentAt: "2026-12-05T00:00:00.000Z", now: Date.parse("2026-12-05T00:30:00.000Z") },
      paths,
    );
    expect(silent.steps.find((s) => s.id === "webhook")!.failureCode).toBe("webhook_no_events");
  });
});

describe("key input checks", () => {
  it("names spaces, publishable keys, and the wrong environment", () => {
    expect(checkKeyInput("test", "test_abcdefghijkl mnop")).toMatchObject({ ok: false, code: "key_has_spaces" });
    expect(checkKeyInput("test", "test_pub_abcdefghijklmnop")).toMatchObject({ ok: false, code: "key_is_publishable" });
    expect(checkKeyInput("test", "live_abcdefghijklmnop")).toMatchObject({ ok: false, code: "key_wrong_environment" });
    expect(checkKeyInput("live", "test_abcdefghijklmnop")).toMatchObject({ ok: false, code: "key_wrong_environment" });
    expect(checkKeyInput("test", "hello")).toMatchObject({ ok: false, code: "key_unrecognised" });
    expect(checkKeyInput("test", "  test_abcdefghijklmnop \n")).toEqual({ ok: true, key: "test_abcdefghijklmnop" });
  });

  it("maps a Live key without a payment method to the billing fix", () => {
    expect(classifyLobKeyError("live", 403, "Live API keys can only be used for the /v1/us_verifications endpoint unless there is a payment method on file").code).toBe("live_needs_payment");
    expect(classifyLobKeyError("test", 401, "Your API key is not valid.").code).toBe("key_rejected");
    expect(classifyLobKeyError("test", 0, "x").code).toBe("lob_unreachable");
  });
});

describe("keys never accepted in chat", () => {
  it("detects and removes Lob and other secret keys", () => {
    const msg = "here it is test_abcdefghijklmnop1234 thanks";
    expect(containsApiKey(msg)).toBe(true);
    expect(redactApiKeys(msg)).toBe(`here it is ${REDACTED_KEY} thanks`);
    expect(containsApiKey(redactApiKeys(msg))).toBe(true);
    expect(containsApiKey("my test key isn't working")).toBe(false);
    expect(containsApiKey("what's the live_key field?")).toBe(false);
  });
});

describe("Zack's context", () => {
  it("gives only the current step's clicks and the real webhook URL", () => {
    const p = computeDirectMailSetup({ connected: true, testKeyLast4: "ab12" }, paths);
    const ctx = directMailSetupContext(p, { webhookUrl: "https://app.test/api/webhooks/lob/x" });
    // Prompt 70 A1: the webhook address (it carries the workspace id) never reaches Zack.
    expect(ctx).not.toContain("https://app.test/api/webhooks/lob/x");
    expect(ctx).toMatch(/shown masked in step 4/);
    expect(ctx.match(/CURRENT STEP\. Exact steps/g)).toHaveLength(1);
    expect(ctx).toMatch(/NEVER accept an API key/);
  });
});

describe("claims that disagree with the live state", () => {
  const p = computeDirectMailSetup({ connected: true, testKeyLast4: "ab12", webhookVerified: true }, paths);
  it("corrects a claim the state doesn't support", async () => {
    const { claimConflicts } = await import("./setup-guide");
    const out = claimConflicts("I already added the live key, can I send for real now?", p);
    expect(out).toHaveLength(1);
    expect(out[0]).toMatch(/live key.*No Live key yet/i);
  });
  it("stays quiet for questions and for claims the state supports", async () => {
    const { claimConflicts } = await import("./setup-guide");
    expect(claimConflicts("How do I add the live key?", p)).toEqual([]);
    expect(claimConflicts("I added the test key", p)).toEqual([]);
    expect(claimConflicts("I've set up the webhook", p)).toEqual([]);
  });
});

describe("Direct Mail answers are finished in code", () => {
  it("states a correction once, even when the model repeats it", async () => {
    const { finishDirectMailAnswer } = await import("./setup-guide");
    const c = "You mentioned your Lob Live key is done, but AgentStack shows: No Live key yet.";
    const out = finishDirectMailAnswer([c], `${c}\n\n${c} The state wins.\n\nAdd a payment method first.`);
    expect(out.split(c)).toHaveLength(2);
    expect(out).toMatch(/^You mentioned/);
    expect(out).toContain("Add a payment method first.");
  });
  it("rewrites menu paths that don't exist", async () => {
    const { finishDirectMailAnswer } = await import("./setup-guide");
    expect(finishDirectMailAnswer([], "Open Connect & Set Up → Settings and paste the key.")).toBe(
      "Open Workspace Settings → Direct Mail and paste the key.",
    );
    expect(finishDirectMailAnswer([], "Go to Settings → Direct Mail.")).toBe("Go to Workspace Settings → Direct Mail.");
    expect(finishDirectMailAnswer([], "Go to Workspace Settings → Direct Mail.")).toBe("Go to Workspace Settings → Direct Mail.");
  });
});

describe("Zack never places proof approval in Lob", () => {
  it("rewrites the wrong claim to the exact sentence, keeping list structure", async () => {
    const { finishDirectMailAnswer, PROOF_SENTENCE } = await import("./setup-guide");
    const out = finishDirectMailAnswer(
      [],
      "2. Connect your Live key.\n3. **Get your proof approved by Lob** — When you create a Live campaign in AgentStack, Lob will render a proof. You'll approve it in Lob before mail prints.\n\nWhich step first?",
    );
    expect(out).toContain(PROOF_SENTENCE);
    expect(out).toContain("At step 5 of the campaign builder");
    expect(out).not.toContain("3. **Approve");
    expect(out).not.toMatch(/approved by Lob/);
    expect(out).toContain(PROOF_SENTENCE);
    expect(out).not.toMatch(/approve it in Lob/);
    expect(out.split(PROOF_SENTENCE)).toHaveLength(2);
    expect(out).toContain("Which step first?");
  });
  it("leaves unrelated Lob sentences alone", async () => {
    const { finishDirectMailAnswer } = await import("./setup-guide");
    const t = "Lob won't let Live keys send mail until a payment method is on file.";
    expect(finishDirectMailAnswer([], t)).toBe(t);
  });
});
