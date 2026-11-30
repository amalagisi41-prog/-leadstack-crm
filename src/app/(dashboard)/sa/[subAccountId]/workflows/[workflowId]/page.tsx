import { WorkflowBuilderLoader } from "@/components/workflows/workflow-builder-loader";
import type { BuilderReadiness } from "@/components/workflows/workflow-builder";
import { getAdminDb } from "@/lib/firebase/admin";
import { emailIsConfigured, tenantFrom } from "@/lib/comms/resend";
import {
  subAccountTwilioIsConfigured,
  subAccountWhatsappIsConfigured,
} from "@/lib/comms/twilio";
import { qstashIsConfigured } from "@/lib/automations/qstash";
import type { SubAccountDoc } from "@/types";

export const dynamic = "force-dynamic";

export default async function WorkflowBuilderPage({
  params,
}: {
  params: Promise<{ subAccountId: string; workflowId: string }>;
}) {
  const { subAccountId, workflowId } = await params;

  // Resolve which send-integrations can ACTUALLY run, server-side. Every input
  // is readable here — the deployment env vars, the sub-account's own
  // twilioConfig, and (for WhatsApp) its approved-template inventory — so a
  // doomed step is flagged deterministically. This replaces the client's
  // optimistic, defaults-open probe that left a step unflagged whenever the
  // probe failed or hadn't resolved. Mirrors exactly what the engine does at
  // send time (engine.ts execSendSms / execWhatsappTemplate).
  const db = getAdminDb();
  const [snap, approvedWhatsapp] = await Promise.all([
    db.doc(`subAccounts/${subAccountId}`).get(),
    // WhatsApp also needs ≥1 Meta-approved template — with none, every
    // whatsapp_template node is skipped (no template to send), so the channel
    // counts as not-ready even when the gate + sender are configured.
    db
      .collection(`subAccounts/${subAccountId}/whatsappTemplates`)
      .where("status", "==", "approved")
      .limit(1)
      .get(),
  ]);
  const sub = snap.data() as SubAccountDoc | undefined;
  const tc = sub?.twilioConfig ?? null;

  // Customer SMS readiness only considers this workspace's own sender.
  const smsSub = subAccountTwilioIsConfigured(tc);
  const emailSub = tenantFrom(sub) !== undefined;
  const emailAgency = emailIsConfigured();
  const whatsappGate = sub?.whatsappEnabledByAgency === true;
  const whatsappSender = subAccountWhatsappIsConfigured(tc);
  const whatsappTemplate = !approvedWhatsapp.empty;

  const readiness: BuilderReadiness = {
    schedulerReady: qstashIsConfigured(),
    emailReady: emailAgency,
    smsReady: smsSub,
    whatsappReady: whatsappGate && whatsappSender && whatsappTemplate,
    detail: {
      smsSub,
      emailSub,
      emailAgency,
      whatsappGate,
      whatsappSender,
      whatsappTemplate,
    },
  };

  return (
    <WorkflowBuilderLoader
      saId={subAccountId}
      workflowId={workflowId}
      readiness={readiness}
    />
  );
}
