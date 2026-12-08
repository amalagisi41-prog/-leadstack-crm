import type { MeterView } from "@/lib/market-meter/reading";
import { geographyLabel, monthLabel } from "@/lib/market-meter/reading";

/**
 * Market Meter card body. Pure presentation (no data fetching) so every
 * state can be rendered in tests and previews. Restrained by design: one
 * gauge, the zone in words, the three inputs, geography, as-of and trend.
 */

const ZONES = [
  { from: 0, to: 20, label: "Strong buyer's", tone: "#c9d3e6" },
  { from: 20, to: 40, label: "Buyer's", tone: "#a9b9d6" },
  { from: 40, to: 60, label: "Balanced", tone: "#8199c2" },
  { from: 60, to: 80, label: "Seller's", tone: "#4f6ea6" },
  { from: 80, to: 100, label: "Strong seller's", tone: "#173B7A" },
];

const CX = 120;
const CY = 112;
const R = 92;

function point(score: number, r = R) {
  const angle = Math.PI * (1 - score / 100);
  return { x: CX + r * Math.cos(angle), y: CY - r * Math.sin(angle) };
}

function arc(from: number, to: number) {
  const a = point(from);
  const b = point(to);
  return `M ${a.x.toFixed(2)} ${a.y.toFixed(2)} A ${R} ${R} 0 0 1 ${b.x.toFixed(2)} ${b.y.toFixed(2)}`;
}

export function MarketMeterGauge({ score }: { score: number | null }) {
  const needle = score === null ? null : point(score, R - 18);
  return (
    <svg viewBox="0 0 240 128" role="img" aria-label={score === null ? "Market Meter: no reading" : `Market Meter score ${score} of 100`} className="w-full max-w-[280px]">
      {ZONES.map((z) => (
        <path
          key={z.from}
          d={arc(z.from + 0.6, z.to - 0.6)}
          fill="none"
          stroke={score === null ? "currentColor" : z.tone}
          strokeOpacity={score === null ? 0.12 : 1}
          strokeWidth={14}
        />
      ))}
      {needle ? (
        <>
          <line x1={CX} y1={CY} x2={needle.x} y2={needle.y} stroke="currentColor" strokeWidth={2.5} strokeLinecap="round" />
          <circle cx={CX} cy={CY} r={5} fill="currentColor" />
        </>
      ) : null}
      <text x={CX - R} y={CY + 14} fontSize="9" textAnchor="middle" fill="currentColor" opacity={0.6}>Buyer&apos;s</text>
      <text x={CX + R} y={CY + 14} fontSize="9" textAnchor="middle" fill="currentColor" opacity={0.6}>Seller&apos;s</text>
    </svg>
  );
}

function Stat({ label, value, detail }: { label: string; value: string; detail: string }) {
  return (
    <div className="min-w-0">
      <dt className="text-xs text-muted-foreground">{label}</dt>
      <dd className="text-base font-semibold tabular-nums">{value}</dd>
      <dd className="text-[11px] text-muted-foreground">{detail}</dd>
    </div>
  );
}

export function MarketMeterCardBody({ view }: { view: MeterView }) {
  if (view.state !== "reading") {
    return (
      <div className="flex flex-col items-center gap-2 text-center" data-testid="market-meter-empty">
        <MarketMeterGauge score={null} />
        <p className="text-sm font-medium">Not enough data yet</p>
        <p className="max-w-xs text-xs text-muted-foreground">
          {view.geography ? `${view.geography.name}, ${view.geography.state}: ` : ""}
          {view.reason}
        </p>
      </div>
    );
  }
  const trend = view.trend
    ? view.trend.direction === "flat"
      ? "No change from last month"
      : `${view.trend.direction === "up" ? "▲" : "▼"} ${Math.abs(view.trend.change)} pts vs last month`
    : "First reading";
  return (
    <div className="space-y-4" data-testid="market-meter-reading">
      <div className="flex flex-col items-center gap-1 text-center">
        <MarketMeterGauge score={view.score} />
        <p className="font-serif text-2xl leading-tight">{view.zone}</p>
        <p className="text-sm text-muted-foreground tabular-nums">
          {view.score} / 100 · {trend}
        </p>
      </div>
      <dl className="grid grid-cols-3 gap-3 border-t pt-3">
        <Stat label="Months of inventory" value={view.monthsOfInventory.toFixed(1)} detail={`${view.inputs.activeListings} active`} />
        <Stat label="Sale-to-list" value={`${(view.inputs.saleToListRatio * 100).toFixed(1)}%`} detail={`${view.inputs.closedSales90d} closings, 90 days`} />
        <Stat label="Median days on market" value={String(view.inputs.medianDaysOnMarket)} detail="closed sales" />
      </dl>
      <p className="text-xs text-muted-foreground">
        {geographyLabel(view)} · as of {monthLabel(view.month)} · {view.source}
        {view.stale ? " · more than two months old" : ""}
      </p>
    </div>
  );
}

/** Licensed-feed reading: inputs it has, inputs it can't produce, no score. */
export function MarketMeterFeedBody({ feed }: { feed: import("@/lib/market-meter/feed").FeedReading }) {
  const asOf = feed.asOf
    ? new Date(feed.asOf).toLocaleDateString("en-US", { month: "long", day: "numeric", year: "numeric", timeZone: "UTC" })
    : feed.month;
  return (
    <div className="space-y-4" data-testid="market-meter-feed">
      <div className="flex flex-col items-center gap-1 text-center">
        <MarketMeterGauge score={null} />
        <p className="text-sm font-medium">No score yet</p>
        <p className="max-w-sm text-xs text-muted-foreground">
          Our licensed data source publishes active listings only — no closed sales or sold prices — so we can&apos;t yet say
          whether this is a buyer&apos;s or seller&apos;s market, and we don&apos;t estimate it.
        </p>
      </div>
      <dl className="grid grid-cols-3 gap-3 border-t pt-3">
        <Stat label="Months of inventory" value="—" detail="Not available from our data source" />
        <Stat label="Sale-to-list" value="—" detail="Not available from our data source" />
        <Stat
          label="Median days on market"
          value={feed.medianDaysOnMarket === null ? "—" : String(feed.medianDaysOnMarket)}
          detail={feed.domApproximate ? "Active listings · approximate across ZIP codes" : "Active listings"}
        />
      </dl>
      <p className="text-xs text-muted-foreground">
        {feed.usedLabel}
        {feed.rolledUp ? ` (too few listings in ${areaLabelOf(feed.chosen)} on its own)` : ""} ·{" "}
        {feed.totalListings.toLocaleString("en-US")} active listings · as of {asOf} · RentCast
      </p>
    </div>
  );
}

function areaLabelOf(a: import("@/lib/market-meter/area").MarketArea): string {
  return a.level === "zip" ? `ZIP ${a.code}` : a.level === "national" ? "the United States" : "your area";
}
