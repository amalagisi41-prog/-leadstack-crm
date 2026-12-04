import "server-only";

import type { LobEnvironment, MailAddress, MailFormat } from "@/types/direct-mail";
import { qrPlacement } from "./templates";

/**
 * Minimal Lob REST client (https://api.lob.com/v1, HTTP Basic auth with the
 * API key as username). Always called with the WORKSPACE'S OWN key — there is
 * no platform Lob account. Keys are never logged; errors carry Lob's message
 * only.
 */

const LOB_BASE = "https://api.lob.com/v1";
const TIMEOUT_MS = 20_000;

export class LobError extends Error {
  constructor(
    message: string,
    readonly status: number,
    readonly code: string | null,
  ) {
    super(message);
  }
}

export function keyEnvironment(key: string): LobEnvironment | null {
  if (/^test_[A-Za-z0-9]{10,}$/.test(key)) return "test";
  if (/^live_[A-Za-z0-9]{10,}$/.test(key)) return "live";
  return null;
}

export function last4(key: string): string {
  return key.slice(-4);
}

async function lobFetch<T>(
  apiKey: string,
  path: string,
  init: { method: "GET" | "POST"; body?: unknown; idempotencyKey?: string },
): Promise<T> {
  const headers: Record<string, string> = {
    Authorization: `Basic ${Buffer.from(`${apiKey}:`).toString("base64")}`,
    Accept: "application/json",
  };
  if (init.body !== undefined) headers["Content-Type"] = "application/json";
  if (init.idempotencyKey) headers["Idempotency-Key"] = init.idempotencyKey;

  let res: Response;
  try {
    res = await fetch(`${LOB_BASE}${path}`, {
      method: init.method,
      headers,
      body: init.body === undefined ? undefined : JSON.stringify(init.body),
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
  } catch {
    throw new LobError("Could not reach Lob. Try again in a moment.", 0, "network");
  }
  const json = (await res.json().catch(() => ({}))) as Record<string, unknown>;
  if (!res.ok) {
    const err = (json.error ?? {}) as { message?: string; code?: string };
    throw new LobError(err.message ?? `Lob returned ${res.status}.`, res.status, err.code ?? null);
  }
  return json as T;
}

/** Round-trips a cheap authenticated read to prove the key works. */
export async function verifyLobKey(apiKey: string): Promise<void> {
  await lobFetch(apiKey, "/postcards?limit=1", { method: "GET" });
}

function lobAddress(a: MailAddress): Record<string, string> {
  const out: Record<string, string> = {
    name: a.name.slice(0, 40),
    address_line1: a.line1,
    address_city: a.city,
    address_state: a.state,
    address_zip: a.zip,
    address_country: "US",
  };
  if (a.company) out.company = a.company.slice(0, 40);
  if (a.line2) out.address_line2 = a.line2;
  return out;
}

export interface UsVerification {
  deliverability: string;
  deliverable: boolean;
}

/** One US address verification (billed by Lob per its AV pricing). */
export async function verifyUsAddress(
  apiKey: string,
  a: Omit<MailAddress, "name">,
): Promise<UsVerification> {
  const r = await lobFetch<{ deliverability?: string }>(apiKey, "/us_verifications", {
    method: "POST",
    body: {
      primary_line: a.line1,
      secondary_line: a.line2 ?? "",
      city: a.city,
      state: a.state,
      zip_code: a.zip,
    },
  });
  const d = r.deliverability ?? "unknown";
  return {
    deliverability: d,
    deliverable: d === "deliverable" || d === "deliverable_unnecessary_unit" || d === "deliverable_incorrect_unit",
  };
}

export interface CreatePieceInput {
  format: MailFormat;
  to: MailAddress;
  from: MailAddress;
  front?: string;
  back?: string;
  file?: string;
  mergeVariables: Record<string, string>;
  qrRedirectUrl: string;
  description: string;
  metadata: Record<string, string>;
  /** Stable per piece so a retried QStash step can't double-print. */
  idempotencyKey: string;
}

/**
 * Creates one postcard or letter. Returns Lob's id. Lob's response carries
 * no price, so the ledger records the rate-card price applied at submission.
 */
export async function createLobPiece(apiKey: string, input: CreatePieceInput): Promise<{ id: string }> {
  const common = {
    description: input.description.slice(0, 255),
    to: lobAddress(input.to),
    from: lobAddress(input.from),
    merge_variables: input.mergeVariables,
    metadata: input.metadata,
    use_type: "marketing",
    mail_type: "usps_first_class",
    qr_code: { ...qrPlacement(input.format), redirect_url: input.qrRedirectUrl },
  };
  if (input.format === "postcard_4x6") {
    return lobFetch<{ id: string }>(apiKey, "/postcards", {
      method: "POST",
      idempotencyKey: input.idempotencyKey,
      body: { ...common, size: "4x6", front: input.front, back: input.back },
    });
  }
  return lobFetch<{ id: string }>(apiKey, "/letters", {
    method: "POST",
    idempotencyKey: input.idempotencyKey,
    body: {
      ...common,
      file: input.file,
      color: false,
      double_sided: false,
      address_placement: "top_first_page",
    },
  });
}
