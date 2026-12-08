/**
 * Guided Setup — the one pattern every connection uses (Prompt 67 Part B).
 *
 * A connection's steps are DERIVED from real workspace state on the server
 * (Firestore + provider checks), never stored as click-progress, so a
 * half-done setup resumes at the right step after logout/login. The UI
 * accordion and Zack read the same GuidedSetup object: same step numbers,
 * same titles, same order.
 *
 * Client-safe (no server imports).
 */

export type GuidedStepStatus =
  /** Verified by a machine check (provider, DNS, webhook). */
  | "done"
  /** No machine check exists; an admin confirmed it ("I've done this"). */
  | "confirmed"
  /** The machine check ran and failed. */
  | "failed"
  /** Blocked on a third party (carrier review, DNS, app review). */
  | "waiting"
  | "todo";

export interface GuidedWaiting {
  /** What is being waited on, in plain words. */
  on: string;
  /** Whose move it is ("Nothing needed from you — the carriers are reviewing it."). */
  whoseMove: string;
  /** Typical timeframe if known. */
  typical?: string;
  /** What happens automatically when it clears. */
  whenClear: string;
}

export interface GuidedStep {
  id: string;
  title: string;
  status: GuidedStepStatus;
  /** One plain sentence on what the status is based on. */
  evidence: string;
  /** Short instructions shown inside the open step. */
  howTo: string[];
  /** Honest time estimate, e.g. "About 2 minutes". */
  estimate?: string;
  /** How this step completes: what the system checks, or that it can't. */
  verification: string;
  /** Plain-language fix when status is "failed" (what was checked, what came back, likely fix). */
  fix?: string | null;
  waiting?: GuidedWaiting | null;
  /** The one action for this step. */
  link?: { label: string; href: string; external: boolean } | null;
  /** Locked until an earlier step is finished; opening it says which. */
  locked?: boolean;
}

export interface GuidedSetup {
  /** Stable slug used in deep links (?setup=<key>&step=N). */
  key: string;
  name: string;
  steps: GuidedStep[];
  /** Set when the feature is off for the workspace (named as off, not broken). */
  off?: { reason: string } | null;
  /** Status word before anything is done (default "Not connected"). */
  idleLabel?: string;
}

export type GuidedOverall = "not_connected" | "in_progress" | "waiting" | "needs_attention" | "connected" | "off";

const COMPLETE = new Set<GuidedStepStatus>(["done", "confirmed"]);

export function isComplete(s: GuidedStep): boolean {
  return COMPLETE.has(s.status);
}

/** Index of the first step that isn't complete, or -1 when all are. */
export function currentStepIndex(setup: GuidedSetup): number {
  return setup.steps.findIndex((s) => !isComplete(s));
}

export function overallStatus(setup: GuidedSetup): GuidedOverall {
  if (setup.off) return "off";
  const i = currentStepIndex(setup);
  if (i === -1) return "connected";
  const cur = setup.steps[i];
  if (setup.steps.some((s) => s.status === "failed")) return "needs_attention";
  if (cur.status === "waiting") return "waiting";
  if (setup.steps.some(isComplete)) return "in_progress";
  return "not_connected";
}

/** The one-line status shown on the card at rest — and used by Zack verbatim. */
export function statusLine(setup: GuidedSetup): string {
  const o = overallStatus(setup);
  const i = currentStepIndex(setup);
  const n = setup.steps.length;
  const done = setup.steps.filter(isComplete).length;
  const where = done > 0 ? `${done} of ${n} done` : `Step ${i + 1} of ${n}`;
  switch (o) {
    case "off":
      return "Turned off";
    case "connected":
      return `Connected · ${n} of ${n} done`;
    case "not_connected":
      return `${setup.idleLabel ?? "Not connected"} · ${where}`;
    case "waiting":
      return `Waiting on step ${i + 1} · ${where}`;
    case "needs_attention":
      return `Needs attention on step ${setup.steps.findIndex((s) => s.status === "failed") + 1} · ${where}`;
    default:
      return `In progress · ${where}`;
  }
}

/** Deep link that opens this connection's card with step N expanded. */
export function stepHref(basePath: string, setup: GuidedSetup, stepNumber: number): string {
  const [path, hash] = basePath.split("#");
  const sep = path.includes("?") ? "&" : "?";
  return `${path}${sep}setup=${encodeURIComponent(setup.key)}&step=${stepNumber}${hash ? `#${hash}` : ""}`;
}

const WORD: Record<GuidedStepStatus, string> = {
  done: "Done (verified)",
  confirmed: "Done (confirmed by you — can't be checked automatically)",
  failed: "Failed",
  waiting: "Waiting",
  todo: "Not done",
};

/**
 * Zack's view of a connection: the exact accordion — step numbers, titles,
 * order, status line and deep links — plus the rules for guiding from it.
 */
export function guidedSetupContext(setup: GuidedSetup, basePath: string): string {
  const i = currentStepIndex(setup);
  const lines = setup.steps.map((s, idx) => {
    const n = idx + 1;
    const out = [`Step ${n} of ${setup.steps.length} — "${s.title}": ${WORD[s.status]}. ${s.evidence}`];
    if (idx === i || s.status === "failed") {
      out.push(`   Instructions: ${s.howTo.join(" ")}`);
      out.push(`   How it completes: ${s.verification}`);
      out.push(`   Open this step: ${stepHref(basePath, setup, n)}`);
    }
    if (s.status === "failed" && s.fix) out.push(`   What went wrong and the fix: ${s.fix}`);
    if (s.status === "waiting" && s.waiting) {
      out.push(`   Waiting on: ${s.waiting.on}. Whose move: ${s.waiting.whoseMove}.${s.waiting.typical ? ` Typical time: ${s.waiting.typical}.` : ""} When it clears: ${s.waiting.whenClear}`);
    }
    return out.join("\n");
  });
  return `

--- GUIDED SETUP: ${setup.name} (live state, read just now) ---
STATUS LINE (as the card shows it): ${statusLine(setup)}${setup.off ? `\nOFF: ${setup.off.reason}` : ""}
${lines.join("\n")}
--- END GUIDED SETUP: ${setup.name} ---
GUIDED SETUP RULES: Use the step numbers and titles exactly as written above ("Step ${Math.max(i, 0) + 1} — …"); never renumber, merge, add or skip steps, and never describe a step that isn't listed. Report progress from the status line ("You're on step X of Y — …"). Guide only the current step, end with its "Open this step" link, and ask them to reply when done. A Waiting step is not broken: say what it's waiting on, whose move it is and what happens when it clears. A step marked "confirmed by you" was not machine-checked — say so. Never accept keys or secrets in chat.`;
}
