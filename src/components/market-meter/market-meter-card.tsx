"use client";

import { useEffect, useState } from "react";
import { toast } from "sonner";
import type { AreaLevel } from "@/lib/market-meter/area";
import type { WorkspaceMeterView } from "@/lib/market-meter/workspace-view";
import type { RefreshLog } from "@/lib/market-meter/feed-store";
import { monthLabel } from "@/lib/market-meter/reading";
import { SAMPLE_FLOOR } from "@/lib/market-meter/score";
import { Button } from "@/components/ui/button";
import { MarketMeterFeedBody, MarketMeterGauge } from "./market-meter-gauge";

interface MeterPayload {
  view: WorkspaceMeterView;
  area: { level: AreaLevel; value: string } | null;
  areaLabel: string | null;
  manual: { enteredAt: string } | null;
  canEdit: boolean;
  lastRefresh: RefreshLog | null;
  refreshError?: string | null;
}

function enteredOn(iso: string): string {
  return new Date(iso).toLocaleDateString("en-US", { month: "long", day: "numeric", year: "numeric", timeZone: "UTC" });
}

const PLACEHOLDER: Record<AreaLevel, string> = { zip: "06902", county: "Fairfield County, CT", state: "CT", national: "" };

/** Today-view card for the workspace's chosen market; never estimates. */
export function MarketMeterCard({ subAccountId }: { subAccountId: string }) {
  const [data, setData] = useState<MeterPayload | null>(null);
  const [failed, setFailed] = useState(false);
  const [mode, setMode] = useState<"view" | "market" | "manual">("view");
  const [level, setLevel] = useState<AreaLevel>("county");
  const [value, setValue] = useState("");
  const [manual, setManual] = useState({ activeListings: "", closedSales90d: "", saleToListPercent: "", medianDaysOnMarket: "", source: "" });
  const [saving, setSaving] = useState(false);
  const url = `/api/sub-accounts/${subAccountId}/market-meter`;

  useEffect(() => {
    let active = true;
    fetch(url)
      .then((r) => (r.ok ? r.json() : Promise.reject(new Error(String(r.status)))))
      .then((d: MeterPayload) => active && setData(d))
      .catch(() => active && setFailed(true));
    return () => {
      active = false;
    };
  }, [url]);

  function openMarketEditor() {
    // Prefill with the real current value, so Save works without retyping.
    setLevel(data?.area?.level ?? "county");
    setValue(data?.area?.value ?? "");
    setMode("market");
  }

  async function patch(body: unknown, after?: (d: MeterPayload) => void) {
    setSaving(true);
    try {
      const r = await fetch(url, { method: "PATCH", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
      const d = (await r.json()) as MeterPayload & { error?: string };
      if (!r.ok) throw new Error(d.error ?? "Couldn't save.");
      setData(d);
      setMode("view");
      after?.(d);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Couldn't save.");
    } finally {
      setSaving(false);
    }
  }

  const v = data?.view;
  return (
    <section className="rounded-2xl border bg-card p-4 sm:p-5" aria-labelledby="market-meter-title">
      <div className="mb-3 flex items-center justify-between gap-2">
        <h2 id="market-meter-title" className="text-sm font-semibold">
          Market Meter{data?.areaLabel ? <span className="font-normal text-muted-foreground"> · {data.areaLabel}</span> : null}
        </h2>
        {data?.canEdit && mode === "view" && (
          <span className="flex gap-3 text-xs">
            <button type="button" className="text-primary underline underline-offset-2" onClick={openMarketEditor}>Change market</button>
            <button type="button" className="text-primary underline underline-offset-2" onClick={() => setMode("manual")}>Manual reading</button>
          </span>
        )}
      </div>

      {mode === "market" && (
        <div className="mb-4 flex flex-wrap items-end gap-2 rounded-xl bg-muted/40 p-3" data-testid="market-picker">
          <label className="text-xs">
            <span className="mb-1 block text-muted-foreground">Market</span>
            <select
              className="h-9 rounded-md border bg-background px-2 text-sm"
              value={level}
              onChange={(e) => {
                const next = e.target.value as AreaLevel;
                setLevel(next);
                setValue(next === data?.area?.level ? data.area.value : "");
              }}
            >
              <option value="zip">ZIP code</option>
              <option value="county">County</option>
              <option value="state">State</option>
              <option value="national">National</option>
            </select>
          </label>
          {level !== "national" && (
            <label className="min-w-[10rem] flex-1 text-xs">
              <span className="mb-1 block text-muted-foreground">{level === "zip" ? "ZIP code" : level === "county" ? "County, state" : "State"}</span>
              <input
                className="h-9 w-full rounded-md border bg-background px-2 text-sm"
                value={value}
                placeholder={PLACEHOLDER[level]}
                onChange={(e) => setValue(e.target.value)}
                data-testid="market-value"
              />
            </label>
          )}
          <Button size="sm" disabled={saving} onClick={() => void patch({ level, value }, (d) => d.refreshError && toast.warning(d.refreshError))}>
            {saving ? "Calculating…" : "Save"}
          </Button>
          <Button size="sm" variant="ghost" onClick={() => setMode("view")} disabled={saving}>Cancel</Button>
        </div>
      )}

      {mode === "manual" && (
        <form
          className="mb-4 space-y-3 rounded-xl bg-muted/40 p-3 text-xs"
          data-testid="manual-reading"
          onSubmit={(e) => {
            e.preventDefault();
            void patch({ manual });
          }}
        >
          <p className="text-sm font-medium">Manual reading{data?.areaLabel ? ` for ${data.areaLabel}` : ""}</p>
          <p className="text-muted-foreground">
            Optional. Use your MLS&apos;s own monthly statistics. Needs at least {SAMPLE_FLOOR} closed sales in the last 90 days.
            It shows a score until the next monthly data refresh.
          </p>
          <div className="grid grid-cols-2 gap-2">
            {([
              ["activeListings", "Active listings"],
              ["closedSales90d", "Closed sales, last 90 days"],
              ["saleToListPercent", "Sale-to-list (%)"],
              ["medianDaysOnMarket", "Median days on market"],
            ] as const).map(([k, label]) => (
              <label key={k}>
                <span className="mb-1 block text-muted-foreground">{label}</span>
                <input inputMode="decimal" className="h-9 w-full rounded-md border bg-background px-2 text-sm" value={manual[k]} onChange={(e) => setManual({ ...manual, [k]: e.target.value })} />
              </label>
            ))}
            <label className="col-span-2">
              <span className="mb-1 block text-muted-foreground">Source (e.g. SmartMLS, November)</span>
              <input className="h-9 w-full rounded-md border bg-background px-2 text-sm" value={manual.source} onChange={(e) => setManual({ ...manual, source: e.target.value })} />
            </label>
          </div>
          <div className="flex flex-wrap gap-2">
            <Button size="sm" type="submit" disabled={saving}>Save manual reading</Button>
            {data?.manual && (
              <Button size="sm" type="button" variant="outline" disabled={saving} onClick={() => void patch({ manual: null })}>Remove manual reading</Button>
            )}
            <Button size="sm" type="button" variant="ghost" onClick={() => setMode("view")} disabled={saving}>Cancel</Button>
          </div>
        </form>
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
              Manual reading · {v.areaLabel} · {monthLabel(v.manual.month)} · entered {enteredOn(v.manual.enteredAt)} · {v.manual.source}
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
          </div>
        )
      ) : failed ? (
        <p className="text-sm text-muted-foreground">The Market Meter couldn&apos;t load. Refresh to try again.</p>
      ) : (
        <div className="h-48 animate-pulse rounded-xl bg-muted/50" />
      )}
      {data?.canEdit && data.lastRefresh && (
        <details className="mt-3 text-[11px] text-muted-foreground" data-testid="market-refresh-log">
          <summary className="cursor-pointer">What the last data refresh found</summary>
          <p className="mt-1">
            {new Date(data.lastRefresh.at).toLocaleString("en-US")} · {data.lastRefresh.areaLabel} · {data.lastRefresh.callsThisRefresh} lookups this refresh ·{" "}
            {data.lastRefresh.callsUsedThisMonth} of {data.lastRefresh.monthlyBudget} used this month
          </p>
          <ul className="mt-1 list-disc pl-4">
            {data.lastRefresh.levels.map((l) => (
              <li key={l.label}>
                {l.label}: {l.zips} ZIPs ({l.fromCache} from this month&apos;s cache, {l.fetched} looked up) — {l.withData} with figures, {l.noData} with none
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
