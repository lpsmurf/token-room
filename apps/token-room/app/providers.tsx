"use client";

import { ConnectionProvider, WalletProvider } from "@solana/wallet-adapter-react";
import { WalletModalProvider } from "@solana/wallet-adapter-react-ui";
import type { ReactNode } from "react";
import { CLUSTER, publicRpc } from "../lib/cluster";
import "@solana/wallet-adapter-react-ui/styles.css";

// The wallet sends through this endpoint, on the same cluster the server prepares and verifies on.
const ENDPOINT = publicRpc(CLUSTER);

export function Providers({ children }: { children: ReactNode }) {
  return (
    <ConnectionProvider endpoint={ENDPOINT}>
      <WalletProvider wallets={[]} autoConnect>
        <WalletModalProvider>{children}</WalletModalProvider>
      </WalletProvider>
    </ConnectionProvider>
  );
}
