import { a2pSummary, type StoredA2pLike } from "@/lib/a2p/registration";
import { META_GATE_LOCATION, META_GATE_TOGGLE, metaSetupState } from "@/lib/comms/meta-connection-display";

/**
 * Facts Zack may state about THIS workspace, read from the workspace doc.
 * Anything not listed here Zack must not assert — it points to the screen.
 */
export interface WorkspaceStateInput {
  twilioConfig?: { enabled?: boolean; fromNumber?: string | null } | null;
  a2pRegistration?: StoredA2pLike | null;
  googleReviewConfig?: {
    reviewUrl?: string;
    automationMode?: "off" | "log_only" | "live";
    delayDaysAfterClosing?: number;
  } | null;
  /** Whether the deployment has the Meta app credentials required to connect. */
  metaConfigured?: boolean;
  metaConfig?: {
    connected?: boolean;
    needsReconnect?: boolean;
    capabilities?: { inbox: boolean; publish: boolean };
  } | null;
  metaInboxEnabledByAgency?: boolean;
  socialPlannerEnabledByAgency?: boolean;
  /** The signed-in user is the agency owner: speak to them in the second person. */
  viewerIsAgencyOwner?: boolean;
}

export function workspaceStateContext(sub: WorkspaceStateInput | null | undefined): string {
  if (!sub) return "";
  const tw = sub.twilioConfig;
  const hasNumber = !!tw?.enabled && !!tw?.fromNumber;
  const a2p = a2pSummary(sub.a2pRegistration, hasNumber);
  const g = sub.googleReviewConfig;
  // Same helper the Connect page card reads, so Zack and the card agree.
  const metaState = metaSetupState(sub, sub.metaConfigured ?? null);
  const socialStatus = {
    not_configured: "not available yet — the agency hasn't finished the Facebook app setup (the Connect page card says \"Waiting for agency setup\")",
    feature_off: `not turned on for this workspace — ${sub.viewerIsAgencyOwner ? "you can turn it on yourself: tick" : "the agency owner turns on"} "${META_GATE_TOGGLE}" in ${META_GATE_LOCATION}; then the workspace connects its Facebook Page from the Facebook & Instagram card on Connect & Set Up → Connect`,
    connect: "turned on, not connected yet — connect from the Facebook & Instagram card on Connect & Set Up → Connect",
    needs_attention: "connected but needs a reconnect — use Reconnect on the Facebook & Instagram card on Connect & Set Up → Connect",
    connected: "connected — inbox is connected",
  }[metaState];
  const mode = g?.automationMode ?? "log_only";
  const modeLabel = mode === "live" ? "Live" : mode === "off" ? "Off" : "Log only";
  const delay = g?.delayDaysAfterClosing ?? 3;
  const lines = [
    `Texting (SMS): ${hasNumber ? `connected, texting from ${tw?.fromNumber}` : "not connected — no number on this workspace yet"}.`,
    `Texting registration (A2P): Not submitted to carriers. Required info checklist: ${sub.a2pRegistration ? a2p.label : "not started"}${a2p.complete ? " (all details filled in; submission isn't available yet)" : ""}. The registration wizard has five screens: Phone number, Business details, How you'll text, Review & submit, and Status.`,
    `Google review link: ${g?.reviewUrl ? "set" : "NOT set — review requests will fail until it is added"}.`,
    `Review Requests automation: ${modeLabel}, ${delay === 0 ? "no delay" : `${delay}-day delay`} after closing.`,
    `Facebook & Instagram: ${socialStatus}.`,
  ];
  return `\n\n--- WORKSPACE STATE (read from this workspace just now; the only state you may assert) ---\n${lines.join("\n")}\nSetup step completion is NOT included: send the user to Connect & Set Up → Setup to see it.\n--- END WORKSPACE STATE ---`;
}

/** Review-request how-tos must not hit the legal refusal. */
export function isReviewRequestHowTo(question: string): boolean {
  return /\breview(s)?\b/i.test(question) &&
    /\b(request|ask|send|get|google|set ?up|turn on|automat|link|collect)\w*/i.test(question) &&
    !/\b(clause|contract|sued|liable|lawsuit)\b/i.test(question);
}

export interface MethodProgressLike {
  completedCount: number;
  total: number;
  steps: { name: string; status: string; tasks: { label: string; done: boolean; skipped?: boolean; optional?: boolean }[] }[];
  nextStep: { name: string; nextTask?: { label: string } | null } | null;
}

/** Setup progress exactly as the Setup page computes it. */
export function setupProgressContext(p: MethodProgressLike | null): string {
  if (!p) return "";
  const done = p.steps.filter((s) => s.status === "complete").map((s) => s.name);
  const lines = [
    `Setup progress (same figures as Connect & Set Up → Setup): ${p.completedCount} of ${p.total} steps complete${done.length ? ` (${done.join(", ")})` : ""}.`,
    ...p.steps.map((s) => {
      const open = s.tasks.filter((t) => !t.done && !t.skipped);
      const list = open.map((t) => `${t.label}${t.optional ? " (optional)" : ""}`).join("; ");
      return `- ${s.name}: ${s.status.replace("_", " ")}. ${open.length} open task${open.length === 1 ? "" : "s"}${open.length ? `: ${list}` : ""}.`;
    }),
    p.nextStep
      ? `Next: ${p.nextStep.name}${p.nextStep.nextTask ? ` → ${p.nextStep.nextTask.label}` : ""}.`
      : "All steps complete.",
  ];
  return `\n\n--- SETUP PROGRESS (read just now; quote it and its counts exactly, never contradict it) ---\n${lines.join("\n")}\n--- END SETUP PROGRESS ---`;
}

export function asksAboutSetup(question: string): boolean {
  return /\b(set ?up|setting up|get started|getting started|new here|onboard|next|progress|where (do|should) i start|what('s| is) left|walk me through)\b/i.test(question);
}
