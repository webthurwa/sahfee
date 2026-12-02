"use client";

import React, { useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  ShieldCheck,
  Copy,
  Check,
  QrCode,
  AlertTriangle,
  Share2,
} from "@/components/icons/Icons";
import { TransferModal } from "@/components/transfer/TransferModal";
import { getOwnerSecret } from "@/lib/session/sellerSecrets";
import type { ProofStatus } from "@/lib/proof/types";

interface ProofActionsProps {
  proofId: string;
  itemTitle: string;
  status: ProofStatus;
}

export function ProofActions({ proofId, itemTitle, status }: ProofActionsProps) {
  const router = useRouter();
  const [hasOwnerKey] = useState<boolean>(() => Boolean(getOwnerSecret(proofId)));
  const [copied, setCopied] = useState<boolean>(false);
  const [isTransferOpen, setIsTransferOpen] = useState<boolean>(false);
  const [confirmStolen, setConfirmStolen] = useState<boolean>(false);
  const [isReporting, setIsReporting] = useState<boolean>(false);
  const [reportError, setReportError] = useState<string>("");

  const handleCopyOrShare = async () => {
    const url = `${window.location.origin}/p/${proofId}`;
    if (typeof navigator !== "undefined" && navigator.share) {
      try {
        await navigator.share({
          title: `Sahfee Verified: ${itemTitle}`,
          text: `Verify live photo authenticity for ${itemTitle}:`,
          url,
        });
        return;
      } catch {
        // user cancelled share sheet, fall through to copy
      }
    }
    await navigator.clipboard.writeText(url).catch(() => {});
    setCopied(true);
    setTimeout(() => setCopied(false), 2200);
  };

  const handleReportStolen = async () => {
    const secret = getOwnerSecret(proofId);
    if (!secret) return;

    setIsReporting(true);
    setReportError("");
    try {
      const res = await fetch(`/api/v1/proofs/${encodeURIComponent(proofId)}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "report_stolen", ownerSecret: secret }),
      });
      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.error || "Could not flag item as stolen.");
      }
      setConfirmStolen(false);
      router.refresh();
    } catch (err: unknown) {
      setReportError(err instanceof Error ? err.message : "Failed to report stolen");
    } finally {
      setIsReporting(false);
    }
  };

  return (
    <div className="flex flex-col gap-3">
      {/* Primary Buyer / Universal Actions */}
      <div className="flex flex-col sm:flex-row gap-2.5">
        <Link
          href={`/verify?compare=${encodeURIComponent(proofId)}`}
          className="flex-1 min-h-[44px] flex items-center justify-center gap-2 rounded-xl bg-emerald-500 hover:bg-emerald-400 px-4 py-2.5 text-xs font-bold text-zinc-950 transition"
        >
          <ShieldCheck className="w-4 h-4" />
          <span>Compare Listing Screenshot</span>
        </Link>

        <button
          type="button"
          onClick={handleCopyOrShare}
          className="min-h-[44px] inline-flex items-center justify-center gap-1.5 rounded-xl bg-white/5 hover:bg-white/10 border border-white/10 px-4 py-2.5 text-xs font-semibold text-zinc-200 transition cursor-pointer"
        >
          {copied ? (
            <>
              <Check className="w-4 h-4 text-emerald-400" />
              <span>Link Copied</span>
            </>
          ) : (
            <>
              <Share2 className="w-4 h-4 text-zinc-400" />
              <span>Share Proof</span>
            </>
          )}
        </button>

        <button
          type="button"
          onClick={() => {
            navigator.clipboard.writeText(`${window.location.origin}/p/${proofId}`);
            setCopied(true);
            setTimeout(() => setCopied(false), 2000);
          }}
          aria-label="Copy proof URL"
          title="Copy link"
          className="hidden sm:inline-flex min-h-[44px] min-w-[44px] items-center justify-center rounded-xl bg-white/5 hover:bg-white/10 border border-white/10 text-zinc-300 transition cursor-pointer"
        >
          {copied ? <Check className="w-4 h-4 text-emerald-400" /> : <Copy className="w-4 h-4" />}
        </button>
      </div>

      {/* Contextual Owner Controls (Only shown on the device holding this proof's ownerSecret) */}
      {hasOwnerKey && status !== "reported_stolen" && (
        <div className="rounded-2xl bg-white/[0.03] border border-white/10 p-3.5 flex flex-col gap-2.5">
          <span className="text-[11px] font-semibold text-zinc-400 uppercase tracking-wider">
            Owner Controls (This Device)
          </span>

          {reportError && (
            <p className="text-xs text-red-300">{reportError}</p>
          )}

          {confirmStolen ? (
            <div className="rounded-xl bg-red-500/10 border border-red-500/30 p-3 flex flex-col gap-2">
              <p className="text-xs text-red-200">
                Flagging <strong>{itemTitle}</strong> as stolen immediately warns all buyers checking this photo or link.
              </p>
              <div className="flex gap-2">
                <button
                  type="button"
                  disabled={isReporting}
                  onClick={handleReportStolen}
                  className="flex-1 min-h-[44px] rounded-xl bg-red-500 hover:bg-red-400 text-xs font-bold text-white transition cursor-pointer disabled:opacity-50"
                >
                  {isReporting ? "Flagging..." : "Confirm Stolen Alert"}
                </button>
                <button
                  type="button"
                  onClick={() => setConfirmStolen(false)}
                  className="min-h-[44px] px-4 rounded-xl bg-white/10 text-xs font-semibold text-zinc-200 hover:bg-white/15 transition cursor-pointer"
                >
                  Cancel
                </button>
              </div>
            </div>
          ) : (
            <div className="grid grid-cols-2 gap-2">
              <button
                type="button"
                onClick={() => setIsTransferOpen(true)}
                className="min-h-[44px] flex items-center justify-center gap-1.5 rounded-xl bg-emerald-500/10 hover:bg-emerald-500/20 border border-emerald-500/30 text-xs font-bold text-emerald-300 transition cursor-pointer"
              >
                <QrCode className="w-4 h-4" />
                <span>Transfer to Buyer</span>
              </button>
              <button
                type="button"
                onClick={() => setConfirmStolen(true)}
                className="min-h-[44px] flex items-center justify-center gap-1.5 rounded-xl bg-red-500/10 hover:bg-red-500/20 border border-red-500/30 text-xs font-semibold text-red-300 transition cursor-pointer"
              >
                <AlertTriangle className="w-4 h-4" />
                <span>Report Stolen</span>
              </button>
            </div>
          )}
        </div>
      )}

      <TransferModal
        isOpen={isTransferOpen}
        onClose={() => setIsTransferOpen(false)}
        passportId={proofId}
        itemTitle={itemTitle}
      />
    </div>
  );
}
