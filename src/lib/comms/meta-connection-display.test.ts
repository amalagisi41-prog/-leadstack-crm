import { describe, expect, it } from "vitest";
import { META_GATE_LOCATION, metaFeatureOffCopy, metaGateHref, metaSetupState } from "./meta-connection-display";

const on = { metaInboxEnabledByAgency: true };
const connected = { connected: true, capabilities: { inbox: true, publish: false } };

describe("Meta setup state (one source for the Connect card, guided setup and Zack)", () => {
  it("names missing agency app setup first", () => {
    expect(metaSetupState(on, false)).toBe("not_configured");
    expect(metaSetupState({}, false)).toBe("not_configured");
  });
  it("is never hidden: feature off is its own state", () => {
    expect(metaSetupState({}, true)).toBe("feature_off");
    expect(metaSetupState({}, null)).toBe("feature_off");
    expect(metaSetupState({ metaInboxEnabledByAgency: false, socialPlannerEnabledByAgency: false }, true)).toBe("feature_off");
  });
  it("turning the gate on offers Connect with no other change", () => {
    expect(metaSetupState(on, true)).toBe("connect");
    expect(metaSetupState({ socialPlannerEnabledByAgency: true }, true)).toBe("connect");
  });
  it("connected and needs-reconnect", () => {
    expect(metaSetupState({ ...on, metaConfig: connected }, true)).toBe("connected");
    expect(metaSetupState({ ...on, metaConfig: { ...connected, needsReconnect: true } }, true)).toBe("needs_attention");
  });
  it("feature-off copy names the real control, in plain language", () => {
    for (const owner of [true, false]) {
      const copy = metaFeatureOffCopy(owner);
      expect(copy).toContain(META_GATE_LOCATION);
      expect(copy).not.toMatch(/preview|gate|sub-account id|Messaging & email/i);
    }
    expect(metaGateHref("abc")).toBe("/agency/sub-accounts?manage=abc");
  });
});
