"use client";

import React, { useState, useEffect } from "react";
import { useParams, useRouter } from "next/navigation";
import Link from "next/link";
import { ShieldCheck, Check, ArrowLeft, RefreshCw, SahfeeIcon } from "@/components/icons/Icons";
import type { TransferClaim } from "@/lib/proof/types";
import { getSellerLabel, saveOwnerSecret, setSellerLabel } from "@/lib/session/sellerSecrets";

export default function ClaimProofPage() {
  const params = useParams();
  const token = params?.token as string;
  const router = useRouter();

  const [claimData, setClaimData] = useState<TransferClaim | null>(null);
  const [buyerName, setBuyerName] = useState<string>(() => {
    const label = getSellerLabel();
    return label === "Verified Seller" ? "" : label;
  });
  const [loading, setLoading] = useState<boolean>(true);
  const [error, setError] = useState<string>("");
  const [claiming, setClaiming] = useState<boolean>(false);
  const [success, setSuccess] = useState<boolean>(false);

  useEffect(() => {
    if (!token) return;

    fetch(`/api/v1/claims/${encodeURIComponent(token)}`)
      .then((res) => res.json())
      .then((data) => {
        if (data.error) {
          setError(data.error);
        } else {
          setClaimData(data.claim);
        }
      })
      .catch((err) => {
        setError(err.message || "Failed to load transfer details");
      })
      .finally(() => {
        setLoading(false);
      });
  }, [token]);

  const handleClaim = async () => {
    setClaiming(true);
    setError("");

    try {
      const cleanName = buyerName.trim() || "Verified Buyer";
      if (buyerName.trim()) {
        setSellerLabel(cleanName);
      }

      const res = await fetch(`/api/v1/claims/${encodeURIComponent(token)}`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ buyerLabel: cleanName }),
      });

      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.error || "Failed to accept ownership transfer");
      }

      if (data.proof?.proofId && data.newOwnerSecret) {
        saveOwnerSecret(data.proof.proofId, data.newOwnerSecret);
      }

      setSuccess(true);
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : "Error claiming ownership";
      setError(msg);
    } finally {
      setClaiming(false);
    }
  };

  if (loading) {
    return (
      <div className="min-h-screen bg-[#050508] text-zinc-100 flex flex-col items-center justify-center p-6 text-center">
        <div className="h-10 w-10 animate-spin rounded-full border-2 border-emerald-500 border-t-transparent mb-4" />
        <p className="text-xs text-zinc-400">Checking transfer link...</p>
      </div>
    );
  }

  if (error || !claimData) {
    return (
      <div className="min-h-screen bg-[#050508] text-zinc-100 flex flex-col items-center justify-center p-6 text-center">
        <div className="h-16 w-16 rounded-2xl bg-red-500/10 text-red-400 border border-red-500/20 flex items-center justify-center mb-4">
          <ShieldCheck className="w-8 h-8" />
        </div>
        <h1 className="text-xl font-bold text-white mb-2">Transfer Link Expired or Invalid</h1>
        <p className="text-sm text-zinc-400 max-w-sm mb-6 leading-relaxed">
          {error || "This single-use transfer link has already been claimed or expired."}
        </p>
        <Link
          href="/"
          className="min-h-[44px] inline-flex items-center gap-2 rounded-2xl bg-emerald-500 px-6 py-2.5 text-xs font-bold text-zinc-950 hover:bg-emerald-400 transition"
        >
          <ArrowLeft className="w-4 h-4" />
          <span>Return to Sahfee</span>
        </Link>
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-[#050508] text-zinc-100 flex flex-col selection:bg-emerald-500 selection:text-black">
      <header className="sticky top-0 z-40 w-full bg-black/60 backdrop-blur-xl border-b border-white/5">
        <div className="mx-auto flex max-w-2xl items-center justify-between px-4 sm:px-6 py-3.5">
          <Link href="/" className="flex items-center gap-2.5 group">
            <SahfeeIcon className="w-8 h-8 drop-shadow-[0_4px_12px_rgba(16,185,129,0.3)] group-hover:scale-105 transition" />
            <span className="text-lg font-black tracking-tight text-white">Sahfee</span>
          </Link>
          <div className="flex items-center gap-1.5 rounded-full bg-emerald-500/10 px-3 py-1 text-xs font-semibold text-emerald-400 border border-emerald-500/20">
            <span>Ownership Transfer</span>
          </div>
        </div>
      </header>

      <main className="flex-1 max-w-md w-full mx-auto px-4 py-8 flex flex-col justify-center">
        {success ? (
          <div className="rounded-[2.2rem] bg-gradient-to-b from-zinc-900 to-zinc-950 border border-white/10 p-7 shadow-2xl flex flex-col items-center text-center gap-5 animate-in zoom-in-95">
            <div className="h-20 w-20 rounded-full bg-emerald-500/20 text-emerald-400 border border-emerald-500/30 flex items-center justify-center">
              <Check className="w-10 h-10" />
            </div>
            <div>
              <h2 className="text-xl font-black text-white">Ownership Accepted!</h2>
              <p className="text-xs text-zinc-400 mt-2 leading-relaxed">
                You are now the verified owner of <strong className="text-white">{claimData.itemTitle}</strong>. Your ownership key is saved safely on this device.
              </p>
            </div>
            <button
              type="button"
              onClick={() => router.push(`/p/${claimData.proofId}`)}
              className="w-full min-h-[48px] rounded-2xl bg-emerald-500 font-bold text-zinc-950 hover:bg-emerald-400 transition cursor-pointer"
            >
              View Verified Proof
            </button>
          </div>
        ) : (
          <div className="rounded-[2.2rem] bg-gradient-to-b from-zinc-900 to-zinc-950 border border-white/10 p-6 sm:p-7 shadow-2xl flex flex-col gap-5">
            <div className="text-center space-y-1">
              <span className="text-[10px] font-mono uppercase tracking-wider text-emerald-400 font-bold">
                Single-Use Transfer Offer
              </span>
              <h1 className="text-xl font-black text-white">Claim {claimData.itemTitle}</h1>
              <p className="text-xs text-zinc-400">
                From <strong className="text-zinc-200">{claimData.sellerLabel}</strong>
              </p>
            </div>

            {claimData.imageUrl && (
              <div className="relative aspect-[4/3] w-full overflow-hidden rounded-2xl border border-white/10 bg-black">
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img
                  src={claimData.imageUrl}
                  alt={claimData.itemTitle}
                  className="h-full w-full object-cover"
                />
              </div>
            )}

            <div className="space-y-2">
              <label htmlFor="buyer-name" className="text-xs font-semibold text-zinc-300 block">
                Your Name / Handle <span className="text-zinc-500 font-normal">(optional)</span>
              </label>
              <input
                id="buyer-name"
                type="text"
                value={buyerName}
                onChange={(e) => setBuyerName(e.target.value)}
                placeholder="e.g. Jordan K."
                className="w-full rounded-xl bg-black/60 px-3.5 py-2.5 text-xs text-white placeholder-zinc-500 border border-white/10 focus:border-emerald-500 focus:outline-none min-h-[44px]"
              />
            </div>

            <button
              type="button"
              disabled={claiming}
              onClick={handleClaim}
              className="w-full min-h-[50px] flex items-center justify-center gap-2 rounded-2xl bg-emerald-500 font-black text-sm text-zinc-950 hover:bg-emerald-400 active:scale-98 transition shadow-lg shadow-emerald-500/20 cursor-pointer disabled:opacity-50"
            >
              {claiming ? (
                <>
                  <RefreshCw className="w-4 h-4 animate-spin text-zinc-950" />
                  <span>Completing Transfer...</span>
                </>
              ) : (
                <span>Accept &amp; Claim Ownership</span>
              )}
            </button>
          </div>
        )}
      </main>
    </div>
  );
}
