import { beforeEach, describe, expect, it, vi } from "vitest";

/**
 * DELETE /api/v1/contacts/:id must never cascade. It used to delete the
 * contact's deals without emitting deal.deleted, so integrations kept
 * showing deals that were permanently gone. It now refuses with 409 while
 * anything still points at the contact, exactly like the dashboard delete.
 */

const h = vi.hoisted(() => {
  const counts: Record<string, number> = {};
  const recursiveDelete = vi.fn(async () => undefined);
  const emitWebhookEvent = vi.fn();
  const batchDelete = vi.fn();
  const contact = { subAccountId: "sa-1", mode: "live", name: "Ada" };

  const countQuery = (key: string) => {
    const q = {
      where: () => q,
      count: () => ({ get: async () => ({ data: () => ({ count: counts[key] ?? 0 }) }) }),
      get: async () => ({ empty: true, docs: [] }),
    };
    return q;
  };
  const db = {
    doc: (path: string) => ({
      path,
      get: async () => ({ exists: path === "contacts/c-1", data: () => contact }),
    }),
    collection: (name: string) => ({
      ...countQuery(name),
      doc: () => ({
        collection: (sub: string) => countQuery(sub),
      }),
    }),
    collectionGroup: (name: string) => countQuery(name),
    recursiveDelete,
    batch: () => ({ delete: batchDelete, update: vi.fn(), commit: vi.fn() }),
  };
  return { counts, db, recursiveDelete, emitWebhookEvent, batchDelete };
});

vi.mock("@/lib/firebase/admin", () => ({ getAdminDb: () => h.db }));
vi.mock("@/lib/api/webhooks/dispatch", () => ({ emitWebhookEvent: h.emitWebhookEvent }));
vi.mock("@/lib/api/auth", () => ({
  withApiAuth:
    (handler: (args: { params: { id: string }; ctx: unknown }) => Promise<Response>) =>
    (_req: Request, { params }: { params: { id: string } }) =>
      handler({
        params,
        ctx: {
          requestId: "req_1",
          apiVersion: "2026-01-01",
          agencyId: "ag-1",
          subAccountId: "sa-1",
          mode: "live",
        },
      }),
}));

import { DELETE } from "./route";

const call = () =>
  (DELETE as unknown as (r: Request, c: { params: { id: string } }) => Promise<Response>)(
    new Request("http://localhost/api/v1/contacts/c-1", { method: "DELETE" }),
    { params: { id: "c-1" } },
  );

beforeEach(() => {
  vi.clearAllMocks();
  for (const k of Object.keys(h.counts)) delete h.counts[k];
});

describe("DELETE /api/v1/contacts/:id", () => {
  it("refuses with 409 and deletes nothing while the contact has deals", async () => {
    h.counts.deals = 2;
    h.counts.quotes = 1;

    const res = await call();
    expect(res.status).toBe(409);
    const body = await res.json();
    expect(body.error.code).toBe("contact_has_links");
    expect(body.error.message).toContain("2 deals and 1 quote / invoice");
    expect(body.blockers).toEqual([
      { type: "deals", label: "deal", count: 2 },
      { type: "quotes", label: "quote / invoice", count: 1 },
    ]);

    expect(h.recursiveDelete).not.toHaveBeenCalled();
    expect(h.batchDelete).not.toHaveBeenCalled();
    expect(h.emitWebhookEvent).not.toHaveBeenCalled();
  });

  it("deletes an unlinked contact and emits contact.deleted", async () => {
    const res = await call();
    expect(res.status).toBe(200);
    expect(h.recursiveDelete).toHaveBeenCalledTimes(1);
    expect(h.batchDelete).not.toHaveBeenCalled();
    expect(h.emitWebhookEvent).toHaveBeenCalledWith(
      expect.objectContaining({ type: "contact.deleted" }),
    );
  });
});
