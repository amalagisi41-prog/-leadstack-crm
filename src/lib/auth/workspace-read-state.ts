/** Classify a failed workspace read without confusing Firestore denial with deletion. */
export type WorkspaceReadErrorState = "no-access" | "unavailable";

export function workspaceReadErrorState(code: string): WorkspaceReadErrorState {
  return code === "permission-denied" ? "no-access" : "unavailable";
}
