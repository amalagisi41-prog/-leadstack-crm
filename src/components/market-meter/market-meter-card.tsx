"use client";

import { useEffect, useState } from "react";
import type { WorkspaceMeterView } from "@/lib/market-meter/workspace-view";
import type { PlanLine, RefreshLog, TabLevel } from "@/lib/market-meter/feed-store";
import { monthLabel, monthsBehind } from "@/lib/market-meter/reading";
import { MarketMeterFeedBody, MarketMeterGauge } from "./market-meter-gauge";

interface TabPayload {
  tab: TabLevel;
  defaultTab: TabLevel;
  tabs: Record<TabLevel, string | null>;
  view: WorkspaceMeterView;
  lastRefresh: RefreshLog | null;
  lastAttemptAt: string | null;
  plan: PlanLine | null;
  timezone?: string;
  canEdit: boolean;
}

const ORDER: TabLevel[] = ["zip", "county", "state", "national"];
const FALLBACK: Record<TabLevel, string> = { zip: "ZIP", county: "County", state: "State", national: "United States" };

function dateOf(iso: string, timeZone?: string): string {
  try {
    return new Date(iso).toLocaleDateString("en-US", { month: "long", day: "numeric", year: "numeric", timeZone: timeZone || "America/New_York" });
  } catch {
    return new Date(iso).toLocaleDateString("en-US", { month: "long", day: "numeric", year: "numeric" });
  }
}

/**
 * Today-view Market Meter (Prompt 68 addendum): four tabs worked out from the
 * workspace's own location. No inputs, no save, no refresh button — each tab
 * loads its reading automatically and refreshes monthly.
 */
