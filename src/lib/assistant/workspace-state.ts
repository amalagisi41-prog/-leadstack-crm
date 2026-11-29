import { a2pSummary, type StoredA2pLike } from "@/lib/a2p/registration";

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
}

export function workspaceStateContext(sub: WorkspaceStateInput | null | undefined): string {
  if (!sub) return "";
  const tw = sub.twilioConfig;
  const hasNumber = !!tw?.enabled && !!tw?.fromNumber;
  const a2p = a2pSummary(sub.a2pRegistration, hasNumber);
  const g = sub.googleReviewConfig;
  const mode = g?.automationMode ?? "log_only";
  const modeLabel = mode === "live" ? "Live" : mode === "off" ? "Off" : "Log only";
  const delay = g?.delayDaysAfterClosing ?? 3;
  const lines = [
    `Texting (SMS): ${hasNumber ? `connected, texting from ${tw?.fromNumber}` : "not connected — no number on this workspace yet"}.`,
    `Texting registration (A2P): Not submitted to carriers. Wizard progress: ${sub.a2pRegistration ? a2p.label : "not started"}${a2p.complete ? " (all details filled in; submission isn't available yet)" : ""}.`,
    `Google review link: ${g?.reviewUrl ? "set" : "NOT set — review requests will fail until it is added"}.`,
    `Review Requests automation: ${modeLabel}, ${delay === 0 ? "no delay" : `${delay}-day delay`} after closing.`,
  ];
  return `\n\n--- WORKSPACE STATE (read from this workspace just now; the only state you may assert) ---\n${lines.join("\n")}\nSetup step completion is NOT included: send the user to Connect & Set Up → Setup to see it.\n--- END WORKSPACE STATE ---`;
}

/** Review-request how-tos must not hit the legal refusal. */
export function isReviewRequestHowTo(question: string): boolean {
  return /\breview(s)?\b/i.test(question) &&
    /\b(request|ask|send|get|google|set ?up|turn on|automat|link|collect)\w*/i.test(question) &&
    !/\b(clause|contract|sued|liable|lawsuit)\b/i.test(question);
}
