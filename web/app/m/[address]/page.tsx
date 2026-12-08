import { SiteHeader } from "@/components/SiteHeader";
import { MarketScreen } from "@/components/market/MarketScreen";

export default async function MarketPage({ params }: { params: Promise<{ address: string }> }) {
  const { address } = await params;
  return (
    <>
      <SiteHeader />
      <main id="main" className="container app-main">
        <MarketScreen address={address} />
      </main>
    </>
  );
}
