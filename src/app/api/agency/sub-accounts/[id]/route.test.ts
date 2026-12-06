import { beforeEach, describe, expect, it, vi } from "vitest";

const updateMock = vi.fn(async () => undefined);
const batchSetMock = vi.fn();
const batchCommitMock = vi.fn(async () => undefined);
const membersGetMock = vi.fn(async () => ({
  docs: [{ id: "owner-1" }, { id: "member-2" }],
}));
const collectionMock = vi.fn(() => ({ get: membersGetMock }));
const docMock = vi.fn((path: string) => ({ path, update: updateMock }));

vi.mock("@/lib/auth/require-tenancy", () => ({
  requireSubAccountAdmin: vi.fn(async () => ({ uid: "owner-1", agencyId: "agency-1" })),
}));

vi.mock("firebase-admin/firestore", () => ({
  FieldValue: { serverTimestamp: () => "SERVER_TIMESTAMP" },
}));

vi.mock("@/lib/firebase/admin", () => ({
  getAdminDb: () => ({
    doc: docMock,
    collection: collectionMock,
    batch: () => ({ set: batchSetMock, commit: batchCommitMock }),
  }),
}));

import { PATCH } from "./route";

function makeRequest(body: unknown): Request {
  return new Request("http://localhost/api/agency/sub-accounts/sub-1", {
    method: "PATCH",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(body),
  });
}

const ctx = { params: Promise.resolve({ id: "sub-1" }) };

beforeEach(() => {
  updateMock.mockClear();
  batchSetMock.mockClear();
  batchCommitMock.mockClear();
  membersGetMock.mockClear();
  docMock.mockClear();
  collectionMock.mockClear();
});

describe("PATCH /api/agency/sub-accounts/[id]", () => {
  it("updates every member's denormalized workspace label when renamed", async () => {
    const response = await PATCH(makeRequest({ name: "Casey's Property Group" }), ctx);

    expect(response.status).toBe(200);
    expect(updateMock).toHaveBeenCalledWith(
      expect.objectContaining({ name: "Casey's Property Group" }),
    );
    expect(collectionMock).toHaveBeenCalledWith(
      "subAccounts/sub-1/subAccountMembers",
    );
    expect(batchSetMock).toHaveBeenCalledTimes(2);
    expect(batchSetMock).toHaveBeenNthCalledWith(
      1,
      expect.objectContaining({
        path: "userMemberships/owner-1/subAccounts/sub-1",
      }),
      { name: "Casey's Property Group" },
      { merge: true },
    );
    expect(batchSetMock).toHaveBeenNthCalledWith(
      2,
      expect.objectContaining({
        path: "userMemberships/member-2/subAccounts/sub-1",
      }),
      { name: "Casey's Property Group" },
      { merge: true },
    );
    expect(batchCommitMock).toHaveBeenCalledTimes(1);
  });

  it("does not rewrite member indexes when the workspace name is unchanged", async () => {
    const response = await PATCH(makeRequest({ timezone: "America/New_York" }), ctx);

    expect(response.status).toBe(200);
    expect(collectionMock).not.toHaveBeenCalled();
    expect(batchSetMock).not.toHaveBeenCalled();
  });
});
