import "server-only";

import { FieldValue } from "firebase-admin/firestore";
import { getAdminDb } from "@/lib/firebase/admin";
import type { MailPieceDoc, MailPieceEvent } from "@/types/direct-mail";
import { shouldAdvance, statusForLobEvent } from "./status";
import { campaignsCol } from "./campaigns-service";

export interface LobEventPayload {
  id?: string;
  event_type?: { id?: string } | string;
  date_created?: string;
  body?: {
    id?: string;
    metadata?: Record<string, string>;
    tracking_events?: Array<{ name?: string; time?: string; location?: string }>;
    failure_reason?: string;
  };
}

export function eventTypeOf(e: LobEventPayload): string {
  return typeof e.event_type === "string" ? e.event_type : (e.event_type?.id ?? "");
}

/**
 * Applies one Lob event to the piece it names. Shared by the real webhook and
 * the test-environment MOCK path so both run identical logic. Pieces are
 * located by the metadata AgentStack set at creation (campaign + contact) and
 * cross-checked against the stored Lob id and the workspace. Every event id
 * is recorded once (create() fails on a duplicate), so Lob retries are no-ops.
 */
export async function applyLobEvent(input: {
  subAccountId: string;
  event: LobEventPayload;
  mock: boolean;
}): Promise<{ applied: boolean; reason: string }> {
  const { subAccountId, event, mock } = input;
  const type = eventTypeOf(event);
  const meta = event.body?.metadata ?? {};
  const campaignId = meta.agentstack_campaign;
  const contactId = meta.agentstack_contact;
  if (!event.id || !type || !campaignId || !contactId) {
    return { applied: false, reason: "not an AgentStack piece" };
  }

  const db = getAdminDb();
  const campaignRef = campaignsCol(db).doc(campaignId);
  const campaignSnap = await campaignRef.get();
  if (!campaignSnap.exists || campaignSnap.data()?.subAccountId !== subAccountId) {
    return { applied: false, reason: "campaign not in this workspace" };
  }
  const pieceRef = campaignRef.collection("pieces").doc(contactId);

  try {
    await campaignRef.collection("lobEvents").doc(event.id).create({
      type,
      mock,
      receivedAt: FieldValue.serverTimestamp(),
    });
  } catch {
    return { applied: false, reason: "duplicate event" };
  }

  const next = statusForLobEvent(type);
  return db.runTransaction(async (tx) => {
    const piece = (await tx.get(pieceRef)).data() as MailPieceDoc | undefined;
    if (!piece) return { applied: false, reason: "piece not found" };
    if (piece.lobId && event.body?.id && piece.lobId !== event.body.id) {
      return { applied: false, reason: "Lob id mismatch" };
    }
    const lastScan = event.body?.tracking_events?.at(-1);
    const detail =
      next === "failed"
        ? event.body?.failure_reason ?? "Lob reported a failure."
        : next === "returned"
          ? `${lastScan?.name ?? "Returned"}${lastScan?.location ? ` (${lastScan.location})` : ""}`
          : lastScan?.location ?? undefined;
    const logEntry: MailPieceEvent = {
      status: next ?? piece.status,
      lobEventType: type,
      at: event.date_created ?? new Date().toISOString(),
      ...(mock ? { mock: true } : {}),
      ...(detail ? { detail } : {}),
    };
    const update: Record<string, unknown> = {
      events: FieldValue.arrayUnion(logEntry),
      updatedAt: FieldValue.serverTimestamp(),
    };
    const campaignUpdate: Record<string, unknown> = { updatedAt: FieldValue.serverTimestamp() };
    if (next && shouldAdvance(piece.status, next)) {
      update.status = next;
      if (next === "failed") {
        update.error = detail;
        campaignUpdate["totals.failed"] = FieldValue.increment(1);
      }
      if (next === "delivered") campaignUpdate["totals.delivered"] = FieldValue.increment(1);
      if (next === "returned") campaignUpdate["totals.returned"] = FieldValue.increment(1);
    }
    tx.update(pieceRef, update);
    tx.update(campaignRef, campaignUpdate);
    return { applied: true, reason: next ? `status ${next}` : "logged only" };
  });
}
