"use client";

import React, { useEffect, useState } from "react";
import Link from "next/link";
import { getCachedPassportLocally, CachedPassportRecord } from "@/lib/cache/offlineStore";
import { ShieldCheck, Check, ArrowLeft, WifiOff, SahfeeIcon } from "@/components/icons/Icons";

interface Props {
  id: string;
}

export function OfflinePassportFallback({ id }: Props) {
  const [cachedProof, setCachedProof] = useState<CachedPassportRecord | null>(null);
  const [isLoading, setIsLoading] = useState(true);

  useEffect(() => {
    let mounted = true;
    getCachedPassportLocally(id)
      .then((res) => {
        if (mounted) {
          setCachedProof(res);
          setIsLoading(false);
        }
      })
      .catch(() => {
        if (mounted) setIsLoading(false);
      });

    return () => {
      mounted = false;
    };
  }, [id]);

  if (isLoading) {
    return (
      <div className="min-h-screen bg-[#050508] text-zinc-100 flex flex-col items-center justify-center p-6 text-center">
        <div className="h-9 w-9 animate-spin rounded-full border-2 border-emerald-500 border-t-transparent mb-3" />
        <p className="text-xs text-zinc-400">Checking offline cache...</p>
      </div>
    );
  }

  if (cachedProof) {
    return (
      <div className="min-h-screen bg-[#050508] text-zinc-100 flex flex-col">
        <div className="bg-amber-500/10 border-b border-amber-500/20 px-4 py-2.5 text-center text-xs text-amber-300 font-medium flex items-center justify-center gap-2">
          <WifiOff className="w-4 h-4 text-amber-400 shrink-0" />
          <span>Offline: Showing cached proof</span>
        </div>

        <header className="sticky top-0 z-40 w-full bg-black/70 backdrop-blur-xl border-b border-white/5">
          <div className="mx-auto flex max-w-2xl items-center justify-between px-4 py-3">
            <Link href="/" className="flex items-center gap-2">
              <SahfeeIcon className="w-8 h-8" />
              <span className="text-lg font-black tracking-tight text-white">Sahfee</span>
            </Link>
          </div>
        </header>

        <main className="flex-1 max-w-2xl w-full mx-auto px-4 py-6 flex flex-col gap-4">
          <div className="rounded-[2rem] bg-zinc-950 border border-white/10 overflow-hidden shadow-2xl">
            {cachedProof.imageDataUrl && (
              <div className="relative aspect-[4/3] w-full bg-black">
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img
                  src={cachedProof.imageDataUrl}
                  alt={cachedProof.itemTitle || "Cached proof"}
                  className="h-full w-full object-cover"
                />
                <div className="absolute top-3 left-3 inline-flex items-center gap-1.5 rounded-full bg-black/80 px-3 py-1 text-xs font-semibold text-emerald-400 border border-emerald-500/30">
                  <Check className="w-3.5 h-3.5" />
                  <span>Cached Proof</span>
                </div>
              </div>
            )}

            <div className="p-5 flex flex-col gap-3">
              <h1 className="text-xl font-black text-white">
                {cachedProof.itemTitle || "Verified Item"}
              </h1>
              {cachedProof.pHashFingerprint && (
                <p className="font-mono text-xs text-zinc-400">
                  pHash: {cachedProof.pHashFingerprint}
                </p>
              )}
              <Link
                href="/"
                className="min-h-[44px] w-full flex items-center justify-center gap-2 rounded-xl bg-emerald-500 px-5 py-2.5 text-xs font-bold text-zinc-950 hover:bg-emerald-400 transition"
              >
                <ArrowLeft className="w-4 h-4" />
                <span>Back to Sahfee</span>
              </Link>
            </div>
          </div>
        </main>
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-[#050508] text-zinc-100 flex flex-col items-center justify-center p-6 text-center">
      <div className="flex h-16 w-16 items-center justify-center rounded-2xl bg-red-500/10 text-red-400 border border-red-500/20 mb-4">
        <ShieldCheck className="w-8 h-8" />
      </div>
      <h1 className="text-xl font-bold text-white mb-2">Proof Not Found</h1>
      <p className="text-sm text-zinc-400 max-w-sm mb-6 leading-relaxed">
        No verified record matches <span className="font-mono text-zinc-200">{id}</span>. Ask the seller to send a valid Sahfee verification link.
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
