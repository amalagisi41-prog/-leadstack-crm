import "server-only";

import { NextResponse } from "next/server";
import { requireSubAccountMember } from "@/lib/auth/require-tenancy";
import { addMemory, listMemory, MemoryError, replaceMemory } from "@/lib/assistant/memory-store";
import { isMemoryCategory } from "@/lib/assistant/memory";

/**
 * Zack's memory for ONE workspace. Every call verifies membership of the
 * workspace in the URL and only ever touches that workspace's memory.
 *
 * POST is the only way a memory is created or replaced. Zack itself never
 * calls it: Zack can only PROPOSE a memory, and this route runs when the
 * agent clicks "Remember" on that proposal (or saves in settings).
 */

export async function GET(request: Request, ctx: { params: Promise<{ id: string }> }) {
  const { id } = await ctx.params;
  const access = await requireSubAccountMember(request, id);
  if (access instanceof NextResponse) return access;
  return NextResponse.json({ entries: await listMemory(id) });
}

export async function POST(request: Request, ctx: { params: Promise<{ id: string }> }) {
  const { id } = await ctx.params;
  const access = await requireSubAccountMember(request, id);
  if (access instanceof NextResponse) return access;
  let body: Record<string, unknown>;
  try {
    body = (await request.json()) as Record<string, unknown>;
  } catch {
    return NextResponse.json({ error: "Invalid JSON body" }, { status: 400 });
  }
  if (body.confirmed !== true) {
    return NextResponse.json({ error: "A memory is only saved after you confirm it." }, { status: 400 });
  }
  if (!isMemoryCategory(body.category)) {
    return NextResponse.json({ error: "Choose a category." }, { status: 400 });
  }
  const via: "chat" | "settings" = body.via === "settings" ? "settings" : "chat";
  try {
    const source = { type: "user_stated" as const, via };
    const entry =
      typeof body.replacesId === "string" && body.replacesId
        ? await replaceMemory(id, body.replacesId, { category: body.category, fact: String(body.fact ?? ""), source, uid: access.uid })
        : await addMemory(id, { category: body.category, fact: String(body.fact ?? ""), source, uid: access.uid });
    return NextResponse.json({ entry });
  } catch (err) {
    if (err instanceof MemoryError) return NextResponse.json({ error: err.message }, { status: err.status });
    throw err;
  }
}
