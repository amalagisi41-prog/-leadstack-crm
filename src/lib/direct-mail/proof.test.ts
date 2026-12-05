import { describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));
vi.mock("@/lib/firebase/admin", () => ({ getAdminDb: () => ({}) }));
vi.mock("@/lib/comms/sub-account-secrets", () => ({ loadLobSecrets: vi.fn() }));

import { designFingerprint, proofGate } from "./proof";
import { createLobProofPiece } from "./lob-client";
import type { MailMergeVars } from "./templates";
import type { MailProof } from "@/types/direct-mail";

const vars: MailMergeVars = {
  recipient_name: "Pat",
  property_address: "1 Example St, Exampletown, CT",
  sold_price: "Sold for $1",
  photo_url: "https://example.test/photo.jpg",
  agent_name: "Alex Agent",
  brokerage: "Example Realty",
  agent_phone: "555-0100",
  agent_website: "https://example.test",
  offer_line: "",
  brokerage_disclosure: "",
};
const campaign = { templateKey: "just_sold_postcard" as const, format: "postcard_4x6" as const, landingUrl: "https://example.test/sold/" };
const sender = { name: "Alex Agent", line1: "1 Office Rd", city: "Exampletown", state: "CT", zip: "06900" };
const fp = designFingerprint({ campaign, vars, sender });

const proof = (over: Partial<MailProof> = {}): MailProof => ({
  lobId: "psc_proof1",
  fingerprint: fp,
  status: "ready",
  pageImages: ["https://example.test/front.png", "https://example.test/back.png"],
  pdfUrl: null,
  error: null,
  createdAt: "2026-12-05T00:00:00.000Z",
  renderedAt: "2026-12-05T00:00:05.000Z",
  ...over,
});
const approval = { fingerprint: fp, lobProofId: "psc_proof1", approvedByUid: "u1", approvedByEmail: "a@example.test", approvedAt: "2026-12-05T00:01:00.000Z" };

describe("proof fingerprint", () => {
  it("ignores the recipient but changes with anything that prints", () => {
    expect(designFingerprint({ campaign, vars: { ...vars, recipient_name: "Someone Else" }, sender })).toBe(fp);
    expect(designFingerprint({ campaign, vars: { ...vars, sold_price: "Sold for $2" }, sender })).not.toBe(fp);
    expect(designFingerprint({ campaign, vars: { ...vars, photo_url: "https://example.test/other.jpg" }, sender })).not.toBe(fp);
    expect(designFingerprint({ campaign: { ...campaign, landingUrl: "https://example.test/other/" }, vars, sender })).not.toBe(fp);
    expect(designFingerprint({ campaign, vars, sender: { ...sender, line1: "2 Office Rd" } })).not.toBe(fp);
    expect(designFingerprint({ campaign: { ...campaign, templateKey: "seller_farm_postcard" }, vars, sender })).not.toBe(fp);
  });
});

describe("live-send proof gate", () => {
  it("blocks with no proof", () => {
    expect(proofGate({ proof: null, proofApproval: null }, fp).approved).toBe(false);
  });
  it("blocks while Lob is still rendering", () => {
    const g = proofGate({ proof: proof({ status: "rendering" }), proofApproval: null }, fp);
    expect(g).toEqual({ approved: false, reason: expect.stringContaining("rendering") });
  });
  it("blocks a rendered proof nobody approved", () => {
    const g = proofGate({ proof: proof(), proofApproval: null }, fp);
    expect(g).toEqual({ approved: false, reason: expect.stringContaining("Approve") });
  });
  it("allows only an approval of this exact proof and design", () => {
    expect(proofGate({ proof: proof(), proofApproval: approval }, fp).approved).toBe(true);
    // Design edited after approval.
    expect(proofGate({ proof: proof(), proofApproval: approval }, "different").approved).toBe(false);
    // Proof re-rendered after approval.
    expect(proofGate({ proof: proof({ lobId: "psc_proof2" }), proofApproval: approval }, fp).approved).toBe(false);
  });
});

describe("proof rendering never uses a Live key", () => {
  it("refuses a live_ key before calling Lob", async () => {
    const fetchSpy = vi.spyOn(globalThis, "fetch");
    await expect(
      createLobProofPiece("live_abcdefghijklmnop", {
        campaignId: "c1",
        format: "postcard_4x6",
        to: sender,
        from: sender,
        front: "<html></html>",
        back: "<html></html>",
        mergeVariables: {},
        qrRedirectUrl: "https://example.test/",
        description: "proof",
        idempotencyKey: "k",
      }),
    ).rejects.toThrow(/Test key/);
    expect(fetchSpy).not.toHaveBeenCalled();
    fetchSpy.mockRestore();
  });
});

describe("fingerprint covers the template markup", () => {
  it("changes when the template's HTML changes, so old approvals re-lock", async () => {
    const { designFingerprint } = await import("./proof");
    const tpl = await import("./templates");
    const input = {
      campaign: { templateKey: "just_sold_postcard", format: "postcard_4x6", landingUrl: "https://example.com/sold" },
      vars: {} as never,
      sender: null,
    } as Parameters<typeof designFingerprint>[0];
    const before = designFingerprint(input);
    const t = (tpl.MAIL_TEMPLATES as Record<string, { front?: string }>).just_sold_postcard;
    const orig = t.front;
    t.front = `${orig}<!-- changed -->`;
    try {
      expect(designFingerprint(input)).not.toBe(before);
    } finally {
      t.front = orig;
    }
    expect(designFingerprint(input)).toBe(before);
  });
});
