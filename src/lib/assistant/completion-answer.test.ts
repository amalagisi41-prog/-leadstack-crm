import { describe, expect, it } from "vitest";
import { asksForCompletion, completionAnswer } from "./completion-answer";

describe("asksForCompletion", () => {
  it("matches completion questions", () => {
    expect(asksForCompletion("what do I need to get to 100%?")).toBe(true);
    expect(asksForCompletion("what am I missing?")).toBe(true);
    expect(asksForCompletion("what do I still need")).toBe(true);
  });
  it("does not match unrelated questions", () => {
    expect(asksForCompletion("how do I add a contact?")).toBe(false);
  });
});

describe("completionAnswer", () => {
  it("lists the 8 essentials in order on an empty Blueprint", () => {
    const text = completionAnswer(null, []);
    expect(text).toContain("0% complete");
    const items = [...text.matchAll(/^(\d)\. (.+)$/gm)].map((m) => m[2]);
    expect(items).toEqual([
      "Agent name", "Brokerage", "Phone or email", "Service areas",
      "Services", "Bio or price range", "Website", "Brokerage disclosure",
    ]);
  });
  it("lists open checklist tasks", () => {
    const text = completionAnswer(null, [{ step: "Build", label: "Add your business details" }]);
    expect(text).toContain("- Build: Add your business details");
  });
});
