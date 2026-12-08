import "server-only";

import { NextResponse } from "next/server";
import { qstashIsConfigured, verifyQStashSignature } from "@/lib/automations/qstash";
import { getAdminDb } from "@/lib/firebase/admin";
import { loadTabs, refreshWorkspaceFeed, TAB_LEVELS } from "@/lib/market-meter/feed-store";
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

  const subs = await getAdminDb().collection("subAccounts").select().get();
  let ok = 0;
  const failed: Array<{ id: string; reason: string }> = [];
  for (const d of subs.docs) {
    try {
      const tabs = await loadTabs(d.id);
      for (const tab of TAB_LEVELS) {
        const r = await refreshWorkspaceFeed(d.id, tab, tabs.areas[tab] ?? null);
        if (r.ok) ok++;
        else failed.push({ id: `${d.id}/${tab}`, reason: r.reason });
      }
    } catch (err) {
      console.error("[market-meter-refresh]", d.id, err);
      failed.push({ id: d.id, reason: "error" });
    }
  }
  if (failed.length) console.warn("[market-meter-refresh] not refreshed", failed);
  return NextResponse.json({ ok: true, refreshed: ok, notRefreshed: failed.length });
}
