import type { Metadata, Viewport } from "next";
import { IconSprite } from "@/components/IconSprite";
import { WalletProvider } from "@/components/WalletProvider";
import "./globals.css";

export const metadata: Metadata = {
  title: "Pinned Terms: change the rules, pay the exit",
  description:
    "A Solana prediction-market venue where, if the creator changes a market's rules after you buy, you can exit at the pre-change price, paid from the creator's bond.",
};

export const viewport: Viewport = { width: "device-width", initialScale: 1 };

const FONTS =
  "https://fonts.googleapis.com/css2?family=Archivo:wdth,wght@62..125,400..800&family=Source+Serif+4:ital,opsz,wght@0,8..60,400;0,8..60,600;1,8..60,400&family=IBM+Plex+Mono:wght@400;500&display=swap";

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en" data-palette="bond" data-type="notice" data-density="comfortable" data-motion="full" data-hatch="hatched">
      <head>
        <link rel="preconnect" href="https://fonts.googleapis.com" />
        <link rel="preconnect" href="https://fonts.gstatic.com" crossOrigin="" />
        {/* eslint-disable-next-line @next/next/no-page-custom-font */}
        <link rel="stylesheet" href={FONTS} />
      </head>
      <body>
        <a className="skip" href="#main">
          Skip to content
        </a>
        <IconSprite />
        <WalletProvider>{children}</WalletProvider>
      </body>
    </html>
  );
}
