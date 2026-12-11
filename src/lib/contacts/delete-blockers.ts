import "server-only";

/**
 * A record type that still points at a contact and therefore blocks its
 * deletion. Shared by the dashboard delete (`/api/contacts/[id]`) and the
 * public API delete (`/api/v1/contacts/[id]`) so the two can never drift:
 * neither cascades, both refuse with 409 and name what is still linked.
 */
export interface ContactBlocker {
  type: string;
  /** Singular human label, e.g. "deal" → "2 deals". */
  label: string;
  count: number;
}

/**
 * Count every record that points at this contact across the resources a
 * delete must not orphan. Any non-zero count blocks the delete. Uses
 * count() aggregation so we never read the docs themselves.
 *
 * Deliberately NOT filtered by API mode (live/test): records created from
 * the dashboard may carry no `mode` field, and a mode filter would miss
 * them and let the delete through. A contact id is globally unique, so
 * anything pointing at it is a real link regardless of mode.
 */
export async function findContactBlockers(
  db: FirebaseFirestore.Firestore,
  subAccountId: string,
  contactId: string,
): Promise<ContactBlocker[]> {
  const inSub = (collection: string) =>
    db
      .collection(collection)
      .where("subAccountId", "==", subAccountId)
      .where("contactId", "==", contactId)
      .count()
      .get();

  const [deals, tasks, events, quotes, submissions, webChats, voiceCalls] =
    await Promise.all([
      inSub("deals"),
      inSub("tasks"),
      inSub("events"),
      inSub("quotes"),
      // Form submissions live in forms/{id}/submissions — a collection-group
      // query finds them across every form. contactId is a globally unique
      // doc id, so no sub-account filter is needed.
      db
        .collectionGroup("submissions")
        .where("contactId", "==", contactId)
        .count()
        .get(),
      db
        .collection("subAccounts")
        .doc(subAccountId)
        .collection("webChatSessions")
        .where("contactId", "==", contactId)
        .count()
        .get(),
      db
        .collection("subAccounts")
        .doc(subAccountId)
        .collection("voiceCalls")
        .where("contactId", "==", contactId)
        .count()
        .get(),
    ]);

  const out: ContactBlocker[] = [];
  const add = (count: number, type: string, label: string) => {
    if (count > 0) out.push({ type, label, count });
  };
  add(deals.data().count, "deals", "deal");
  add(tasks.data().count, "tasks", "task");
  add(events.data().count, "events", "calendar event / booking");
  add(quotes.data().count, "quotes", "quote / invoice");
  add(submissions.data().count, "form_submissions", "form submission");
  add(webChats.data().count, "web_chat_sessions", "web-chat conversation");
  add(voiceCalls.data().count, "voice_calls", "voice call");
  return out;
}

/** "2 deals and 1 task" — for human-readable error messages. */
export function describeContactBlockers(blockers: ContactBlocker[]): string {
  const parts = blockers.map(
    (b) => `${b.count} ${b.label}${b.count === 1 ? "" : "s"}`,
  );
  if (parts.length <= 1) return parts.join("");
  return `${parts.slice(0, -1).join(", ")} and ${parts[parts.length - 1]}`;
}
