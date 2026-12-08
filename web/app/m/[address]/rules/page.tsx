import { SiteHeader } from "@/components/SiteHeader";
import { RulesHistory } from "@/components/market/RulesHistory";

export default async function RulesPage({ params }: { params: Promise<{ address: string }> }) {
  const { address } = await params;
  return (
    <>
      <SiteHeader />
      <main id="main" className="container history-wrap">
        <RulesHistory address={address} />
      </main>
    </>
  );
}
