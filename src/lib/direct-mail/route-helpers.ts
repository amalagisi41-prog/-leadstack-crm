import "server-only";

import { NextResponse } from "next/server";
import { requireSubAccountAdmin, requireSubAccountMember } from "@/lib/auth/require-tenancy";
import type { SubAccountDoc } from "@/types";
import type { MailCampaignDoc, MailTemplateKey } from "@/types/direct-mail";
import { campaignsCol } from "./campaigns-service";
import { requireDirectMailEnabled } from "./gate";
import { MAIL_TEMPLATES } from "./templates";

type Ctx = { params: Promise<{ id: string; campaignId?: string }> };

export interface DmContext {
  subAccountId: string;
  sub: SubAccountDoc;
  uid: string;
  email: string | null;
  role: string;
  isAgencyOwner: boolean;
}

/** Member (or admin) of the workspace AND Direct Mail enabled for it. */
export async function dmAccess(
  request: Request,
  ctx: Ctx,
  opts: { admin?: boolean } = {},
): Promise<DmContext | NextResponse> {
  const { id: subAccountId } = await ctx.params;
  const access = opts.admin
    ? await requireSubAccountAdmin(request, subAccountId)
    : await requireSubAccountMember(request, subAccountId);
  if (access instanceof NextResponse) return access;
  const gate = await requireDirectMailEnabled(subAccountId);
  if (!gate.ok) return gate.response;
  return {
    subAccountId,
    sub: gate.sub,
    uid: access.uid,
    email: (access as { email?: string }).email || null,
    role: access.subAccountRole,
    isAgencyOwner: access.subAccountRole === "agencyOwner",
  };
}

export async function loadCampaign(
  subAccountId: string,
  campaignId: string | undefined,
): Promise<MailCampaignDoc | NextResponse> {
  if (!campaignId) return NextResponse.json({ error: "Not found" }, { status: 404 });
  const snap = await campaignsCol().doc(campaignId).get();
  const c = snap.data() as MailCampaignDoc | undefined;
  // Strict workspace isolation: a campaign id from another workspace is a 404.
  if (!c || c.subAccountId !== subAccountId) {
    return NextResponse.json({ error: "Not found" }, { status: 404 });
  }
  return c;
}

/** Validates and normalizes the editable fields of a draft. */
export function parseDraftFields(
  body: Record<string, unknown>,
): { ok: true; fields: Partial<MailCampaignDoc> } | { ok: false; error: string } {
  const fields: Partial<MailCampaignDoc> = {};
  const str = (v: unknown, max: number) => (typeof v === "string" ? v.trim().slice(0, max) : "");

  if (body.name !== undefined) fields.name = str(body.name, 120) || "Untitled mail campaign";
  if (body.templateKey !== undefined) {
    const key = body.templateKey as MailTemplateKey;
    if (!MAIL_TEMPLATES[key]) return { ok: false, error: "Unknown template." };
    fields.templateKey = key;
    fields.format = MAIL_TEMPLATES[key].format;
  }
  if (body.audience !== undefined) {
    const a = body.audience as Record<string, unknown>;
    if (a?.kind === "all") fields.audience = { kind: "all" };
    else if (a?.kind === "tag" && typeof a.tag === "string" && a.tag.trim()) {
      fields.audience = { kind: "tag", tag: a.tag.trim().slice(0, 100) };
    } else if (a?.kind === "contacts" && Array.isArray(a.contactIds)) {
      const ids = (a.contactIds as unknown[])
        .filter((x): x is string => typeof x === "string" && /^[A-Za-z0-9_-]{1,128}$/.test(x))
        .slice(0, 2000);
      fields.audience = { kind: "contacts", contactIds: Array.from(new Set(ids)) };
    } else return { ok: false, error: "Pick an audience." };
  }
  if (body.property !== undefined) {
    const p = (body.property ?? null) as Record<string, unknown> | null;
    fields.property = p
      ? {
          address: str(p.address, 120),
          soldPrice: str(p.soldPrice, 40),
          photoUrl: str(p.photoUrl, 1000),
          listingId: typeof p.listingId === "string" ? p.listingId.slice(0, 128) : null,
        }
      : null;
    if (fields.property?.photoUrl && !/^https:\/\//.test(fields.property.photoUrl)) {
      return { ok: false, error: "The property photo must be an https:// image URL." };
    }
  }
  if (body.offerLine !== undefined) fields.offerLine = str(body.offerLine, 280);
  if (body.landingUrl !== undefined) {
    const u = str(body.landingUrl, 1000);
    if (u) {
      try {
        const parsed = new URL(u);
        if (parsed.protocol !== "https:") return { ok: false, error: "The landing page must be an https:// URL." };
      } catch {
        return { ok: false, error: "The landing page URL isn't valid." };
      }
    }
    fields.landingUrl = u;
  }
  return { ok: true, fields };
}

export function tsMillis(v: unknown): number {
  if (v && typeof v === "object" && "toMillis" in v && typeof (v as { toMillis: unknown }).toMillis === "function") {
    return (v as { toMillis: () => number }).toMillis();
  }
  return 0;
}

export function serialize(c: MailCampaignDoc) {
  const iso = (v: unknown) => (tsMillis(v) ? new Date(tsMillis(v)).toISOString() : null);
  return {
    ...c,
    createdAt: iso(c.createdAt),
    updatedAt: iso(c.updatedAt),
    confirmedAt: iso(c.confirmedAt),
    submittedAt: iso(c.submittedAt),
  };
}
