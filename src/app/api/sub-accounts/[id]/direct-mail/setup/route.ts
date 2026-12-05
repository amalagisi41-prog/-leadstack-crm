import "server-only";

import { NextResponse } from "next/server";
import { requireSubAccountMember } from "@/lib/auth/require-tenancy";
import { requireDirectMailEnabled } from "@/lib/direct-mail/gate";
import { directMailWebhookUrl, loadDirectMailSetup } from "@/lib/direct-mail/setup-state";

/** GET — the workspace's Direct Mail setup checklist, derived from real state. */
export async function GET(request: Request, ctx: { params: Promise<{ id: string }> }) {
  const { id: subAccountId } = await ctx.params;
  const access = await requireSubAccountMember(request, subAccountId);
  if (access instanceof NextResponse) return access;
  const gate = await requireDirectMailEnabled(subAccountId);
  if (!gate.ok) return gate.response;
  const progress = await loadDirectMailSetup(subAccountId, gate.sub);
  return NextResponse.json({ progress, webhookUrl: directMailWebhookUrl(subAccountId) });
}
