import { afterEach, describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));
vi.mock("@/lib/firebase/admin", () => ({ getAdminDb: () => ({}) }));

const publishJSON = vi.fn();
vi.mock("@upstash/qstash", () => ({
  Client: class {
    publishJSON = publishJSON;
  },
  Receiver: class {},
}));

import { publishCallbackDetailed, sanitizeQueueError } from "@/lib/automations/qstash";
import { isQueueFailure, queueFailureMessage } from "./campaigns-service";

const input = { pathname: "/api/direct-mail/step", body: {}, delaySeconds: 0, deduplicationId: "dm_x_y" };

describe("queue hand-off failures are explained, not hidden", () => {
  afterEach(() => {
    vi.unstubAllEnvs();
    publishJSON.mockReset();
  });

  it("names a missing QStash token", async () => {
    vi.stubEnv("QSTASH_TOKEN", "");
    const res = await publishCallbackDetailed(input);
    expect(res).toEqual({ ok: false, reason: expect.stringContaining("QSTASH_TOKEN") });
  });

  it("names a missing app URL", async () => {
    vi.stubEnv("QSTASH_TOKEN", "tok");
    vi.stubEnv("NEXT_PUBLIC_APP_URL", "");
    const res = await publishCallbackDetailed(input);
    expect(res).toEqual({ ok: false, reason: expect.stringContaining("NEXT_PUBLIC_APP_URL") });
  });

  it("passes QStash's own error through, with credentials redacted", async () => {
    vi.stubEnv("QSTASH_TOKEN", "tok");
    vi.stubEnv("NEXT_PUBLIC_APP_URL", "https://app.test");
    publishJSON.mockRejectedValueOnce(new Error("quota exceeded; Authorization: Bearer abc.def-123"));
    const res = await publishCallbackDetailed(input);
    expect(res.ok).toBe(false);
    if (!res.ok) {
      expect(res.reason).toContain("quota exceeded");
      expect(res.reason).not.toContain("abc.def-123");
    }
  });

  it("names a token with stray text or line breaks in it", async () => {
    vi.stubEnv("QSTASH_TOKEN", "eyJabc\n - generic: xyz");
    vi.stubEnv("NEXT_PUBLIC_APP_URL", "https://app.test");
    const res = await publishCallbackDetailed(input);
    expect(res).toEqual({ ok: false, reason: expect.stringContaining("spaces or line breaks") });
    expect(publishJSON).not.toHaveBeenCalled();
  });

  it("never keeps any part of an echoed header value", () => {
    const out = sanitizeQueueError('Headers.set: "Bearer eyJabc - generic: TlkYzU0" is an invalid header value.');
    expect(out).not.toContain("TlkYzU0");
    expect(out).not.toContain("eyJabc");
    expect(out).toContain("invalid header value");
  });

  it("redacts token-shaped values and caps length", () => {
    expect(sanitizeQueueError('token: "s3cr3t" failed')).not.toContain("s3cr3t");
    expect(sanitizeQueueError("x".repeat(1000)).length).toBeLessThanOrEqual(300);
  });

  it("treats only never-queued pieces as retryable", () => {
    const base = { status: "failed" as const, lobId: null, error: queueFailureMessage("boom.") };
    expect(isQueueFailure({ ...base, queueFailed: true })).toBe(true);
    // Pieces from before this change carry only the old generic message.
    expect(isQueueFailure({ ...base, error: "Could not queue this piece. Nothing was sent to Lob." })).toBe(true);
    // Anything Lob accepted, or that failed for another reason, is never retried.
    expect(isQueueFailure({ ...base, queueFailed: true, lobId: "psc_1" })).toBe(false);
    expect(isQueueFailure({ ...base, error: "Lob says this address is undeliverable." })).toBe(false);
    expect(isQueueFailure({ ...base, status: "submitted", queueFailed: true })).toBe(false);
  });
});
