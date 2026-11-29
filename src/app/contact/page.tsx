import type { Metadata } from "next";
import { ContactPage } from "@/components/public/contact-page";

export const metadata: Metadata = {
  title: "Contact — AgentStack CRM",
  description: "How to reach the AgentStack team.",
};

export default function Contact() {
  return (
    <ContactPage
      title="Contact AgentStack"
      intro="Questions about AgentStack, your plan or getting started? Email the team directly."
    />
  );
}
