import "server-only";

import { NextResponse } from "next/server";
import { qstashIsConfigured, verifyQStashSignature } from "@/lib/automations/qstash";
import { computeGeography, geographiesInUse, writePlanLine } from "@/lib/market-meter/feed-store";
import { rentcastConfigured } from "@/lib/market-meter/rentcast";

export const dynamic = "force-dynamic";
export const maxDuration = 300;

/**
 * Monthly QStash callback: recompute every workspace's Market Meter from
 * the licensed feed. Per-ZIP results are cached for the month, so
 * workspaces sharing a market share lookups. No user action involved.
 */
export async function POST(request: Request) {
  if (!qstashIsConfigured()) return NextResponse.json({ error: "QStash is not configured." }, { status: 503 });
  const signature = request.headers.get("upstash-signature");
  if (!signature) return NextResponse.json({ error: "Missing Upstash-Signature header" }, { status: 401 });
  if (!(await verifyQStashSignature(signature, await request.text()))) {
    return NextResponse.json({ error: "Invalid signature" }, { status: 401 });
  }
  if (!rentcastConfigured()) return NextResponse.json({ ok: true, skipped: "RENTCAST_API_KEY not set" });

  // One compute per distinct geography, shared by every workspace in it.
  const areas = await geographiesInUse();
  let ok = 0;
  const failed: Array<{ geo: string; reason: string | null }> = [];
  for (const area of areas) {
    try {
      const doc = await computeGeography(area, "schedule");
      if (doc.log.ok) ok++;
      else failed.push({ geo: doc.label, reason: doc.log.reason });
    } catch (err) {
      console.error("[market-meter-refresh]", area, err);
      failed.push({ geo: `${area.level}-${area.code}`, reason: "error" });
    }
  }
  const plan = await writePlanLine(areas, ok);
  if (failed.length) console.warn("[market-meter-refresh] not refreshed", failed);
  return NextResponse.json({ ok: true, geographies: areas.length, refreshed: ok, notRefreshed: failed.length, plan });
}
