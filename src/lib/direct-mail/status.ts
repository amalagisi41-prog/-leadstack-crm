import type { MailPieceStatus } from "@/types/direct-mail";

/**
 * Maps Lob event types to the customer-facing piece timeline.
 *
 * The timeline is exactly: submitted → rendered → in transit → delivered, or
 * returned / failed with Lob's reason. Below Lob Enterprise there is NO
 * "mailed" event, so `*.mailed` is never mapped to a state — if one ever
 * arrives it is recorded in the raw event log but does not change the
 * status (status-integrity rule, PRODUCT.md).
 */

const TERMINAL: MailPieceStatus[] = ["delivered", "returned", "failed", "cancelled", "skipped"];

const ORDER: Record<MailPieceStatus, number> = {
  skipped: -1,
  queued: 0,
  submitted: 1,
  rendered: 2,
  in_transit: 3,
  delivered: 4,
  returned: 4,
  failed: 4,
  cancelled: 4,
};

/** Returns the timeline status for a Lob event type, or null to ignore it. */
export function statusForLobEvent(eventType: string): MailPieceStatus | null {
  const m = /^(postcard|letter)\.(.+)$/.exec(eventType);
  if (!m) return null;
  const suffix = m[2];
  switch (suffix) {
    case "created":
      return "submitted";
    case "rendered_pdf":
    case "rendered_thumbnails":
      return "rendered";
    case "in_transit":
    case "in_local_area":
    case "processed_for_delivery":
      return "in_transit";
    case "delivered":
      return "delivered";
    case "re-routed":
    case "returned_to_sender":
      return "returned";
    case "failed":
      return "failed";
    case "deleted":
      return "cancelled";
    default:
      // includes "mailed" (Enterprise-only) and anything we don't model.
      return null;
  }
}

/**
 * Whether moving from `current` to `next` is a forward step. Lob delivers
 * events out of order (a processed_for_delivery webhook can carry earlier
 * scans), so a late "rendered" must never regress a delivered piece.
 */
export function shouldAdvance(current: MailPieceStatus, next: MailPieceStatus): boolean {
  if (current === next) return false;
  if (TERMINAL.includes(current)) return false;
  return ORDER[next] > ORDER[current];
}

export const STATUS_LABELS: Record<MailPieceStatus, string> = {
  queued: "Queued",
  submitted: "Submitted to Lob",
  rendered: "Rendered",
  in_transit: "In transit",
  delivered: "Delivered",
  returned: "Returned",
  failed: "Failed",
  cancelled: "Cancelled",
  skipped: "Skipped",
};
