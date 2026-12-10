"use client";

import React, { Suspense } from "react";
import Link from "next/link";
import { SahfeeIcon, ShieldCheck } from "@/components/icons/Icons";
import { PhotoVerifier } from "@/components/verify/PhotoVerifier";

export default function VerifyPage() {
  return (
    <div className="min-h-screen bg-[#050508] text-zinc-100 flex flex-col selection:bg-emerald-500 selection:text-black">
      <header className="sticky top-0 z-40 w-full bg-black/70 backdrop-blur-xl border-b border-white/5">
        <div className="mx-auto flex max-w-2xl items-center justify-between px-4 py-3">
          <Link href="/" className="flex items-center gap-2 group min-h-[44px]">
            <SahfeeIcon className="w-8 h-8 group-hover:scale-105 transition" />
            <span className="text-lg font-black tracking-tight text-white">Sahfee</span>
          </Link>
          <span className="min-h-[36px] inline-flex items-center gap-1.5 px-3 rounded-full text-xs font-semibold text-emerald-400 bg-emerald-500/10 border border-emerald-500/20">
            <ShieldCheck className="w-3.5 h-3.5" />
            <span>Photo Verification</span>
          </span>
        </div>
      </header>

      <main className="flex-1 w-full">
        <Suspense
          fallback={
            <div className="min-h-[60vh] text-zinc-100 flex items-center justify-center">
              <div className="h-8 w-8 animate-spin rounded-full border-2 border-emerald-500 border-t-transparent" />
            </div>
          }
        >
          <PhotoVerifier />
        </Suspense>
      </main>
    </div>
  );
}
