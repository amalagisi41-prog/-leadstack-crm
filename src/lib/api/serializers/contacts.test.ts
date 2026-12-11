import { describe, expect, it } from "vitest";
import { parseContactCreate, parseContactPatch } from "./contacts";

describe("parseContactCreate opt-outs", () => {
  it("defaults both opt-outs to false", () => {
    const r = parseContactCreate({ name: "Pat Example" });
    expect(r.ok).toBe(true);
    expect(r.value?.smsOptedOut).toBe(false);
    expect(r.value?.emailOptedOut).toBe(false);
  });

  it("records an SMS opt-out supplied at creation", () => {
    const r = parseContactCreate({ name: "Pat Example", sms_opted_out: true, email_opted_out: false });
    expect(r.value?.smsOptedOut).toBe(true);
    expect(r.value?.emailOptedOut).toBe(false);
  });

  it("rejects non-boolean opt-out values", () => {
    const r = parseContactCreate({ name: "Pat Example", sms_opted_out: "yes" });
    expect(r.ok).toBe(false);
    expect(r.error).toMatch(/sms_opted_out/);
  });
});

describe("parseContactPatch opt-outs", () => {
  it("allows opting a contact out", () => {
    const r = parseContactPatch({ sms_opted_out: true, email_opted_out: true });
    expect(r.ok).toBe(true);
    expect(r.value).toMatchObject({ smsOptedOut: true, emailOptedOut: true });
  });

  it("refuses to opt a contact back in", () => {
    const sms = parseContactPatch({ sms_opted_out: false });
    expect(sms.ok).toBe(false);
    expect(sms.error).toMatch(/only be set to true/);
    expect(parseContactPatch({ email_opted_out: false }).ok).toBe(false);
  });

  it("leaves opt-outs untouched when omitted", () => {
    const r = parseContactPatch({ name: "New Name" });
    expect(r.value).not.toHaveProperty("smsOptedOut");
    expect(r.value).not.toHaveProperty("emailOptedOut");
  });
});
