import { SiteHeader } from "@/components/SiteHeader";
import { Receipt } from "@/components/Receipt";

export default async function ReceiptPage({
  params,
  searchParams,
}: {
  params: Promise<{ address: string }>;
  searchParams: Promise<{ sig?: string }>;
}) {
  const { address } = await params;
  const { sig } = await searchParams;
  return (
    <>
      <SiteHeader />
      <main id="main" className="container receipt-wrap">
        {sig ? <Receipt address={address} sig={sig} /> : <p>This receipt needs its transaction.</p>}
      </main>
    </>
  );
}
