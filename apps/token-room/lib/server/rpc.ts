import { clusterFrom, publicRpc } from "../cluster";

/** Server RPC: SOLANA_RPC_URL, else the public endpoint of SOLANA_CLUSTER / NEXT_PUBLIC_SOLANA_CLUSTER (default mainnet-beta). Keep both on one cluster. */
export function rpcUrl(env: Record<string, string | undefined> = process.env): string {
  return (
    env.SOLANA_RPC_URL ||
    publicRpc(clusterFrom(env.SOLANA_CLUSTER || env.NEXT_PUBLIC_SOLANA_CLUSTER))
  );
}
