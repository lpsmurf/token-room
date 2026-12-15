// One cluster setting for the whole app: preparation, wallet submission, verification, Explorer links.
export type Cluster = "mainnet-beta" | "devnet" | "testnet";

const PUBLIC_RPC: Record<Cluster, string> = {
  "mainnet-beta": "https://api.mainnet-beta.solana.com",
  devnet: "https://api.devnet.solana.com",
  testnet: "https://api.testnet.solana.com",
};

/** Reads NEXT_PUBLIC_SOLANA_CLUSTER (default mainnet-beta); anything unknown is an error, not a silent fallback. */
export function clusterFrom(value: string | undefined): Cluster {
  if (!value) return "mainnet-beta";
  if (value in PUBLIC_RPC) return value as Cluster;
  throw new Error(
    `NEXT_PUBLIC_SOLANA_CLUSTER must be mainnet-beta, devnet or testnet (got "${value}").`,
  );
}

/** Next inlines the literal process.env.NEXT_PUBLIC_* reference into the client bundle. */
export const CLUSTER: Cluster = clusterFrom(process.env.NEXT_PUBLIC_SOLANA_CLUSTER);

export const publicRpc = (c: Cluster = CLUSTER) => PUBLIC_RPC[c];

export function explorerTx(signature: string, c: Cluster = CLUSTER): string {
  const base = `https://explorer.solana.com/tx/${signature}`;
  return c === "mainnet-beta" ? base : `${base}?cluster=${c}`;
}
