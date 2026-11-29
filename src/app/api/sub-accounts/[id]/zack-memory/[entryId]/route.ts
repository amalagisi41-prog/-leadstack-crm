import "server-only";

import { NextResponse } from "next/server";
import { requireSubAccountMember } from "@/lib/auth/require-tenancy";
import { deleteMemory, MemoryError, replaceMemory } from "@/lib/assistant/memory-store";
import { isMemoryCategory } from "@/lib/assistant/memory";

type Ctx = { params: Promise<{ id: string; entryId: string }> };

/** Edit from the settings page. */
export async function PATCH(request: Request, ctx: Ctx) {
  const { id, entryId } = await ctx.params;
  const access = await requireSubAccountMember(request, id);
  if (access instanceof NextResponse) return access;
  let body: Record<string, unknown>;
  try {
    body = (await request.json()) as Record<string, unknown>;
  } catch {
    return NextResponse.json({ error: "Invalid JSON body" }, { status: 400 });
  }
  try {
    const entry = await replaceMemory(id, entryId, {
      category: isMemoryCategory(body.category) ? body.category : undefined,
      fact: String(body.fact ?? ""),
      source: { type: "user_stated", via: "settings" },
      uid: access.uid,
    });
    return NextResponse.json({ entry });
  } catch (err) {
    if (err instanceof MemoryError) return NextResponse.json({ error: err.message }, { status: err.status });
    throw err;
  }
}

/** Forget: from settings, or from confirming Zack's "forget" proposal. */
export async function DELETE(request: Request, ctx: Ctx) {
  const { id, entryId } = await ctx.params;
  const access = await requireSubAccountMember(request, id);
  if (access instanceof NextResponse) return access;
  try {
    const removed = await deleteMemory(id, entryId);
    return NextResponse.json({ removed });
  } catch (err) {
    if (err instanceof MemoryError) return NextResponse.json({ error: err.message }, { status: err.status });
    throw err;
  }
}
