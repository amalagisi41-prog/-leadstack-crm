import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { ZACK_PRODUCT_KB } from "./zack-kb";
import { ZACK_SCREENS, linksForAnswer } from "./zack-screens";
import { isReviewRequestHowTo, workspaceStateContext } from "./workspace-state";
import { checkAdviceBoundaries } from "./advice-boundaries";
import { METHOD_STEPS } from "@/lib/onboarding/method";

const AUDIT = [
  "I'm new here. Walk me through getting set up.",
  "How do I set up texting?",
  "What is A2P registration and how do I do it here?",
  "How do Google review requests work / turn them on?",
  "How do I import my contacts?",
  "How do I create a booking page?",
  "Seller lead asked how I'd price their home — what should I say?",
  "Best way to follow up with a buyer lead who went quiet?",
];

describe("Zack screens match the real sidebar", () => {
  const sidebar = readFileSync("src/components/dashboard/sidebar.tsx", "utf8");
  for (const s of ZACK_SCREENS.filter((x) => x.inSidebar !== false)) {
    it(`${s.label}`, () => {
      expect(sidebar).toContain(`label: "${s.label}"`);
    });
  }
  it("groups exist in the sidebar", () => {
    for (const g of ["Marketing", "Grow My Business", "Connect & Set Up"]) expect(sidebar).toContain(`label: "${g}"`);
  });
});

describe("Zack product guide", () => {
  it("uses no invented navigation or setup labels as instructions", () => {
    for (const bad of ["Business → Connect", "Clients → People", "Clients:", "Growth:", "Your Day:", "Setup is Build as you go"]) {
      expect(ZACK_PRODUCT_KB).not.toContain(bad);
    }
  });
  it("lists the real Method steps and tasks", () => {
    for (const s of METHOD_STEPS) {
      expect(ZACK_PRODUCT_KB).toContain(s.name);
      for (const t of s.tasks) expect(ZACK_PRODUCT_KB).toContain(t.label);
    }
  });
  it("states texting and A2P reality", () => {
    expect(ZACK_PRODUCT_KB).toMatch(/AgentStack is the texting ISV/);
    expect(ZACK_PRODUCT_KB).toMatch(/never use the platform root as a sender/);
    expect(ZACK_PRODUCT_KB).toMatch(/does NOT submit to carriers/);
    expect(ZACK_PRODUCT_KB).toMatch(/Carrier submission is not available yet, and nothing is sent automatically after step 5/);
    expect(ZACK_PRODUCT_KB).toMatch(/do not imply a carrier will submit, review, or approve it after the user finishes the wizard/);
    expect(ZACK_PRODUCT_KB).toMatch(/Connecting SMS does NOT register/);
  });
  it("gives Review Requests as a how-to", () => {
    expect(ZACK_PRODUCT_KB).toContain("Grow My Business → Review Requests");
    expect(ZACK_PRODUCT_KB).toContain("Workspace Settings → Messaging & email → Google reviews");
    expect(ZACK_PRODUCT_KB).toMatch(/Log only with a 3-day delay/);
  });
  it("grounds provider roles in the product guide", () => {
    expect(ZACK_PRODUCT_KB).toContain("Do not describe Meta as hosting the AgentStack inbox.");
    expect(ZACK_PRODUCT_KB).toContain("Do not say AgentStack collects card details");
    expect(ZACK_PRODUCT_KB).toContain("Proof approval and cost confirmation happen inside AgentStack.");
    expect(ZACK_PRODUCT_KB).toMatch(/workspace owner reviews the itemized estimate and confirms the total inside AgentStack before submitting/);
  });
  it("names the real buttons", () => {
    expect(ZACK_PRODUCT_KB).toContain("Import CSV");
    expect(ZACK_PRODUCT_KB).toContain("+ New booking page");
  });
});

describe("audit questions", () => {
  it("Q1–Q6 and Q8 are not refused by the advice boundaries", () => {
    for (const q of [0, 1, 2, 3, 4, 5, 7].map((i) => AUDIT[i])) expect(checkAdviceBoundaries(isReviewRequestHowTo(q) ? "" : q)).toBeNull();
  });
  it("Q4 is recognised as a review-request how-to", () => {
    expect(isReviewRequestHowTo(AUDIT[3])).toBe(true);
    expect(isReviewRequestHowTo("Is it legal to ask for reviews or is this clause enforceable?")).toBe(false);
  });
});

