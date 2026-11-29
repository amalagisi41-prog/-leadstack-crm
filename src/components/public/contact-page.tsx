import Link from "next/link";
import { CUSTOM_BRAND } from "@/config/landing";

/**
 * Shared body for the public /contact and /support pages. No form backend:
 * the address is the contact channel, shown as a working mailto.
 */
export function ContactPage({ title, intro }: { title: string; intro: string }) {
  const email = CUSTOM_BRAND.supportEmail;
  return (
    <div className="mx-auto max-w-3xl px-4 py-16">
      <Link href="/" className="text-sm text-muted-foreground hover:text-primary">
        &larr; Back to home
      </Link>
      <article className="prose dark:prose-invert mt-8 max-w-none">
        <h1>{title}</h1>
        <p>{intro}</p>
        <p>
          Email us at <a href={`mailto:${email}`}>{email}</a>. We reply on
          business days.
        </p>
        <h2>Before you write</h2>
        <ul>
          <li>
            Setup and how-to questions are often answered in the{" "}
            <Link href="/help">Help Center</Link>.
          </li>
          <li>
            Plan and billing details are on the <Link href="/pricing">pricing page</Link>.
          </li>
          <li>
            Security questions: see <Link href="/security">Security</Link>.
          </li>
        </ul>
        <p>
          When you write, include your workspace name and, for a problem, the
          page address and what you clicked. That lets us find it straight away.
        </p>
      </article>
    </div>
  );
}
