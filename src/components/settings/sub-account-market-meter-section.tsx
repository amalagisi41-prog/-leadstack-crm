"use client";

import { useState } from "react";
import { toast } from "sonner";
import { Gauge } from "lucide-react";
import { useSubAccount } from "@/context/sub-account-context";
import { Button } from "@/components/ui/button";
import type { AreaLevel } from "@/lib/market-meter/area";
import { SAMPLE_FLOOR } from "@/lib/market-meter/score";

/**
 * Workspace Settings → Market Meter (admins). The card on Today has no
 * inputs; the two admin-only controls live here:
 *  - a different market, for a workspace whose service area differs from
 *    its address (otherwise worked out automatically);
 *  - "Manual reading", a bridge until a closed-sales source covers the
 *    market. Off by default; never prompted.
 */
export function SubAccountMarketMeterSection() {
  const { subAccountId, subAccount, isAdmin } = useSubAccount();
  const override = (subAccount as { marketMeterArea?: { level: AreaLevel; code: string } | null } | null)?.marketMeterArea ?? null;
  const [level, setLevel] = useState<AreaLevel>(override?.level ?? "county");
  const [value, setValue] = useState(override && override.level !== "county" ? override.code : "");
  const [manual, setManual] = useState({ activeListings: "", closedSales90d: "", saleToListPercent: "", medianDaysOnMarket: "", source: "" });
  const [busy, setBusy] = useState(false);
  const [zip, setZip] = useState((subAccount as { marketMeterZip?: string | null } | null)?.marketMeterZip ?? "");
  if (!isAdmin) return null;
  const url = `/api/sub-accounts/${subAccountId}/market-meter`;

  async function patch(body: unknown, ok: string) {
    setBusy(true);
    try {
      const r = await fetch(url, { method: "PATCH", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
      const d = (await r.json()) as { error?: string; refreshError?: string | null };
      if (!r.ok) throw new Error(d.error ?? "Couldn't save.");
      toast.success(ok);
      if (d.refreshError) toast.warning(d.refreshError);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Couldn't save.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <section id="market-meter" className="scroll-mt-24 rounded-xl border bg-card p-5" data-testid="settings-market-meter">
      <header className="mb-4 flex items-start gap-3">
        <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-primary/10 text-primary"><Gauge className="h-4 w-4" /></span>
        <div>
          <h2 className="text-base font-semibold">Market Meter</h2>
          <p className="mt-0.5 text-sm text-muted-foreground">
            The Today card works out ZIP, county, state and national markets from this workspace&apos;s address and refreshes them monthly.
          </p>
        </div>
      </header>

      <div className="mb-3 flex flex-wrap items-end gap-2 rounded-lg border px-4 py-3 text-sm" data-testid="settings-meter-zip">
        <label className="flex-1">
          <span className="mb-1 block font-medium">Office ZIP code</span>
          <span className="mb-1 block text-xs text-muted-foreground">Powers the card&apos;s ZIP tab when your business address on file has no ZIP.</span>
          <input className="h-9 w-32 rounded-md border bg-background px-2" inputMode="numeric" maxLength={5} value={zip} placeholder="06905" onChange={(e) => setZip(e.target.value.replace(/\D/g, ""))} />
        </label>
        <Button size="sm" disabled={busy || (zip.length > 0 && zip.length !== 5)} onClick={() => void patch({ zip }, zip ? "ZIP saved" : "ZIP cleared")}>Save ZIP</Button>
      </div>

      <details className="rounded-lg border px-4 py-3 text-sm">
        <summary className="cursor-pointer font-medium">Use a different market</summary>
        <p className="mt-2 text-xs text-muted-foreground">Only if this workspace serves a different area than its address. It becomes the card&apos;s default tab and what Zack answers about.</p>
        <div className="mt-3 flex flex-wrap items-end gap-2">
          <select className="h-9 rounded-md border bg-background px-2" value={level} onChange={(e) => setLevel(e.target.value as AreaLevel)}>
            <option value="zip">ZIP code</option>
            <option value="county">County</option>
            <option value="state">State</option>
          </select>
          <input className="h-9 min-w-[12rem] flex-1 rounded-md border bg-background px-2" value={value} placeholder={level === "zip" ? "06902" : level === "county" ? "Fairfield County, CT" : "CT"} onChange={(e) => setValue(e.target.value)} />
          <Button size="sm" disabled={busy || !value.trim()} onClick={() => void patch({ market: { level, value } }, "Market saved")}>Save</Button>
          {override && <Button size="sm" variant="outline" disabled={busy} onClick={() => void patch({ market: null }, "Back to the workspace's own location")}>Use my address</Button>}
        </div>
      </details>

      <details className="mt-3 rounded-lg border px-4 py-3 text-sm" data-testid="settings-manual-reading">
        <summary className="cursor-pointer font-medium">Manual reading</summary>
        <p className="mt-2 text-xs text-muted-foreground">
          Optional, off unless you add one. Enter your MLS&apos;s own monthly figures for the default market to show a buyer&apos;s/seller&apos;s score until the next monthly refresh.
          Needs at least {SAMPLE_FLOOR} closed sales in the last 90 days.
        </p>
        <div className="mt-3 grid grid-cols-2 gap-2 text-xs">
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
        <div className="mt-3 flex gap-2">
          <Button size="sm" disabled={busy} onClick={() => void patch({ manual }, "Manual reading saved")}>Save manual reading</Button>
          <Button size="sm" variant="outline" disabled={busy} onClick={() => void patch({ manual: null }, "Manual reading removed")}>Remove</Button>
        </div>
      </details>
    </section>
  );
}
