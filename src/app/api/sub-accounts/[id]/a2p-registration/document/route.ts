import "server-only";

import { NextResponse } from "next/server";
import { FieldValue } from "firebase-admin/firestore";
import { getStorage } from "firebase-admin/storage";
import { requireSubAccountAdmin } from "@/lib/auth/require-tenancy";
import { getAdminDb } from "@/lib/firebase/admin";

/**
 * Upload the EIN letter (IRS CP-575 or 147C) against the A2P registration.
 * Stored at a2p/{subAccountId}/… in Storage, which storage.rules deny to
 * every client — it's read back only by the server at submission time.
 */
const MAX_BYTES = 10 * 1024 * 1024;
const ALLOWED = new Set(["application/pdf", "image/png", "image/jpeg"]);

export async function POST(
  request: Request,
  ctx: { params: Promise<{ id: string }> },
) {
  const { id: subAccountId } = await ctx.params;
  const access = await requireSubAccountAdmin(request, subAccountId);
  if (access instanceof NextResponse) return access;

  const bucketName = process.env.NEXT_PUBLIC_FIREBASE_STORAGE_BUCKET;
  if (!bucketName) {
    return NextResponse.json(
      { error: "File storage isn't set up on this deployment yet." },
      { status: 503 },
    );
  }

  let file: File | null = null;
  try {
    const form = await request.formData();
    const f = form.get("file");
    file = f instanceof File ? f : null;
  } catch {
    file = null;
  }
  if (!file) return NextResponse.json({ error: "Choose a file to upload." }, { status: 400 });
  if (!ALLOWED.has(file.type)) {
    return NextResponse.json({ error: "Upload a PDF, PNG or JPEG." }, { status: 400 });
  }
  if (file.size > MAX_BYTES) {
    return NextResponse.json({ error: "That file is over 10 MB." }, { status: 400 });
  }

  const safeName = file.name.replace(/[^\w.\- ]+/g, "_").slice(0, 120) || "ein-letter";
  const path = `a2p/${subAccountId}/ein-letter-${Date.now()}-${safeName}`;
  const buffer = Buffer.from(await file.arrayBuffer());
  await getStorage().bucket(bucketName).file(path).save(buffer, {
    resumable: false,
    metadata: { contentType: file.type },
  });

  const einDocument = { name: safeName, path, contentType: file.type, size: file.size };
  await getAdminDb()
    .doc(`subAccounts/${subAccountId}`)
    .set({ a2pRegistration: { einDocument }, updatedAt: FieldValue.serverTimestamp() }, { merge: true });

  return NextResponse.json({ ok: true, einDocument });
}

/** Remove the private EIN letter and clear its registration marker. */
export async function DELETE(
  request: Request,
  ctx: { params: Promise<{ id: string }> },
) {
  const { id: subAccountId } = await ctx.params;
  const access = await requireSubAccountAdmin(request, subAccountId);
  if (access instanceof NextResponse) return access;

  const ref = getAdminDb().doc(`subAccounts/${subAccountId}`);
  const snap = await ref.get();
  if (!snap.exists) return NextResponse.json({ error: "Workspace not found." }, { status: 404 });
  const registration = snap.get("a2pRegistration") as { einDocument?: { path?: unknown } | null } | undefined;
  const path = registration?.einDocument?.path;

  if (typeof path === "string" && path.startsWith(`a2p/${subAccountId}/`)) {
    const bucketName = process.env.NEXT_PUBLIC_FIREBASE_STORAGE_BUCKET;
    if (!bucketName) {
      return NextResponse.json({ error: "File storage isn't set up on this deployment yet." }, { status: 503 });
    }
    try {
      await getStorage().bucket(bucketName).file(path).delete({ ignoreNotFound: true });
    } catch {
      return NextResponse.json({ error: "The stored EIN letter could not be deleted. Try again." }, { status: 502 });
    }
  }

  await ref.update({
    "a2pRegistration.einDocument": null,
    updatedAt: FieldValue.serverTimestamp(),
  });
  return NextResponse.json({ ok: true });
}