export function MarketMeterCard({ subAccountId }: { subAccountId: string }) {
  const [tab, setTab] = useState<TabLevel | null>(null);
  const [byTab, setByTab] = useState<Partial<Record<TabLevel, TabPayload>>>({});
  const [meta, setMeta] = useState<{ tabs: Record<TabLevel, string | null>; defaultTab: TabLevel } | null>(null);
  const [failed, setFailed] = useState(false);
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    if (tab && byTab[tab]) return;
    let active = true;
    setLoading(true);
    fetch(`/api/sub-accounts/${subAccountId}/market-meter${tab ? `?tab=${tab}` : ""}`)
      .then((r) => (r.ok ? r.json() : Promise.reject(new Error(String(r.status)))))
      .then((d: TabPayload) => {
        if (!active) return;
        setByTab((prev) => ({ ...prev, [d.tab]: d }));
        setMeta({ tabs: d.tabs, defaultTab: d.defaultTab });
        if (!tab) setTab(d.tab);
      })
      .catch(() => active && setFailed(true))
      .finally(() => active && setLoading(false));
    return () => {
      active = false;
    };
  }, [subAccountId, tab, byTab]);

  const data = tab ? byTab[tab] : undefined;
  const v = data?.view;
  const updated = v?.kind === "feed" ? v.feed.refreshedAt : v?.kind === "manual" ? v.manual.enteredAt : null;
  const attempted = !updated ? data?.lastAttemptAt ?? null : null;

  return (
    <section className="rounded-2xl border bg-card p-4 sm:p-5" aria-labelledby="market-meter-title">
      <h2 id="market-meter-title" className="mb-3 text-sm font-semibold">Market Meter</h2>
      {meta && (
        <div role="tablist" aria-label="Market" className="mb-4 flex flex-wrap gap-1 rounded-lg bg-muted/50 p-1 text-xs">
          {ORDER.map((l) => (
            <button
              key={l}
              role="tab"
              type="button"
              aria-selected={tab === l}
              data-testid={`meter-tab-${l}`}
              className={`flex-1 rounded-md px-2 py-1.5 ${tab === l ? "bg-background font-medium shadow-sm" : "text-muted-foreground"}`}
              onClick={() => setTab(l)}
            >
              {meta.tabs[l] ?? FALLBACK[l]}
            </button>
          ))}
        </div>
      )}

      {v ? (
        v.kind === "feed" ? (
          <MarketMeterFeedBody feed={v.feed} />
        ) : v.kind === "manual" ? (
          <div className="space-y-4" data-testid="market-meter-manual">
            <div className="flex flex-col items-center gap-1 text-center">
              <MarketMeterGauge score={v.meter.score} />
              <p className="font-serif text-2xl leading-tight">{v.meter.zone}</p>
              <p className="text-sm text-muted-foreground tabular-nums">{v.meter.score} / 100</p>
            </div>
            <dl className="grid grid-cols-3 gap-3 border-t pt-3 text-center">
              <div><dt className="text-xs text-muted-foreground">Months of inventory</dt><dd className="font-semibold">{v.meter.monthsOfInventory.toFixed(1)}</dd></div>
              <div><dt className="text-xs text-muted-foreground">Sale-to-list</dt><dd className="font-semibold">{(v.manual.inputs.saleToListRatio * 100).toFixed(1)}%</dd></div>
              <div><dt className="text-xs text-muted-foreground">Median days on market</dt><dd className="font-semibold">{v.manual.inputs.medianDaysOnMarket}</dd></div>
            </dl>
            <p className="text-xs text-muted-foreground">
              Manual reading · {v.areaLabel} · {monthLabel(v.manual.month)} · entered {dateOf(v.manual.enteredAt, data?.timezone)} · {v.manual.source}
              {monthsBehind(v.manual.month, new Date()) > 2 ? " · more than two months old" : ""}
            </p>
          </div>
        ) : (
          <div className="flex flex-col items-center gap-2 text-center" data-testid="market-meter-empty">
            <MarketMeterGauge score={null} />
            <p className="text-sm font-medium">No reading yet</p>
            <p className="max-w-sm text-xs text-muted-foreground">
              {v.areaLabel ? `${v.areaLabel}: ` : ""}
              {v.reason}
            </p>
            <p className="max-w-sm text-xs text-muted-foreground">
              Our licensed source provides active listings and days on market. A buyer&apos;s or seller&apos;s market score arrives when a closed-sales source connects.
            </p>
          </div>
        )
      ) : failed ? (
        <p className="text-sm text-muted-foreground">The Market Meter couldn&apos;t load. Refresh the page to try again.</p>
      ) : (
        <div className="h-48 animate-pulse rounded-xl bg-muted/50" aria-busy={loading} />
      )}

      {v && (
        <p className="mt-3 text-[11px] text-muted-foreground" data-testid="refreshes-monthly">
          {updated ? `Updated ${dateOf(updated, data?.timezone)}` : attempted ? `Last checked ${dateOf(attempted, data?.timezone)}` : "Not checked yet"} · refreshes monthly
        </p>
      )}

      {data?.canEdit && data.plan && (
        <p className={`mt-3 text-[11px] ${data.plan.warn ? "font-medium text-amber-700 dark:text-amber-400" : "text-muted-foreground"}`} data-testid="plan-line-header">
          Market data plan: used {data.plan.used} of {data.plan.plan.toLocaleString("en-US")} in {data.plan.month} · {data.plan.geographiesRefreshed} geographies refreshed this cycle · projected {data.plan.projectedLookups} lookups a month across all workspaces
          {data.plan.warn ? " — over 80% of the plan; step up the RentCast tier." : ""}
        </p>
      )}
      {data?.canEdit && data.lastRefresh && (
        <details className="mt-3 text-[11px] text-muted-foreground" data-testid="market-refresh-log">
          <summary className="cursor-pointer">What the last data refresh found (admins only)</summary>
          {data.plan && (
            <p className={`mt-1 ${data.plan.warn ? "font-medium text-amber-700 dark:text-amber-400" : ""}`} data-testid="plan-line">
              Plan: {data.plan.used} of {data.plan.plan} lookups used in {data.plan.month} · {data.plan.geographiesRefreshed} geographies refreshed this cycle ·
              projected {data.plan.projectedLookups} lookups a month across all workspaces
              {data.plan.warn ? ` — over 80% of the plan; step up the RentCast tier before it runs out.` : ""}
            </p>
          )}
          <p className="mt-1">
            {new Date(data.lastRefresh.at).toLocaleString("en-US")} · {data.lastRefresh.areaLabel} · {data.lastRefresh.callsThisRefresh} lookups ·{" "}
            {data.lastRefresh.callsUsedThisMonth} of {data.lastRefresh.monthlyBudget} used this month
          </p>
          <ul className="mt-1 list-disc pl-4">
            {data.lastRefresh.levels.map((l) => (
              <li key={l.label}>
                {l.label}: {l.zips} ZIPs ({l.fromCache} cached, {l.fetched} looked up) — {l.withData} with figures, {l.noData} with none
                {l.unexpectedShape ? `, ${l.unexpectedShape} unexpected format (${(l.sampleShapeKeys ?? []).join(", ")})` : ""}
                {l.errors ? `, ${l.errors} errors (${Object.entries(l.errorStatuses).map(([k, n]) => `HTTP ${k} ×${n}`).join(", ")}): ${l.sampleError ?? ""}` : ""}
                {` · ${l.totalListings} active listings`}
              </li>
            ))}
          </ul>
          {data.lastRefresh.reason && <p className="mt-1">{data.lastRefresh.reason}</p>}
        </details>
      )}
    </section>
  );
}
