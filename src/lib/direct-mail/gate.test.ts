import { afterEach, describe, expect, it, vi } from "vitest";

vi.mock("@/lib/firebase/admin", () => ({ getAdminDb: () => ({}) }));

import { directMailIsLive, pilotAllowlist, subAccountMayUseDirectMail } from "./gate";

describe("Direct Mail pilot gate", () => {
  afterEach(() => {
    vi.unstubAllEnvs();
  });

  it("allows only allowlisted workspaces while pilot-only", () => {
    vi.stubEnv("DIRECT_MAIL_LIVE", "");
    vi.stubEnv("DIRECT_MAIL_PILOT_SUB_ACCOUNT_IDS", " sa_cpg , sa_other ");
    expect(pilotAllowlist()).toEqual(["sa_cpg", "sa_other"]);
    expect(subAccountMayUseDirectMail("sa_cpg")).toBe(true);
    expect(subAccountMayUseDirectMail("sa_random")).toBe(false);
  });

  it("allows nobody when the allowlist is empty and the pilot hasn't passed", () => {
    vi.stubEnv("DIRECT_MAIL_LIVE", "");
    vi.stubEnv("DIRECT_MAIL_PILOT_SUB_ACCOUNT_IDS", "");
    expect(subAccountMayUseDirectMail("sa_cpg")).toBe(false);
  });

  it("opens to every workspace only when explicitly live", () => {
    vi.stubEnv("DIRECT_MAIL_LIVE", "1");
    vi.stubEnv("DIRECT_MAIL_PILOT_SUB_ACCOUNT_IDS", "");
    expect(directMailIsLive()).toBe(true);
    expect(subAccountMayUseDirectMail("anyone")).toBe(true);
    vi.stubEnv("DIRECT_MAIL_LIVE", "true");
    expect(directMailIsLive()).toBe(false);
  });
});
