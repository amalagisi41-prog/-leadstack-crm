import { describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));

import { platformTwilioStatus } from "./platform-twilio";

const full = {
  TWILIO_ACCOUNT_SID: "ACxxxxxxxxxxxxxxxxxxxxxxxxxxxx1234",
  TWILIO_API_KEY_SID: "SKsecretidvalue",
  TWILIO_API_KEY_SECRET: "superSecretValueDoNotLeak",
};

describe("platformTwilioStatus", () => {
  it("is not configured and degrades quietly when nothing is set", () => {
    expect(platformTwilioStatus({})).toEqual({
      configured: false,
      missing: ["TWILIO_ACCOUNT_SID", "TWILIO_API_KEY_SID", "TWILIO_API_KEY_SECRET"],
      accountSidMasked: null,
    });
  });

  it("is configured only when all three contract variables are present", () => {
    const status = platformTwilioStatus(full);
    expect(status.configured).toBe(true);
    expect(status.missing).toEqual([]);
    expect(status.accountSidMasked).toBe("…1234");
  });

  it("treats blank values as missing", () => {
    expect(platformTwilioStatus({ ...full, TWILIO_API_KEY_SECRET: "   " })).toMatchObject({
      configured: false,
      missing: ["TWILIO_API_KEY_SECRET"],
    });
  });

  it("ignores the retired auth token and from-number variables", () => {
    const legacy = {
      TWILIO_ACCOUNT_SID: full.TWILIO_ACCOUNT_SID,
      TWILIO_AUTH_TOKEN: "legacy",
      TWILIO_FROM_NUMBER: "+15550000000",
    };
    expect(platformTwilioStatus(legacy).configured).toBe(false);
  });

  it("never returns a secret value", () => {
    expect(JSON.stringify(platformTwilioStatus(full))).not.toContain("superSecretValueDoNotLeak");
    expect(JSON.stringify(platformTwilioStatus(full))).not.toContain("SKsecretidvalue");
  });
});
