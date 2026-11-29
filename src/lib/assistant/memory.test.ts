import { describe, expect, it } from "vitest";
import { asksForRecall, checkMemoryFact, memoryContext, recallAnswer, type MemoryEntry } from "./memory";
import { sanitizeZackAction } from "./actions";

const entry = (id: string, fact: string, category: MemoryEntry["category"] = "market"): MemoryEntry => ({
  id, fact, category, source: { type: "user_stated", via: "chat" },
  createdAt: "2026-11-29T00:00:00Z", updatedAt: "2026-11-29T00:00:00Z", history: [],
});

describe("checkMemoryFact — what memory may hold", () => {
  it.each([
    "My farm is Stamford and Darien, $500k–$1.5M",
    "I mostly work with first-time buyers",
    "Text first, never email",
    "My brokerage is Compass; my assistant Dana handles showings",
  ])("accepts %s", (f) => expect(checkMemoryFact(f).ok).toBe(true));

  it.each([
    ["My EIN is 12-3456789", "secret"],
    ["tax id 123456789", "secret"],
    // Built at runtime so no key-shaped literal is committed.
    [`Stripe key ${["sk", "live", "abcdefgh12345678"].join("_")}`, "secret"],
    [`twilio ${"AC" + "0123456789abcdef".repeat(2)}`, "secret"],
    ["card 4242 4242 4242 4242", "secret"],
    ["password is hunter2", "secret"],
    ["SSN 123-45-6789", "secret"],
  ])("refuses secret: %s", (f, reason) => {
    const r = checkMemoryFact(f);
    expect(r.ok).toBe(false);
    if (!r.ok) {
      expect(r.reason).toBe(reason);
      expect(r.message).toMatch(/never stored/);
    }
  });

  it.each([
    "Texting is connected",
    "My A2P registration is approved",
    "We are registered with carriers for A2P",
    "Setup is complete",
    "Review Requests is live",
    "Gmail is connected",
  ])("refuses live state: %s", (f) => {
    const r = checkMemoryFact(f);
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.reason).toBe("state");
  });
});

describe("recall", () => {
  it("detects recall questions", () => {
    expect(asksForRecall("What do you remember about my business?")).toBe(true);
    expect(asksForRecall("How do I import contacts?")).toBe(false);
  });
  it("lists the store verbatim", () => {
    const a = recallAnswer([entry("a", "Farm: Stamford and Darien"), entry("b", "Text first, never email", "decisions")]);
    expect(a).toContain("Farm: Stamford and Darien");
    expect(a).toContain("**Decisions**");
  });
  it("says so when empty, inventing nothing", () => {
    expect(recallAnswer([])).toMatch(/don't have anything saved/);
  });
  it("tells the model live state wins over memory", () => {
    expect(memoryContext([entry("a", "Farm: Stamford")])).toMatch(/Live WORKSPACE STATE and SETUP PROGRESS always win over memory/);
  });
});

describe("memory actions are proposals only", () => {
  const base = { label: "Remember this", description: "Save" };
  it("sanitizes a remember proposal", () => {
    expect(sanitizeZackAction({ ...base, type: "remember", category: "market", fact: "Farm: Stamford" })).toMatchObject({ type: "remember", fact: "Farm: Stamford", replacesId: null });
  });
  it("drops a proposal to remember a secret or state", () => {
    expect(sanitizeZackAction({ ...base, type: "remember", category: "business_profile", fact: "EIN 12-3456789" })).toBeNull();
    expect(sanitizeZackAction({ ...base, type: "remember", category: "decisions", fact: "A2P is approved" })).toBeNull();
  });
  it("drops a bad category or entry id", () => {
    expect(sanitizeZackAction({ ...base, type: "remember", category: "secrets", fact: "x y" })).toBeNull();
    expect(sanitizeZackAction({ ...base, type: "forget", entryId: "../other", fact: "x" })).toBeNull();
  });
});
