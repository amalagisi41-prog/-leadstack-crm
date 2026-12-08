// @vitest-environment jsdom
import { describe, expect, it, afterEach } from "vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { GuidedSetupCard } from "./guided-setup-card";
import { guidedSetupContext, statusLine, type GuidedSetup } from "@/lib/guided-setup/types";
import { computeDirectMailSetup, directMailGuidedSetup } from "@/lib/direct-mail/setup-guide";

afterEach(() => {
  cleanup();
  window.history.replaceState(null, "", "/");
});

const setup: GuidedSetup = {
  key: "demo",
  name: "Demo connection",
  steps: [
    { id: "a", title: "First", status: "done", evidence: "Verified.", howTo: ["Do A"], verification: "Checked." },
    { id: "b", title: "Second", status: "waiting", evidence: "Submitted.", howTo: ["Do B"], verification: "Checked.", waiting: { on: "Carrier review", whoseMove: "The carriers'", typical: "1–3 weeks", whenClear: "Turns done on its own." } },
    { id: "c", title: "Third", status: "todo", evidence: "Not started.", howTo: ["Do C"], verification: "Checked." },
  ],
};

describe("GuidedSetupCard", () => {
  it("is one line at rest with the status", () => {
    render(<GuidedSetupCard setup={setup} />);
    expect(screen.getByTestId("guided-status").textContent).toBe("Waiting on step 2 · 1 of 3 done");
    expect(screen.queryByTestId("guided-step-1")).toBeNull();
  });

  it("opens only the current step when expanded, with the waiting panel", () => {
    render(<GuidedSetupCard setup={setup} />);
    fireEvent.click(screen.getByRole("button", { name: /Demo connection/ }));
    expect(screen.getByTestId("guided-step-1").dataset.open).toBe("false");
    expect(screen.getByTestId("guided-step-2").dataset.open).toBe("true");
    expect(screen.getByTestId("guided-step-3").dataset.open).toBe("false");
    expect(screen.getByTestId("guided-waiting").textContent).toMatch(/Carrier review/);
  });

  it("deep link ?setup=demo&step=3 expands step 3", () => {
    window.history.replaceState(null, "", "/x?setup=demo&step=3");
    render(<GuidedSetupCard setup={setup} />);
    expect(screen.getByTestId("guided-step-3").dataset.open).toBe("true");
  });
});

describe("Zack step sync", () => {
  it("uses the same numbers, titles and status line as the card", () => {
    const ctx = guidedSetupContext(setup, "/sa/x/settings");
    expect(ctx).toMatch(/STATUS LINE \(as the card shows it\): Waiting on step 2 · 1 of 3 done/);
    expect(ctx).toMatch(/Step 2 of 3 — "Second": Waiting/);
    expect(ctx).toMatch(/\/sa\/x\/settings\?setup=demo&step=2/);
    expect(ctx).toMatch(/Whose move: The carriers'/);
  });

  it("Lob retrofit keeps the existing steps and titles in order", () => {
    const p = computeDirectMailSetup({}, { settings: "/s", newCampaign: "/n" });
    const g = directMailGuidedSetup(p);
    expect(g.steps.map((s) => s.title)).toEqual(p.steps.map((s) => s.title));
    expect(statusLine(g)).toBe("Not connected · Step 1 of 6");
  });
});

describe("Prompt 70", () => {
  it("shows a progress count and locks later steps", () => {
    const s: GuidedSetup = {
      key: "texting",
      name: "Texting",
      idleLabel: "Not started",
      steps: [
        { id: "a", title: "A", status: "todo", evidence: "", howTo: [], verification: "" },
        { id: "b", title: "B", status: "todo", evidence: "", howTo: [], verification: "", locked: true },
      ],
    };
    render(<GuidedSetupCard setup={s} defaultExpanded />);
    expect(screen.getByTestId("guided-status").textContent).toBe("Not started · Step 1 of 2");
    fireEvent.click(screen.getByRole("button", { name: /2\. B/ }));
    expect(screen.getByTestId("guided-locked").textContent).toMatch(/Finish step 1 first/);
  });
});
