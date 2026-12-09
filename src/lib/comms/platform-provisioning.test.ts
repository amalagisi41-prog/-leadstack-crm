import { describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));

const created = vi.hoisted(() => ({ calls: [] as unknown[], sid: "AC00000000000000000000000000001234" }));
vi.mock("twilio", () => ({
  default: vi.fn((key: string, secret: string, opts: { accountSid: string }) => ({
    _args: [key, secret, opts],
    api: {
      v2010: {
        accounts: {
          create: async (params: unknown) => {
            created.calls.push(params);
            return { sid: created.sid };
          },
        },
      },
    },
  })),
}));

import { createWorkspaceSubaccount, provisioningAvailability, sidLast4 } from "./platform-provisioning";

const creds = {
  TWILIO_ACCOUNT_SID: "AC11111111111111111111111111115678",
  TWILIO_API_KEY_SID: "SKsecretvalueone",
  TWILIO_API_KEY_SECRET: "secretvaluetwoDoNotLeak",
};

describe("provisioning availability", () => {
  it("is unavailable by default, even with credentials", () => {
    expect(provisioningAvailability(creds).available).toBe(false);
  });
  it("is unavailable when enabled but credentials are missing", () => {
    const r = provisioningAvailability({ TWILIO_PROVISIONING_ENABLED: "1" });
    expect(r.available).toBe(false);
    expect(r.reason).toContain("TWILIO_ACCOUNT_SID");
  });
  it("is available only when the flag is 1 and all three values are set", () => {
    expect(provisioningAvailability({ ...creds, TWILIO_PROVISIONING_ENABLED: "1" }).available).toBe(true);
  });
});

describe("createWorkspaceSubaccount", () => {
  it("refuses to run while the flag is off, and makes no call", async () => {
    created.calls.length = 0;
    await expect(createWorkspaceSubaccount("Test", creds)).rejects.toThrow("not live yet");
    expect(created.calls).toHaveLength(0);
  });
  it("creates one subaccount and returns only the last four characters", async () => {
    created.calls.length = 0;
    const out = await createWorkspaceSubaccount("Test Realty", { ...creds, TWILIO_PROVISIONING_ENABLED: "1" });
    expect(created.calls).toEqual([{ friendlyName: "AgentStack workspace: Test Realty" }]);
    expect(out).toEqual({ sidLast4: "…1234" });
    expect(JSON.stringify(out)).not.toContain("AC0000");
  });
});

describe("sidLast4", () => {
  it("never exposes more than four characters", () => {
    expect(sidLast4("AC00000000000000000000000000001234")).toBe("…1234");
  });
});
