"use client";

import { useEffect, useState } from "react";
import type { MeterView } from "@/lib/market-meter/reading";
import { MarketMeterCardBody } from "./market-meter-gauge";

/** Today-view card: loads the workspace's stored reading; never estimates. */
export function MarketMeterCard({ subAccountId }: { subAccountId: string }) {
  const [view, setView] = useState<MeterView | null>(null);
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    let active = true;
    fetch(`/api/sub-accounts/${subAccountId}/market-meter`)
      .then((r) => (r.ok ? r.json() : Promise.reject(new Error(String(r.status)))))
      .then((d: { meter: MeterView }) => active && setView(d.meter))
      .catch(() => active && setFailed(true));
    return () => {
      active = false;
    };
  }, [subAccountId]);
  return (
    <section className="rounded-2xl border bg-card p-4 sm:p-5" aria-labelledby="market-meter-title">
      <h2 id="market-meter-title" className="mb-3 text-sm font-semibold">Market Meter</h2>
      {view ? (
        <MarketMeterCardBody view={view} />
      ) : failed ? (
        <p className="text-sm text-muted-foreground">The Market Meter couldn&apos;t load. Refresh to try again.</p>
      ) : (
        <div className="h-48 animate-pulse rounded-xl bg-muted/50" />
      )}
    </section>
  );
}
