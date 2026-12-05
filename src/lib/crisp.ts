type CrispCommand = [string, ...unknown[]];

declare global {
  interface Window {
    $crisp?: { push: (command: CrispCommand) => void };
  }
}

export function openCrispChat() {
  if (typeof window === "undefined") return;
  window.$crisp?.push(["do", "chat:open"]);
}

/**
 * Opens Crisp with a message pre-filled (the user still presses send).
 * Returns false when the widget isn't loaded, so the caller can show the
 * text to copy instead of a button that silently does nothing.
 */
export function openCrispChatWithMessage(text: string): boolean {
  if (typeof window === "undefined" || !window.$crisp) return false;
  window.$crisp.push(["set", "message:text", [text]]);
  window.$crisp.push(["do", "chat:open"]);
  return true;
}
