/** Browser-safe configuration. Program addresses live in lib/pinned.ts. */
export const PUBLIC_RPC_URL = process.env.NEXT_PUBLIC_RPC_URL || "https://api.devnet.solana.com";
export const EXPLORER_BASE = process.env.NEXT_PUBLIC_EXPLORER_BASE || "https://explorer.solana.com";

export function explorerTx(signature: string): string {
  return `${EXPLORER_BASE}/tx/${signature}?cluster=devnet`;
}

export function explorerAddress(address: string): string {
  return `${EXPLORER_BASE}/address/${address}?cluster=devnet`;
}
