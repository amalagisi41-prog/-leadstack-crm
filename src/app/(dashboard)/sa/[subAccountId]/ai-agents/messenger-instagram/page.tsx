import { MetaChannelSection } from "@/components/ai-agents/meta-channel-section";

/**
 * Messenger & Instagram channel page — operational settings only. The shared
 * persona lives on the Overview page; the Page connection lives in Workspace
 * Settings → Facebook & Instagram.
 */
export default function AiAgentsMetaPage() {
  return (
    <div className="mx-auto max-w-3xl">
      <MetaChannelSection />
    </div>
  );
}
