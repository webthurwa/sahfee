"use client";

import React, { useState } from "react";
import { AlertTriangle, Check, Copy, ShieldCheck, X } from "@/components/icons/Icons";

interface LiveChallengeModalProps {
  isOpen: boolean;
  onClose: () => void;
  proofId: string;
  itemTitle: string;
  mode: "dispute" | "counter_dispute";
  onCompleted?: () => void;
}

export function LiveChallengeModal({
  isOpen,
  onClose,
  proofId,
  itemTitle,
  mode,
}: LiveChallengeModalProps) {
  const [copiedId, setCopiedId] = useState(false);
  const [copiedLink, setCopiedLink] = useState(false);

  if (!isOpen) return null;

  const handleCopyProofId = async () => {
    await navigator.clipboard.writeText(proofId).catch(() => {});
    setCopiedId(true);
    setTimeout(() => setCopiedId(false), 2000);
  };

  const handleCopyProofLink = async () => {
    const url =
      typeof window !== "undefined"
        ? `${window.location.origin}/p/${proofId}`
        : `https://sahfee.tech/p/${proofId}`;
    await navigator.clipboard.writeText(url).catch(() => {});
    setCopiedLink(true);
    setTimeout(() => setCopiedLink(false), 2000);
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="challenge-modal-title"
      className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/85 backdrop-blur-md"
    >
      <div className="w-full max-w-md rounded-[2rem] bg-zinc-950 border border-white/10 p-6 shadow-2xl flex flex-col gap-4 text-zinc-100 max-h-[90vh] overflow-y-auto">
        <div className="flex items-center justify-between border-b border-white/10 pb-3">
          <div className="flex items-center gap-2">
            <AlertTriangle className="w-5 h-5 text-amber-400" />
            <h3 id="challenge-modal-title" className="text-sm font-bold text-white">
              {mode === "counter_dispute"
                ? "Prove Live Custody in the Android App"
                : "Challenge Ownership in the Android App"}
            </h3>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close live challenge"
            className="min-h-[44px] min-w-[44px] flex items-center justify-center rounded-full hover:bg-white/10 text-zinc-400 hover:text-white cursor-pointer"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="flex flex-col gap-3">
          <p className="text-xs text-zinc-300 leading-relaxed">
            {mode === "counter_dispute" ? (
              <>
                Someone challenged your proof for <strong>{itemTitle}</strong>. To protect against
                browser spoofing, live counter-challenges are completed exclusively in the{" "}
                <strong className="text-white">Sahfee Android app</strong> within 24 hours.
              </>
            ) : (
              <>
                Physically holding <strong>{itemTitle}</strong>? Live ownership challenges require
                native camera capture in the{" "}
                <strong className="text-white">Sahfee Android app</strong> so Sahfee can immediately
                flag this proof as <strong className="text-amber-300">Ownership Disputed</strong>.
              </>
            )}
          </p>

          <div className="rounded-2xl bg-white/[0.03] border border-white/10 p-4 space-y-2.5">
            <div className="flex items-center justify-between text-xs">
              <span className="text-zinc-400">Proof ID</span>
              <span className="font-mono font-bold text-emerald-400">{proofId}</span>
            </div>
            <ol className="list-decimal list-inside space-y-1.5 text-[11px] text-zinc-300 leading-relaxed">
              <li>Copy the Proof ID or verification link below.</li>
              <li>
                Open the <strong className="text-white">Sahfee Android app</strong> and look up this
                proof.
              </li>
              <li>
                Complete the 3-minute live camera{" "}
                {mode === "counter_dispute" ? "counter-challenge" : "ownership challenge"} on your
                phone.
              </li>
            </ol>
          </div>

          <div className="grid grid-cols-2 gap-2">
            <button
              type="button"
              onClick={handleCopyProofId}
              className="min-h-[44px] inline-flex items-center justify-center gap-1.5 rounded-xl bg-amber-400 hover:bg-amber-300 text-xs font-bold text-zinc-950 transition cursor-pointer"
            >
              {copiedId ? <Check className="w-4 h-4" /> : <Copy className="w-4 h-4" />}
              <span>{copiedId ? "Copied ID" : "Copy Proof ID"}</span>
            </button>

            <button
              type="button"
              onClick={handleCopyProofLink}
              className="min-h-[44px] inline-flex items-center justify-center gap-1.5 rounded-xl bg-white/10 hover:bg-white/15 border border-white/10 text-xs font-semibold text-white transition cursor-pointer"
            >
              {copiedLink ? (
                <Check className="w-4 h-4 text-emerald-400" />
              ) : (
                <ShieldCheck className="w-4 h-4 text-emerald-400" />
              )}
              <span>{copiedLink ? "Copied Link" : "Copy Proof Link"}</span>
            </button>
          </div>

          <button
            type="button"
            onClick={onClose}
            className="w-full min-h-[44px] rounded-xl bg-white/5 hover:bg-white/10 text-xs font-semibold text-zinc-300 cursor-pointer"
          >
            Close
          </button>
        </div>
      </div>
    </div>
  );
}
