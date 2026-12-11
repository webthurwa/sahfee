"use client";

import React, { useState, useEffect } from "react";
import Link from "next/link";
import { ShieldCheck, Sliders, SahfeeIcon } from "@/components/icons/Icons";
import { CameraStudio, CapturedItem } from "@/components/camera/CameraStudio";
import { HowItWorks } from "@/components/home/HowItWorks";
import { OfflineNotice } from "@/components/ui/UIStates";
import { ItemPassport } from "@/components/passports/PassportList";
import { SettingsModal } from "@/components/settings/SettingsModal";
import {
  getAllCachedPassportsLocally,
  deleteCachedPassportLocally,
  cachePassportLocally,
} from "@/lib/cache/offlineStore";
import { getOwnerSecret, removeOwnerSecret } from "@/lib/session/sellerSecrets";

export default function Home() {
  const [isSettingsOpen, setIsSettingsOpen] = useState<boolean>(false);
  const [isOnline, setIsOnline] = useState<boolean>(() => {
    if (typeof navigator !== "undefined") return navigator.onLine;
    return true;
  });
  const [passports, setPassports] = useState<ItemPassport[]>([]);

  useEffect(() => {
    getAllCachedPassportsLocally()
      .then((cached) => {
        if (cached && cached.length > 0) {
          const mapped: ItemPassport[] = cached.map((c) => ({
            id: (c.passportId || c.id || "") as string,
            itemTitle: (c.itemTitle || "Verified Item") as string,
            timestamp: (c.timestamp || c.cachedAt || "Verified") as string,
            imageDataUrl: (c.imageDataUrl || "") as string,
            pHashFingerprint: (c.pHashFingerprint || "") as string,
            status: (c.status || "verified") as ItemPassport["status"],
            livenessAttestation: c.livenessAttestation as ItemPassport["livenessAttestation"],
          }));
          setPassports(mapped);
        }
      })
      .catch(() => {});
  }, []);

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

  const handleSavedPassport = (newPassport: CapturedItem) => {
    setPassports((prev) => [newPassport, ...prev]);
  };

  const handleDeletePassport = async (proofId: string) => {
    const secret = getOwnerSecret(proofId);
    if (secret) {
      await fetch(`/api/v1/proofs/${encodeURIComponent(proofId)}`, {
        method: "DELETE",
        headers: { "x-sahfee-owner-secret": secret },
      }).catch(() => {});
      removeOwnerSecret(proofId);
    }
    await deleteCachedPassportLocally(proofId);
    setPassports((prev) => prev.filter((p) => p.id !== proofId));
  };

  const handleStatusChange = (proofId: string, status: ItemPassport["status"]) => {
    setPassports((prev) =>
      prev.map((p) => {
        if (p.id !== proofId) return p;
        const updated = { ...p, status };
        cachePassportLocally(updated).catch(() => {});
        return updated;
      })
    );
  };

  return (
    <div className="min-h-screen bg-[#050508] text-zinc-100 flex flex-col selection:bg-emerald-500 selection:text-black">
      <header className="sticky top-0 z-40 w-full bg-black/70 backdrop-blur-xl border-b border-white/5">
        <div className="mx-auto flex max-w-4xl items-center justify-between px-4 py-3">
          <Link href="/" className="flex items-center gap-2.5 min-h-[44px]">
            <SahfeeIcon className="w-8 h-8" />
            <span className="text-lg font-black tracking-tight text-white">Sahfee</span>
          </Link>

          <div className="flex items-center gap-2">
            <Link
              href="/verify"
              className="min-h-[44px] inline-flex items-center gap-1.5 rounded-2xl bg-zinc-900 hover:bg-zinc-800 px-3.5 text-xs font-semibold text-emerald-400 border border-white/10 transition"
            >
              <ShieldCheck className="w-4 h-4" />
              <span>Verify Photo</span>
            </Link>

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

      <SettingsModal
        isOpen={isSettingsOpen}
        onClose={() => setIsSettingsOpen(false)}
        onDataErased={() => setPassports([])}
      />

      {!isOnline && (
        <div className="max-w-2xl mx-auto px-4 pt-3 w-full">
          <OfflineNotice />
        </div>
      )}

      <main className="flex-1 w-full flex flex-col">
        <section className="w-full pt-2 pb-6">
          <CameraStudio
            passports={passports}
            onSavedPassport={handleSavedPassport}
            onDeletePassport={handleDeletePassport}
            onStatusChange={handleStatusChange}
          />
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
            Instant live-anchored photo authenticity &amp; anti-scam verification for marketplaces.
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
