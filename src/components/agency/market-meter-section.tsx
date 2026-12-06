"use client";

import { useCallback, useEffect, useState } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { SAMPLE_FLOOR, type MeterScore } from "@/lib/market-meter/score";
import { monthLabel, type MeterReadingDoc } from "@/lib/market-meter/reading";

type Row = MeterReadingDoc & { result: MeterScore | null };

const EMPTY = {
  level: "town" as "town" | "county",
  name: "",
  state: "CT",
  month: "",
  activeListings: "",
  closedSales90d: "",
  saleToListPct: "",
  medianDaysOnMarket: "",
  source: "SmartMLS monthly market statistics",
};

/**
 * Agency Settings → Market Meter. The monthly figures come from the MLS's
 * own published closed-sale statistics; this form records them and shows
 * the score they produce. Portal estimates do not belong here.
 */
export function MarketMeterSection() {
  const [rows, setRows] = useState<Row[]>([]);
  const [form, setForm] = useState(EMPTY);
  const [saving, setSaving] = useState(false);

  const load = useCallback(async () => {
    const r = await fetch("/api/agency/market-meter");
    if (r.ok) setRows(((await r.json()) as { readings: Row[] }).readings);
  }, []);
  useEffect(() => {
    void load();
  }, [load]);

  const set = (k: keyof typeof EMPTY) => (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement>) =>
    setForm((f) => ({ ...f, [k]: e.target.value }));

  async function save(e: React.FormEvent) {
    e.preventDefault();
    setSaving(true);
    try {
      const r = await fetch("/api/agency/market-meter", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          geography: { level: form.level, name: form.name, state: form.state },
          month: form.month,
          source: form.source,
          inputs: {
            activeListings: Number(form.activeListings),
            closedSales90d: Number(form.closedSales90d),
            saleToListRatio: Number(form.saleToListPct) / 100,
            medianDaysOnMarket: Number(form.medianDaysOnMarket),
          },
        }),
      });
      const d = await r.json();
      if (!r.ok) throw new Error(d.error ?? "Couldn't save.");
      toast.success(
        d.result
          ? `Saved: ${d.result.zone}, score ${d.result.score}.`
          : `Saved. Fewer than ${SAMPLE_FLOOR} closings, so no score will show for this area.`,
      );
      setForm((f) => ({ ...EMPTY, level: f.level, state: f.state, source: f.source }));
      await load();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Couldn't save.");
    } finally {
      setSaving(false);
    }
  }

  return (
    <section id="market-meter" className="space-y-4 rounded-2xl border bg-card p-5">
      <div>
        <h2 className="text-lg font-semibold">Market Meter figures</h2>
        <p className="text-sm text-muted-foreground">
          Enter each month&apos;s closed-sale statistics from your MLS (for example SmartMLS&apos;s monthly town and
          county reports). Each workspace&apos;s Market Meter reads its service-area town, or the county when the town
          has fewer than {SAMPLE_FLOOR} closings in 90 days. Use MLS figures only, never Zillow or other portal
          estimates.
        </p>
      </div>
      <form onSubmit={save} className="grid gap-3 sm:grid-cols-2">
        <div className="space-y-1">
          <Label htmlFor="mm-level">Area type</Label>
          <select id="mm-level" value={form.level} onChange={set("level")} className="h-9 w-full rounded-md border bg-background px-2 text-sm">
            <option value="town">Town</option>
            <option value="county">County</option>
          </select>
        </div>
        <div className="space-y-1">
          <Label htmlFor="mm-name">{form.level === "town" ? "Town" : "County (e.g. Fairfield County)"}</Label>
          <Input id="mm-name" value={form.name} onChange={set("name")} required />
        </div>
        <div className="space-y-1">
          <Label htmlFor="mm-state">State</Label>
          <Input id="mm-state" value={form.state} onChange={set("state")} maxLength={2} required />
        </div>
        <div className="space-y-1">
          <Label htmlFor="mm-month">Month the figures cover</Label>
          <Input id="mm-month" type="month" value={form.month} onChange={set("month")} required />
        </div>
        <div className="space-y-1">
          <Label htmlFor="mm-active">Active listings (end of month)</Label>
          <Input id="mm-active" type="number" min={0} step={1} value={form.activeListings} onChange={set("activeListings")} required />
        </div>
        <div className="space-y-1">
          <Label htmlFor="mm-closed">Closed sales, last 3 months</Label>
          <Input id="mm-closed" type="number" min={0} step={1} value={form.closedSales90d} onChange={set("closedSales90d")} required />
        </div>
        <div className="space-y-1">
          <Label htmlFor="mm-ratio">Sale-to-list ratio (%)</Label>
          <Input id="mm-ratio" type="number" min={50} max={150} step={0.1} value={form.saleToListPct} onChange={set("saleToListPct")} required />
        </div>
        <div className="space-y-1">
          <Label htmlFor="mm-dom">Median days on market</Label>
          <Input id="mm-dom" type="number" min={0} step={1} value={form.medianDaysOnMarket} onChange={set("medianDaysOnMarket")} required />
        </div>
        <div className="space-y-1 sm:col-span-2">
          <Label htmlFor="mm-source">Source</Label>
          <Input id="mm-source" value={form.source} onChange={set("source")} required />
        </div>
        <div className="sm:col-span-2">
          <Button type="submit" disabled={saving}>{saving ? "Saving…" : "Save figures"}</Button>
        </div>
      </form>
      {rows.length ? (
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead className="text-left text-xs text-muted-foreground">
              <tr>
                <th className="py-1 pr-3 font-medium">Area</th>
                <th className="py-1 pr-3 font-medium">Month</th>
                <th className="py-1 pr-3 font-medium">Active</th>
                <th className="py-1 pr-3 font-medium">Closed (90d)</th>
                <th className="py-1 pr-3 font-medium">MOI</th>
                <th className="py-1 pr-3 font-medium">Sale-to-list</th>
                <th className="py-1 pr-3 font-medium">Median DOM</th>
                <th className="py-1 font-medium">Reading</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((r) => (
                <tr key={`${r.geoKey}-${r.month}`} className="border-t tabular-nums">
                  <td className="py-1.5 pr-3">{r.geography.name}, {r.geography.state}</td>
                  <td className="py-1.5 pr-3">{monthLabel(r.month)}</td>
                  <td className="py-1.5 pr-3">{r.inputs.activeListings}</td>
                  <td className="py-1.5 pr-3">{r.inputs.closedSales90d}</td>
                  <td className="py-1.5 pr-3">{r.result ? r.result.monthsOfInventory.toFixed(1) : "—"}</td>
                  <td className="py-1.5 pr-3">{(r.inputs.saleToListRatio * 100).toFixed(1)}%</td>
                  <td className="py-1.5 pr-3">{r.inputs.medianDaysOnMarket}</td>
                  <td className="py-1.5">{r.result ? `${r.result.zone} (${r.result.score})` : "Not enough data"}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : (
        <p className="text-sm text-muted-foreground">No figures entered yet. Every workspace shows &quot;Not enough data yet&quot; until you add some.</p>
      )}
    </section>
  );
}
