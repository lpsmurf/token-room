"use client";

import { useConnection, useWallet } from "@solana/wallet-adapter-react";
import { WalletMultiButton } from "@solana/wallet-adapter-react-ui";
import { VersionedTransaction } from "@solana/web3.js";
import { useRouter } from "next/navigation";
import { useRef, useState } from "react";
import type { Verification } from "../lib/anchor";
import { explorerTx } from "../lib/cluster";
import { type Checked, fetchJson, shownFor } from "../lib/panel";

// Rendered with key={reportHash}, so signature, status and result reset when the report changes.
export function AnchorPanel({
  mint,
  date,
  reportHash,
  storedSignature,
}: {
  mint: string;
  date: string;
  reportHash: string;
  storedSignature?: string;
}) {
  const { publicKey, sendTransaction } = useWallet();
  const { connection } = useConnection();
  const router = useRouter();
  const [signature, setSignature] = useState(storedSignature ?? "");
  const [status, setStatus] = useState("");
  const [checked, setChecked] = useState<Checked<Verification> | null>(null);
  // The signature in the input right now, so a slow response for an older one is dropped.
  const current = useRef(signature.trim());
  current.current = signature.trim();
  const result = shownFor(checked, signature);

  async function anchor() {
    if (!publicKey) return;
    setStatus("Preparing the transaction...");
    const prepared = await fetchJson<{ base64?: string; summary?: string; error?: string }>(
      "/api/anchor-tx",
      {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ mint, date, reportHash, feePayer: publicKey.toBase58() }),
      },
    );
    if (!prepared.ok) return setStatus(prepared.error);
    const body = prepared.body;
    if (!body.base64) return setStatus(body.error ?? "Could not prepare the transaction.");
    setStatus(`${body.summary} Approve it in your wallet.`);
    try {
      const bytes = Uint8Array.from(atob(body.base64), (c) => c.charCodeAt(0));
      const sig = await sendTransaction(VersionedTransaction.deserialize(bytes), connection);
      setSignature(sig);
      setStatus("Sent. Waiting for confirmation...");
      if (!(await confirmed(sig)))
        return setStatus("Sent, but not confirmed yet. Verify again shortly.");
      // Optional extra: the server keeps a copy when its disk is writable. The verify link below is
      // the proof either way, so a failed or skipped save does not matter.
      await fetch("/api/anchor", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ mint, date, reportHash, signature: sig }),
      }).catch(() => undefined);
      setStatus("Anchored. Share the verify link below: it is the proof.");
      router.push(verifyPath(sig));
    } catch (err) {
      setStatus(err instanceof Error ? err.message : "The wallet did not send the transaction.");
    }
  }

  const verifyPath = (sig: string) =>
    `/r/${mint}?${new URLSearchParams({ date, hash: reportHash, sig })}`;

  async function confirmed(sig: string): Promise<boolean> {
    for (let i = 0; i < 30; i++) {
      const { value } = await connection.getSignatureStatuses([sig]);
      const s = value[0];
      if (s?.err) return false;
      if (s?.confirmationStatus === "confirmed" || s?.confirmationStatus === "finalized")
        return true;
      await new Promise((r) => setTimeout(r, 2000));
    }
    return false;
  }

  async function verify() {
    const sig = signature.trim();
    setChecked(null);
    setStatus("");
    const qs = new URLSearchParams({ mint, date, hash: reportHash, signature: sig });
    const res = await fetchJson<Verification | { error: string }>(`/api/verify?${qs}`, undefined);
    if (current.current !== sig) return; // the input changed while this was in flight
    if (!res.ok) return setStatus(res.error);
    if ("error" in res.body) setStatus(res.body.error);
    else setChecked({ signature: sig, value: res.body });
  }

  return (
    <section className="anchor">
      <h2>Proof on Solana</h2>
      <p className="muted">
        The report's SHA-256 hash goes into a Solana memo that your wallet signs. Anyone can re-hash
        this report and check it against the memo.
      </p>
      <div className="row">
        <WalletMultiButton />
        <button type="button" className="primary" disabled={!publicKey} onClick={anchor}>
          Anchor this report
        </button>
      </div>
      {status && <p className="muted">{status}</p>}
      <div className="row">
        <input
          aria-label="Transaction signature"
          placeholder="Transaction signature"
          value={signature}
          onChange={(e) => {
            setSignature(e.target.value);
            setChecked(null);
          }}
        />
        <button type="button" disabled={!signature} onClick={verify}>
          Verify
        </button>
      </div>
      {signature && (
        <p className="muted">
          Verify link (share this as the proof):{" "}
          <a href={verifyPath(signature.trim())}>{verifyPath(signature.trim())}</a>
          <br />
          <a href={explorerTx(signature)} target="_blank" rel="noopener noreferrer">
            View on Solana Explorer
          </a>
        </p>
      )}
      {result &&
        (result.ok ? (
          <p className="ok">
            Verified: this report is unchanged since it was anchored
            {result.blockTime ? ` at ${new Date(result.blockTime).toUTCString()}` : ""}.
          </p>
        ) : (
          <p className="error">
            Not verified: {result.reason}
            <br />
            <code>expected {result.expected}</code>
            {result.found && (
              <>
                <br />
                <code>found {result.found}</code>
              </>
            )}
          </p>
        ))}
    </section>
  );
}
