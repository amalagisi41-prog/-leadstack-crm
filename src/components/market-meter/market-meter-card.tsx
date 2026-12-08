"use client";

import { useEffect, useState } from "react";
import { toast } from "sonner";
import type { MeterView } from "@/lib/market-meter/reading";
import type { FeedReading } from "@/lib/market-meter/feed";
import type { AreaLevel } from "@/lib/market-meter/area";
import { Button } from "@/components/ui/button";
import { MarketMeterCardBody, MarketMeterFeedBody } from "./market-meter-gauge";

interface MeterPayload {
  meter: MeterView;
  feed: FeedReading | null;
  areaLabel: string | null;
  canEdit: boolean;
  refreshError?: string | null;
}

const PLACEHOLDER: Record<AreaLevel, string> = {
  zip: "06902",
  county: "Fairfield County, CT",
  state: "CT",
  national: "",
};

/** Today-view card: the workspace's chosen market, read from stored data; never estimates. */
export function MarketMeterCard({ subAccountId }: { subAccountId: string }) {
  const [data, setData] = useState<MeterPayload | null>(null);
  const [failed, setFailed] = useState(false);
  const [editing, setEditing] = useState(false);
  const [level, setLevel] = useState<AreaLevel>("county");
  const [value, setValue] = useState("");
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

  async function save() {
    setSaving(true);
    try {
      const r = await fetch(url, { method: "PATCH", headers: { "content-type": "application/json" }, body: JSON.stringify({ level, value }) });
      const d = (await r.json()) as MeterPayload & { error?: string };
      if (!r.ok) throw new Error(d.error ?? "Couldn't save that market.");
      setData(d);
      setEditing(false);
      if (d.refreshError) toast.warning(d.refreshError);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Couldn't save that market.");
    } finally {
      setSaving(false);
    }
  }

  const manualWins = data?.meter.state === "reading" && (!data.feed || data.meter.month >= data.feed.month);

  return (
    <section className="rounded-2xl border bg-card p-4 sm:p-5" aria-labelledby="market-meter-title">
      <div className="mb-3 flex items-center justify-between gap-2">
        <h2 id="market-meter-title" className="text-sm font-semibold">
          Market Meter{data?.areaLabel ? <span className="font-normal text-muted-foreground"> · {data.areaLabel}</span> : null}
        </h2>
        {data?.canEdit && !editing && (
          <button type="button" className="text-xs text-primary underline underline-offset-2" onClick={() => setEditing(true)}>
            Change market
          </button>
        )}
      </div>
      {editing && (
        <div className="mb-4 flex flex-wrap items-end gap-2 rounded-xl bg-muted/40 p-3" data-testid="market-picker">
          <label className="text-xs">
            <span className="mb-1 block text-muted-foreground">Market</span>
            <select className="h-9 rounded-md border bg-background px-2 text-sm" value={level} onChange={(e) => setLevel(e.target.value as AreaLevel)}>
              <option value="zip">ZIP code</option>
              <option value="county">County</option>
              <option value="state">State</option>
              <option value="national">National</option>
            </select>
          </label>
          {level !== "national" && (
            <label className="min-w-[10rem] flex-1 text-xs">
              <span className="mb-1 block text-muted-foreground">{level === "zip" ? "ZIP code" : level === "county" ? "County, state" : "State"}</span>
              <input className="h-9 w-full rounded-md border bg-background px-2 text-sm" value={value} placeholder={PLACEHOLDER[level]} onChange={(e) => setValue(e.target.value)} />
            </label>
          )}
          <Button size="sm" onClick={() => void save()} disabled={saving}>{saving ? "Calculating…" : "Save"}</Button>
          <Button size="sm" variant="ghost" onClick={() => setEditing(false)} disabled={saving}>Cancel</Button>
        </div>
      )}
      {data ? (
        manualWins || !data.feed ? (
          <MarketMeterCardBody view={data.meter} />
        ) : (
          <MarketMeterFeedBody feed={data.feed} />
        )
      ) : failed ? (
        <p className="text-sm text-muted-foreground">The Market Meter couldn&apos;t load. Refresh to try again.</p>
      ) : (
        <div className="h-48 animate-pulse rounded-xl bg-muted/50" />
      )}
    </section>
  );
}
