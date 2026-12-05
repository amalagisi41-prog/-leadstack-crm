import type { Metadata } from "next";
import Link from "next/link";
import { LEGAL_ENTITY } from "@/config/legal";

export const metadata: Metadata = {
  title: "Data Deletion Instructions",
  description:
    "How to disconnect Facebook and Instagram from AgentStack and request deletion of personal information.",
};

export default function DataDeletionPage() {
  return (
    <main className="mx-auto max-w-3xl px-4 py-16">
      <Link href="/" className="text-sm text-muted-foreground hover:text-primary">
        &larr; Back to home
      </Link>
      <article className="prose dark:prose-invert mt-8 max-w-none">
        <h1>Data Deletion Instructions</h1>
        <p>
          You can disconnect Facebook and Instagram from a workspace at any
          time. To request deletion of information AgentStack holds about you,
          contact us using the instructions below.
        </p>

        <h2>Disconnect Facebook and Instagram</h2>
        <ol>
          <li>Sign in to the AgentStack workspace.</li>
          <li>Open Workspace Settings and choose Facebook &amp; Instagram.</li>
          <li>Select Disconnect and confirm.</li>
        </ol>
        <p>
          Disconnecting removes the workspace&apos;s saved Meta connection.
          Existing message history and scheduled posts remain in the workspace.
          Disconnecting does not delete information held by Meta; use Meta&apos;s
          own account settings to manage data there.
        </p>

        <h2>Request deletion of personal information</h2>
        <p>
          Email{" "}
          <a href={`mailto:${LEGAL_ENTITY.contactEmail}?subject=Data%20deletion%20request`}>
            {LEGAL_ENTITY.contactEmail}
          </a>{" "}
          with the subject “Data deletion request.” Include your name, the
          Facebook or Instagram account involved, the AgentStack workspace
          name, and what information you want deleted. Do not include your
          password, access tokens, or other login credentials.
        </p>
        <p>
          We may ask for information needed to verify your identity. Requests
          about contacts, leads, conversations, or other customer records may
          need to be handled by the realtor or workspace that controls those
          records. See our{" "}
          <Link href="/privacy">Privacy Policy</Link> for details about data
          roles, rights, and retention.
        </p>
      </article>
    </main>
  );
}
