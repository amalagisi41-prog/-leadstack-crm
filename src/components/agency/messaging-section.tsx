"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { Loader2, Mail, MessageSquare, Radio } from "lucide-react";

interface MessagingConfig {
  /** True only for the deployment operator — gates credential details. */
  internal?: boolean;
  sms: {
    configured: boolean;
    fromNumber: string | null;
    accountSidMasked: string | null;
    authTokenSet: boolean | null;
  };
  email: {
    configured: boolean;
    fromAddress: string | null;
    apiKeySet: boolean | null;
  };
}

/**
 * A green/red status pill. `neutral` renders grey for a state that is set up
 * but not live (Prompt 79): never green, never red.
 */
function StatusPill({ ok, label, neutral = false }: { ok: boolean; label: string; neutral?: boolean }) {
  const tone = neutral
    ? { wrap: "bg-muted text-muted-foreground", dot: "bg-muted-foreground" }
    : ok
      ? { wrap: "bg-emerald-500/10 text-emerald-600 dark:text-emerald-400", dot: "bg-emerald-500" }
      : { wrap: "bg-red-500/10 text-red-600 dark:text-red-400", dot: "bg-red-500" };
  return (
    <span
      className={
        "inline-flex items-center gap-1.5 rounded-full px-2 py-0.5 text-[11px] font-medium " + tone.wrap
      }
    >
      <span className={"inline-block h-1.5 w-1.5 rounded-full " + tone.dot} />
      {label}
    </span>
  );
}

/** One label/value row in a provider block. */
function Field({ label, value }: { label: string; value: string }) {
  return (
    <div className="flex items-center justify-between gap-3 py-1.5">
      <span className="text-xs text-muted-foreground">{label}</span>
      <span className="truncate font-mono text-xs">{value}</span>
    </div>
  );
}

export function MessagingSection() {
  const [config, setConfig] = useState<MessagingConfig | null>(null);
  const [error, setError] = useState(false);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    let alive = true;
    (async () => {
      try {
        const res = await fetch("/api/agency/messaging-config");
        if (!res.ok) throw new Error();
        const d = (await res.json()) as MessagingConfig;
        if (alive) setConfig(d);
      } catch {
        if (alive) setError(true);
      } finally {
        if (alive) setLoading(false);
      }
    })();
    return () => {
      alive = false;
    };
  }, []);

  return (
    <section className="space-y-5 rounded-2xl border bg-card p-5">
      <div className="flex items-center gap-2">
        <span className="flex h-8 w-8 items-center justify-center rounded-lg bg-sky-500/10 text-sky-600 dark:text-sky-400">
          <Radio className="h-4 w-4" />
        </span>
        <div>
          <h2 className="text-sm font-semibold">Messaging</h2>
          <p className="text-xs text-muted-foreground">
            Email provider availability and workspace texting setup. Each
            realtor workspace has its own Twilio sender.
          </p>
        </div>
      </div>

      {loading ? (
        <div className="flex justify-center py-6 text-muted-foreground">
          <Loader2 className="h-5 w-5 animate-spin" />
        </div>
      ) : error || !config ? (
        <p className="text-xs text-muted-foreground">
          Couldn&rsquo;t load messaging configuration.
        </p>
      ) : (
        <div className="space-y-4">
          {/* SMS — Twilio */}
          <div className="rounded-xl border bg-background p-4">
            <div className="mb-2 flex items-center justify-between">
              <span className="flex items-center gap-2 text-sm font-medium">
                <MessageSquare className="h-4 w-4 text-muted-foreground" />
                Text messaging
              </span>
              <StatusPill
                ok={false}
                neutral={config.sms.configured}
                label={config.sms.configured ? "Credentials set" : "Not available"}
              />
            </div>
            <p className="mt-2 text-[11px] text-muted-foreground">
              AgentStack-managed provisioning is not live yet, so no workspace
              gets a shared number from here. Workspaces can connect their own
              Twilio number under Settings → SMS.
            </p>

          </div>

          {/* Email — Resend */}
          <div className="rounded-xl border bg-background p-4">
            <div className="mb-2 flex items-center justify-between">
              <span className="flex items-center gap-2 text-sm font-medium">
                <Mail className="h-4 w-4 text-muted-foreground" />
                Email sending
              </span>
              <StatusPill
                ok={config.email.configured}
                label={config.email.configured ? "Ready" : "Not available"}
              />
            </div>
            <div className="divide-y">
              <Field
                label="Sends from"
                value={config.email.fromAddress ?? "—"}
              />
              {config.internal ? (
                <Field
                  label="API key (internal)"
                  value={config.email.apiKeySet ? "Set" : "Not set"}
                />
              ) : null}
            </div>
            {!config.email.configured ? (
              <p className="mt-2 text-[11px] text-muted-foreground">
                No shared email sender is available. Each workspace can connect
                its own email account from its Connect page.
              </p>
            ) : null}
          </div>

          {config.internal ? (
            <p className="rounded-md border border-dashed p-2 text-[11px] text-muted-foreground">
              <span className="mr-1 rounded bg-slate-800 px-1 py-0.5 text-[9px] font-semibold tracking-wide text-white uppercase">
                Internal
              </span>
              Platform Twilio credentials are not used as a customer sender.
              Email deployment settings are maintained by the operator.
              Live checks are on{" "}
              <Link href="/agency" className="underline underline-offset-2">
                Agency → Internal
              </Link>
              .
            </p>
          ) : null}
        </div>
      )}
    </section>
  );
}