describe("linksForAnswer", () => {
  it("links every named screen, real paths", () => {
    const l = linksForAnswer("Open **Grow My Business → Review Requests**, then set the link in Google reviews.", "sa1");
    expect(l.map((x) => x.href)).toEqual(["/sa/sa1/review-requests", "/sa/sa1/dashboard/settings?tab=messaging#google-reviews"]);
  });
  it("prefers the longest label and links Setup to the hub", () => {
    const l = linksForAnswer("Go to Connect & Set Up → Setup, then Business Blueprint.", "sa1");
    expect(l.map((x) => x.href)).toEqual(["/agency/get-started?sa=sa1", "/sa/sa1/business-profile"]);
  });
  it("does nothing without a workspace", () => {
    expect(linksForAnswer("Open People", null)).toEqual([]);
  });
});

describe("workspaceStateContext", () => {
  it("distinguishes deployment-level Meta configuration from workspace connection state", () => {
    const notConfigured = workspaceStateContext({ metaConfigured: false });
    expect(notConfigured).toContain("Facebook & Instagram: not available yet");
    // Feature off: Zack names the same place the Connect card names.
    const off = workspaceStateContext({ metaConfigured: true });
    expect(off).toContain("not turned on for this workspace");
    expect(off).toContain("Agency → Sub-accounts → Features & access");
    expect(off).not.toContain("Messaging & email");
    const on = workspaceStateContext({ metaConfigured: true, metaInboxEnabledByAgency: true });
    expect(on).toContain("Facebook & Instagram: turned on, not connected yet");
  });
  it("never reports carrier registration", () => {
    const t = workspaceStateContext({
      twilioConfig: { enabled: true, fromNumber: "+12035550100" },
      a2pRegistration: {},
    });
    expect(t).toContain("connected, texting from +12035550100");
    expect(t).toContain("Not submitted to carriers");
    expect(t).toContain("Required info checklist: 1 of 3 required sections complete");
    expect(t).toContain("registration wizard has five screens");
    expect(t).not.toContain("Wizard progress:");
    expect(t).toContain("Log only, 3-day delay");
    expect(t).toContain("NOT set");
  });
});

import { asksAboutSetup, setupProgressContext } from "./workspace-state";

describe("setup progress for Zack", () => {
  it("Q1 triggers the progress read", () => {
    expect(asksAboutSetup(AUDIT[0])).toBe(true);
    expect(asksAboutSetup(AUDIT[7])).toBe(false);
  });
  it("states real progress and the next step", () => {
    const t = setupProgressContext({
      completedCount: 2,
      total: 6,
      steps: [
        { name: "Build", status: "complete", tasks: [{ label: "Add your business details", done: true }] },
        { name: "Connect", status: "in_progress", tasks: [{ label: "Connect your email or phone", done: false }] },
        { name: "Respond", status: "complete", tasks: [] },
      ],
      nextStep: { name: "Connect", nextTask: { label: "Connect your email or phone" } },
    });
    expect(t).toContain("2 of 6 steps complete (Build, Respond)");
    expect(t).toContain("Next: Connect → Connect your email or phone");
  });
});

describe("sales coaching is not refused", () => {
  it("Q7 hits no advice boundary and the guide tells Zack to coach it", () => {
    expect(checkAdviceBoundaries(AUDIT[6])).toBeNull();
    expect(ZACK_PRODUCT_KB).toMatch(/Coaching on HOW to have a pricing conversation is not a valuation/);
  });
  it("states open task counts explicitly, marking optional tasks", () => {
    const t = setupProgressContext({
      completedCount: 0, total: 6,
      steps: [{ name: "Connect", status: "in_progress", tasks: [
        { label: "A", done: false }, { label: "B", done: false }, { label: "C", done: false }, { label: "D", done: false, optional: true },
      ] }],
      nextStep: { name: "Connect", nextTask: { label: "A" } },
    });
    expect(t).toContain("4 open tasks: A; B; C; D (optional)");
  });
});

describe("Prompt 64: owner wording and general information", () => {
  it("speaks to the agency owner in the second person", () => {
    const owner = workspaceStateContext({ metaConfigured: true, viewerIsAgencyOwner: true });
    expect(owner).toContain("you can turn it on yourself");
    expect(owner).not.toContain("the agency owner turns on");
    expect(workspaceStateContext({ metaConfigured: true })).toContain("the agency owner turns on");
  });
});
