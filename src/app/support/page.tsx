import type { Metadata } from "next";
import { ContactPage } from "@/components/public/contact-page";

export const metadata: Metadata = {
  title: "Support — AgentStack CRM",
  description: "Get help with your AgentStack workspace.",
};

export default function Support() {
  return (
    <ContactPage
      title="AgentStack Support"
      intro="Stuck on setup, a connection or something that isn't working? Email support and we'll help."
    />
  );
}
