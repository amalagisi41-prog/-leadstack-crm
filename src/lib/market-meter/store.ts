import "server-only";

import { getAdminDb } from "@/lib/firebase/admin";
import type { BusinessProfileContent } from "@/types/business-profile";
import { geoKey, primaryTownFromServiceArea, countyFor, type MeterGeography } from "./geography";
import { resolveMeterView, type MeterReadingDoc, type MeterView } from "./reading";

/** Readings live under the agency: agencies/{agencyId}/marketMeterReadings/{geoKey}__{YYYY-MM}. */
export function readingsCollection(agencyId: string) {
  return getAdminDb().collection(`agencies/${agencyId}/marketMeterReadings`);
}

export function readingDocId(geography: MeterGeography, month: string) {
  return `${geoKey(geography)}__${month}`;
}

async function readingsFor(agencyId: string, key: string): Promise<MeterReadingDoc[]> {
  const snap = await readingsCollection(agencyId).where("geoKey", "==", key).get();
  return snap.docs.map((d) => d.data() as MeterReadingDoc);
}

/** The workspace's Market Meter: its service-area town, rolling up to the county. */
export async function loadWorkspaceMeter(subAccountId: string, now = new Date()): Promise<MeterView> {
  const db = getAdminDb();
  const [sub, profile] = await Promise.all([
    db.doc(`subAccounts/${subAccountId}`).get(),
    db.doc(`subAccounts/${subAccountId}/businessProfile/main`).get(),
  ]);
  const agencyId = sub.data()?.agencyId as string | undefined;
  const town = primaryTownFromServiceArea(
    ((profile.data() as Partial<BusinessProfileContent> | undefined)?.serviceAreas ?? "") as string,
  );
  if (!agencyId) return { state: "not-enough-data", geography: town, reason: "Workspace has no agency." };
  const keys = [town && geoKey(town)];
  if (town?.level === "town") {
    const county = countyFor(town.name, town.state);
    if (county) keys.push(geoKey({ level: "county", name: county, state: town.state }));
  }
  const loaded = new Map<string, MeterReadingDoc[]>();
  await Promise.all(
    keys.filter((k): k is string => Boolean(k)).map(async (k) => loaded.set(k, await readingsFor(agencyId, k))),
  );
  return resolveMeterView(town, (k) => loaded.get(k) ?? [], now);
}
