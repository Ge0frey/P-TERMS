// Sending transactions signed by local keypairs: the burner in the browser,
// the team wallets in route handlers and scripts.
import {
  type Connection,
  type Keypair,
  type TransactionInstruction,
  TransactionMessage,
  VersionedTransaction,
  SendTransactionError,
} from "@solana/web3.js";

export class TxError extends Error {
  logs: string[];
  signature: string | null;
  code: number | null;
  constructor(message: string, logs: string[], signature: string | null, code: number | null) {
    super(message);
    this.logs = logs;
    this.signature = signature;
    this.code = code;
  }
}

/** The custom program error code in a failed transaction's error, if any. */
export function customCode(err: unknown): number | null {
  const s = JSON.stringify(err ?? null);
  const m = /"Custom":(\d+)/.exec(s);
  return m ? Number(m[1]) : null;
}

/**
 * Signs with `signers` (the first pays), sends, and waits for confirmation.
 * Resends once if the blockhash expires before the transaction lands.
 */
export async function sendIxs(
  connection: Connection,
  ixs: TransactionInstruction[],
  signers: Keypair[],
): Promise<string> {
  for (let attempt = 0; ; attempt++) {
    const { blockhash, lastValidBlockHeight } = await connection.getLatestBlockhash("confirmed");
    const msg = new TransactionMessage({
      payerKey: signers[0].publicKey,
      recentBlockhash: blockhash,
      instructions: ixs,
    }).compileToV0Message();
    const tx = new VersionedTransaction(msg);
    tx.sign(signers);
    let signature: string;
    try {
      signature = await connection.sendTransaction(tx, { maxRetries: 5 });
    } catch (e) {
      const logs = e instanceof SendTransactionError ? (e.logs ?? []) : [];
      const code = customCode(e instanceof SendTransactionError ? e.transactionError : e) ?? codeFromLogs(logs);
      throw new TxError(e instanceof Error ? e.message : String(e), logs, null, code);
    }
    try {
      const res = await connection.confirmTransaction({ signature, blockhash, lastValidBlockHeight }, "confirmed");
      if (res.value.err) {
        const t = await connection
          .getTransaction(signature, { commitment: "confirmed", maxSupportedTransactionVersion: 0 })
          .catch(() => null);
        const logs = t?.meta?.logMessages ?? [];
        throw new TxError(`Transaction failed: ${JSON.stringify(res.value.err)}`, logs, signature, customCode(res.value.err));
      }
      return signature;
    } catch (e) {
      if (e instanceof TxError) throw e;
      const expired = e instanceof Error && /block height exceeded|expired/i.test(e.message);
      if (!expired || attempt >= 1) throw new TxError(e instanceof Error ? e.message : String(e), [], signature, null);
    }
  }
}

function codeFromLogs(logs: string[]): number | null {
  for (const l of logs) {
    const m = /Error Number: (\d+)/.exec(l) ?? /custom program error: 0x([0-9a-f]+)/i.exec(l);
    if (m) return l.includes("0x") ? parseInt(m[1], 16) : Number(m[1]);
  }
  return null;
}
