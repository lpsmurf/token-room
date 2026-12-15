import type { ReactNode } from "react";
import "./globals.css";

export const metadata = {
  title: "Token Room",
  description:
    "A reporting agent for token founders: a daily brief and an investor update with every number traced to CoinGecko and the report hash on Solana.",
};

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="en">
      <body>{children}</body>
    </html>
  );
}
