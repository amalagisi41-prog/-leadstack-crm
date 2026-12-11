import "server-only";

import { NextResponse } from "next/server";
import { FieldValue } from "firebase-admin/firestore";
import { getAdminDb } from "@/lib/firebase/admin";
import { withApiAuth } from "@/lib/api/auth";
import { apiError, apiOk } from "@/lib/api/responses";
import { emitWebhookEvent } from "@/lib/api/webhooks/dispatch";
import {
  parseContactPatch,
  serializeContactForApi,
  type ContactCreateInput,
} from "@/lib/api/serializers/contacts";
import { loadCustomFieldDefs } from "@/lib/custom-fields/load-defs";
import { validateCustomFieldValues } from "@/lib/custom-fields/validation";
import {
  describeContactBlockers,
  findContactBlockers,
} from "@/lib/contacts/delete-blockers";

/**
 * Public API v1: single-contact routes.
 *
 *   GET    /api/v1/contacts/:id   — fetch
 *   PATCH  /api/v1/contacts/:id   — partial update (any subset of writable fields)
 *   DELETE /api/v1/contacts/:id   — delete, ONLY when nothing references the
 *                                   contact (same guard as the dashboard delete
 *                                   route). Otherwise 409 `contact_has_links`
 *                                   with a `blockers` list; nothing is deleted.
 *
 * Tenancy enforcement: every operation re-reads the doc and verifies
 * `data.subAccountId === ctx.subAccountId` AND `data.mode === ctx.mode`.
 * Cross-tenant / cross-mode access returns 404 (not 403) — we never reveal
 * whether the id exists in another scope.
 *
 * Webhook emission: contact.updated fires on PATCH, contact.deleted on
 * DELETE. The dispatcher is fire-and-forget; failures don't roll back the
 * write.
 */

export const GET = withApiAuth<{ id: string }>(async ({ params, ctx }) => {
  const snap = await getAdminDb().doc(`contacts/${params.id}`).get();
  if (!snap.exists) {
    return apiError(ctx, "not_found", "contact_not_found", "Contact not found.");
  }
  const data = snap.data()!;
  if (data.subAccountId !== ctx.subAccountId || data.mode !== ctx.mode) {
    return apiError(ctx, "not_found", "contact_not_found", "Contact not found.");
  }
  return apiOk(ctx, {
    contact: serializeContactForApi(snap.id, data, ctx.mode),
  });
});

export const PATCH = withApiAuth<{ id: string }>(async ({ body, params, ctx }) => {
  const parsed = parseContactPatch(body);
  if (!parsed.ok) {
    return apiError(ctx, "invalid_request", "invalid_body", parsed.error!);
  }
  const patch = parsed.value!;

  const ref = getAdminDb().doc(`contacts/${params.id}`);
  const snap = await ref.get();
  if (!snap.exists) {
    return apiError(ctx, "not_found", "contact_not_found", "Contact not found.");
  }
  const existing = snap.data()!;
  if (existing.subAccountId !== ctx.subAccountId || existing.mode !== ctx.mode) {
    return apiError(ctx, "not_found", "contact_not_found", "Contact not found.");
  }

  // Internal-shape patch — map back from `ContactCreateInput` field names
  // (which already use the internal camelCase shape).
  const writePatch: Partial<ContactCreateInput> & {
    updatedAt: FirebaseFirestore.FieldValue;
  } = {
    ...patch,
    updatedAt: FieldValue.serverTimestamp(),
  };

  // custom_fields is a full replacement of the value map when provided.
  if ((body as Record<string, unknown>).custom_fields !== undefined) {
    const cfDefs = await loadCustomFieldDefs(ctx.subAccountId, "contact");
    const cf = validateCustomFieldValues(
      (body as Record<string, unknown>).custom_fields,
      cfDefs,
    );
    if (!cf.ok) {
      return apiError(ctx, "invalid_request", "invalid_body", cf.error!);
    }
    writePatch.customFields = cf.value;
  }

  await ref.set(writePatch, { merge: true });

  const fresh = await ref.get();
  const wire = serializeContactForApi(fresh.id, fresh.data()!, ctx.mode);

  void emitWebhookEvent({
    subAccountId: ctx.subAccountId,
    agencyId: ctx.agencyId,
    mode: ctx.mode,
    type: "contact.updated",
    payload: { contact: wire },
  });

  return apiOk(ctx, { contact: wire });
});

export const DELETE = withApiAuth<{ id: string }>(async ({ params, ctx }) => {
  const db = getAdminDb();
  const ref = db.doc(`contacts/${params.id}`);
  const snap = await ref.get();
  if (!snap.exists) {
    return apiError(ctx, "not_found", "contact_not_found", "Contact not found.");
  }
  const existing = snap.data()!;
  if (existing.subAccountId !== ctx.subAccountId || existing.mode !== ctx.mode) {
    return apiError(ctx, "not_found", "contact_not_found", "Contact not found.");
  }

  // Same guard as the dashboard delete (src/app/api/contacts/[id]/route.ts):
  // refuse while anything still points at the contact. We never cascade —
  // an earlier version deleted the contact's deals here without emitting
  // deal.deleted, so integrations kept showing deals that were gone for
  // good. The caller must delete or reassign the linked records first
  // (each through its own endpoint, which emits its own webhook).
  const blockers = await findContactBlockers(db, ctx.subAccountId, params.id);
  if (blockers.length > 0) {
    const res = apiError(
      ctx,
      "invalid_request",
      "contact_has_links",
      `This contact is still linked to ${describeContactBlockers(blockers)}. Delete or reassign them first, then retry.`,
      { status: 409 },
    );
    const body = (await res.json()) as Record<string, unknown>;
    return NextResponse.json(
      { ...body, blockers },
      { status: 409, headers: res.headers },
    );
  }

  // Nothing references the contact — delete it and its own subcollections
  // (notes, activities, messages).
  await db.recursiveDelete(ref);

  void emitWebhookEvent({
    subAccountId: ctx.subAccountId,
    agencyId: ctx.agencyId,
    mode: ctx.mode,
    type: "contact.deleted",
    payload: {
      contact: { id: params.id, object: "contact", deleted: true },
    },
  });

  return apiOk(ctx, { id: params.id, object: "contact", deleted: true });
});
