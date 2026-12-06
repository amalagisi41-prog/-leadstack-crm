import "server-only";

import { NextResponse } from "next/server";
import { getAdminAuth } from "@/lib/firebase/admin";
import { computeMeter, validateInputs, type MeterInputs } from "@/lib/market-meter/score";
import { geoKey, type MeterGeography } from "@/lib/market-meter/geography";
import { readingDocId, readingsCollection } from "@/lib/market-meter/store";
import type { MeterReadingDoc } from "@/lib/market-meter/reading";

/**
 * Monthly Market Meter figures, entered by the agency owner from the MLS's
 * own published statistics (closed-sale data only; never portal estimates).
 *   GET → this agency's stored readings
 *   PUT → save one geography × month: { geography, month, inputs, source }
 * Re-saving the same geography and month replaces it.
 */
async function readOwner(request: Request): Promise<{ uid: string; agencyId: string } | NextResponse> {
  const uid = request.headers.get("x-user-uid");
  if (!uid) return NextResponse.json({ error: "Not authenticated" }, { status: 401 });
  const claims = ((await getAdminAuth().getUser(uid)).customClaims ?? {}) as {
    agencyRole?: string;
    agencyId?: string;
    status?: string;
  };
  if (claims.status !== "active") return NextResponse.json({ error: "Account inactive" }, { status: 403 });
  if (claims.agencyRole !== "owner" || !claims.agencyId) {
    return NextResponse.json({ error: "Agency owner only" }, { status: 403 });
  }
  return { uid, agencyId: claims.agencyId };
}

export async function GET(request: Request) {
  const owner = await readOwner(request);
  if (owner instanceof NextResponse) return owner;
  const snap = await readingsCollection(owner.agencyId).get();
  const readings = snap.docs
    .map((d) => d.data() as MeterReadingDoc)
    .sort((a, b) => b.month.localeCompare(a.month) || a.geoKey.localeCompare(b.geoKey))
    .map((r) => ({ ...r, result: computeMeter(r.inputs) }));
  return NextResponse.json({ readings });
}

export async function PUT(request: Request) {
  const owner = await readOwner(request);
  if (owner instanceof NextResponse) return owner;
  let body: { geography?: Partial<MeterGeography>; month?: string; inputs?: Partial<MeterInputs>; source?: string };
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "Invalid JSON body" }, { status: 400 });
  }
  const g = body.geography ?? {};
  const name = typeof g.name === "string" ? g.name.trim().slice(0, 80) : "";
  const state = typeof g.state === "string" ? g.state.trim().toUpperCase().slice(0, 2) : "";
  if (!name || !/^[A-Z]{2}$/.test(state) || (g.level !== "town" && g.level !== "county")) {
    return NextResponse.json({ error: "Name the town or county, its two-letter state, and the level." }, { status: 400 });
  }
  const month = typeof body.month === "string" ? body.month : "";
  if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(month)) {
    return NextResponse.json({ error: "Month must be YYYY-MM." }, { status: 400 });
  }
  const inputs = body.inputs ?? {};
  const err = validateInputs(inputs);
  if (err) return NextResponse.json({ error: err }, { status: 400 });
  const source = typeof body.source === "string" ? body.source.trim().slice(0, 160) : "";
  if (!source) return NextResponse.json({ error: "Name the MLS source of these figures." }, { status: 400 });

  const geography: MeterGeography = { level: g.level, name, state };
  const doc: MeterReadingDoc = {
    geoKey: geoKey(geography),
    geography,
    month,
    inputs: inputs as MeterInputs,
    source,
    enteredByUid: owner.uid,
    computedAt: new Date().toISOString(),
  };
  await readingsCollection(owner.agencyId).doc(readingDocId(geography, month)).set(doc);
  return NextResponse.json({ reading: doc, result: computeMeter(doc.inputs) });
}
