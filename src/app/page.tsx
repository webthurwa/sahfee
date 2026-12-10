"use client";

import React, { useState, useEffect, Suspense } from "react";
import { ShieldCheck, Sliders, SahfeeIcon } from "@/components/icons/Icons";
import { PhotoVerifier } from "@/components/verify/PhotoVerifier";
import { HowItWorks } from "@/components/home/HowItWorks";
import { OfflineNotice } from "@/components/ui/UIStates";
import { SettingsModal } from "@/components/settings/SettingsModal";

export default function Home() {
  const [isSettingsOpen, setIsSettingsOpen] = useState<boolean>(false);
  const [isOnline, setIsOnline] = useState<boolean>(() => {
    if (typeof navigator !== "undefined") return navigator.onLine;
    return true;
  });

  useEffect(() => {
    const handleOnline = () => setIsOnline(true);
    const handleOffline = () => setIsOnline(false);
    window.addEventListener("online", handleOnline);
    window.addEventListener("offline", handleOffline);
    return () => {
      window.removeEventListener("online", handleOnline);
      window.removeEventListener("offline", handleOffline);
    };
  }, []);

  return (
    <div className="min-h-screen bg-[#050508] text-zinc-100 flex flex-col selection:bg-emerald-500 selection:text-black">
      <header className="sticky top-0 z-40 w-full bg-black/70 backdrop-blur-xl border-b border-white/5">
        <div className="mx-auto flex max-w-4xl items-center justify-between px-4 py-3">
          <div className="flex items-center gap-2.5">
            <SahfeeIcon className="w-8 h-8" />
            <span className="text-lg font-black tracking-tight text-white">Sahfee</span>
          </div>

          <div className="flex items-center gap-2">
            <span className="min-h-[36px] inline-flex items-center gap-1.5 rounded-full bg-emerald-500/10 px-3 text-xs font-semibold text-emerald-400 border border-emerald-500/20">
              <ShieldCheck className="w-3.5 h-3.5" />
              <span>Photo Verification</span>
            </span>

            <button
              type="button"
              onClick={() => setIsSettingsOpen(true)}
              aria-label="Backup, recovery and privacy settings"
              className="min-h-[44px] min-w-[44px] flex items-center justify-center rounded-2xl bg-zinc-900 hover:bg-zinc-800 text-zinc-400 hover:text-white border border-white/10 transition cursor-pointer focus-visible:ring-2 focus-visible:ring-emerald-400"
              title="Settings"
            >
              <Sliders className="w-5 h-5" />
            </button>
          </div>
        </div>
      </header>

      <SettingsModal isOpen={isSettingsOpen} onClose={() => setIsSettingsOpen(false)} />

      {!isOnline && (
        <div className="max-w-2xl mx-auto px-4 pt-3 w-full">
          <OfflineNotice />
        </div>
      )}

      <main className="flex-1 w-full flex flex-col">
        <section className="w-full pt-2 pb-6">
          <Suspense
            fallback={
              <div className="max-w-2xl mx-auto px-4 py-12 flex justify-center">
                <div className="h-8 w-8 animate-spin rounded-full border-2 border-emerald-500 border-t-transparent" />
              </div>
            }
          >
            <PhotoVerifier />
          </Suspense>
        </section>

        <HowItWorks />
      </main>

      <footer className="w-full border-t border-white/5 bg-black py-6 text-xs text-zinc-500">
        <div className="max-w-4xl mx-auto px-4 flex flex-col sm:flex-row items-center justify-between gap-3">
          <div className="flex items-center gap-2">
            <SahfeeIcon className="w-5 h-5" />
            <span className="font-bold text-white">Sahfee</span>
          </div>
          <p className="text-center">
            Instant photo authenticity &amp; anti-scam verification for marketplaces.
          </p>
          <a
            href="/.well-known/sahfee-keys.json"
            target="_blank"
            rel="noopener noreferrer"
            className="font-mono text-zinc-400 hover:text-emerald-400 transition"
          >
            Public Keys
          </a>
        </div>
      </footer>
    </div>
  );
}
