"use client";

import { useEffect, useState } from "react";
import { toast } from "sonner";
import { CheckCircle2, Copy, MessagesSquare, XCircle } from "lucide-react";
import { Button } from "@/components/ui/button";

interface MetaDeploymentInfo {
  metaConfigured?: boolean;
  meta?: { callbackUrl: string; webhookUrl: string; webhookVerifyTokenSet: boolean; stateSecretSet: boolean };
}

/**
 * Agency owner's one-time Meta (Facebook & Instagram) app setup reference.
 * Shows whether the deployment has the Meta app credentials, and the ONE
 * redirect URI + webhook URL to register in the Meta app. Workspace admins
 * never see any of this — they only click Connect.
 */
export function MetaAppSetupSection() {
  const [info, setInfo] = useState<MetaDeploymentInfo | null>(null);
  useEffect(() => {
    fetch("/api/agency/deployment-config")
      .then((r) => r.json())
      .then((d: MetaDeploymentInfo) => setInfo(d))
      .catch(() => setInfo({}));
  }, []);

  const copy = (v: string, label: string) => {
    void navigator.clipboard.writeText(v);
    toast.success(`${label} copied.`);
  };

  const rows: { label: string; ok: boolean; hint: string }[] = [
    { label: "META_APP_ID and META_APP_SECRET", ok: info?.metaConfigured === true, hint: "Add both in Vercel → Settings → Environment Variables (Production), then redeploy." },
    { label: "META_WEBHOOK_VERIFY_TOKEN", ok: info?.meta?.webhookVerifyTokenSet === true, hint: "Any string you choose; enter the same value in the Meta app's Webhooks setup. Needed for inbox messages, not for posting." },
    { label: "AUTOMATIONS_TOKEN_SECRET", ok: info?.meta?.stateSecretSet === true, hint: "Signs the connect flow. Already used by unsubscribe links." },
  ];

  return (
    <section id="meta-app-setup" className="bg-card scroll-mt-6 rounded-2xl border p-5">
      <div className="flex items-center gap-2">
        <span className="flex h-8 w-8 items-center justify-center rounded-lg bg-pink-500/10 text-pink-600 dark:text-pink-400">
          <MessagesSquare className="h-4 w-4" />
        </span>
        <div>
          <h2 className="text-sm font-semibold">Facebook &amp; Instagram app setup</h2>
          <p className="text-muted-foreground text-xs">
            One-time setup in Meta for Developers. After this, each workspace admin just clicks Connect Facebook &amp; Instagram.
          </p>
        </div>
      </div>

      {info === null ? (
        <p className="text-muted-foreground mt-3 text-xs">Checking…</p>
      ) : (
        <>
          <ul className="mt-3 space-y-1.5 text-xs">
            {rows.map((r) => (
              <li key={r.label} className="flex items-start gap-1.5">
                {r.ok ? (
                  <CheckCircle2 className="mt-0.5 h-3.5 w-3.5 shrink-0 text-emerald-600 dark:text-emerald-400" />
                ) : (
                  <XCircle className="mt-0.5 h-3.5 w-3.5 shrink-0 text-amber-600 dark:text-amber-400" />
                )}
                <span>
                  <code>{r.label}</code> {r.ok ? "is set." : `is missing. ${r.hint}`}
                </span>
              </li>
            ))}
          </ul>
          {info.meta && (
            <div className="mt-3 space-y-2">
              {[
                { label: "Valid OAuth Redirect URI (Facebook Login → Settings)", value: info.meta.callbackUrl, name: "Redirect URI" },
                { label: "Webhook callback URL (Webhooks → Page and Instagram)", value: info.meta.webhookUrl, name: "Webhook URL" },
                { label: "Data deletion instructions URL (App settings → Basic)", value: `${new URL(info.meta.callbackUrl).origin}/data-deletion`, name: "Data deletion URL" },
              ].map((u) => (
                <div key={u.name}>
                  <p className="mb-1 text-[11px] font-medium">{u.label}</p>
                  <div className="flex items-center gap-2">
                    <code className="bg-muted/40 flex-1 truncate rounded px-2 py-1.5 text-[11px]">{u.value}</code>
                    <Button type="button" size="sm" variant="outline" onClick={() => copy(u.value, u.name)}>
                      <Copy className="mr-1 h-3 w-3" />
                      Copy
                    </Button>
                  </div>
                </div>
              ))}
              <div className="rounded-md border bg-muted/20 p-3 text-[11px]">
                <p className="font-medium text-foreground">Meta app dashboard checklist</p>
                <p className="mt-1">
                  In App settings → Basic, set App domain to <code>agentstackcrm.app</code>,
                  Privacy Policy URL to <code>https://agentstackcrm.app/privacy</code>,
                  and Data deletion instructions URL to the address above. In Facebook Login settings,
                  turn on Web OAuth and add the redirect URI above. This single redirect URI covers every workspace.
                </p>
                <p className="mt-2">
                  Add Facebook Login and Instagram business products. Set the Page and Instagram webhook
                  to the URL above using the same verify token as Vercel. Request App Review and any
                  required business verification before inviting regular customers.
                </p>
              </div>
            </div>
          )}
        </>
      )}
    </section>
  );
}
