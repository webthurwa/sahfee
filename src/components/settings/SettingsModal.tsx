"use client";

import React, { useState } from "react";
import { ShieldCheck, Check, X, Cpu, ExternalLink } from "@/components/icons/Icons";
import {
  getSellerLabel,
  setSellerLabel,
  clearAllOwnerSecrets,
} from "@/lib/session/sellerSecrets";

interface SettingsModalProps {
  isOpen: boolean;
  onClose: () => void;
}

export function SettingsModal({ isOpen, onClose }: SettingsModalProps) {
  const [sellerName, setSellerName] = useState<string>(() => getSellerLabel());
  const [saved, setSaved] = useState<boolean>(false);

  if (!isOpen) return null;

  const handleSaveName = (e: React.FormEvent) => {
    e.preventDefault();
    setSellerLabel(sellerName);
    setSaved(true);
    setTimeout(() => setSaved(false), 2000);
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="settings-modal-title"
      className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/80 backdrop-blur-md animate-in fade-in"
    >
      <div className="relative w-full max-w-md rounded-[2.2rem] bg-zinc-950 border border-white/10 p-6 shadow-2xl flex flex-col gap-5 text-zinc-100 max-h-[90vh] overflow-y-auto">
        <div className="flex items-center justify-between border-b border-white/10 pb-4">
          <div className="flex items-center gap-2.5">
            <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-emerald-500/10 text-emerald-400 border border-emerald-500/20">
              <ShieldCheck className="w-5 h-5" />
            </div>
            <div>
              <h3 id="settings-modal-title" className="text-base font-bold text-white">
                Seller Profile &amp; Security
              </h3>
              <p className="text-xs text-zinc-400">Open-standard cryptographic proof settings</p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close settings"
            className="min-h-[44px] min-w-[44px] flex items-center justify-center rounded-full hover:bg-white/10 text-zinc-400 hover:text-white transition cursor-pointer"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <form onSubmit={handleSaveName} className="rounded-2xl bg-white/[0.03] p-4 border border-white/5 space-y-3">
          <label htmlFor="seller-display-name" className="text-xs font-bold text-white block">
            Seller Display Name (shown on verified proofs)
          </label>
          <div className="flex gap-2">
            <input
              id="seller-display-name"
              type="text"
              value={sellerName}
              onChange={(e) => setSellerName(e.target.value)}
              placeholder="e.g. Alex M. or @alex_deals"
              className="flex-1 rounded-xl bg-zinc-900 px-3 py-2 text-xs text-white placeholder-zinc-500 border border-white/10 focus:border-emerald-500 focus:outline-none min-h-[44px]"
            />
            <button
              type="submit"
              className="min-h-[44px] rounded-xl bg-emerald-500 px-4 text-xs font-bold text-zinc-950 hover:bg-emerald-400 transition cursor-pointer"
            >
              {saved ? <Check className="w-4 h-4" /> : "Save"}
            </button>
          </div>
          <p className="text-[11px] text-zinc-400 leading-relaxed">
            Helps buyers confirm your marketplace handle matches the verified owner when checking a screenshot.
          </p>
        </form>

        <div className="rounded-2xl bg-white/[0.03] p-4 border border-white/5 space-y-3">
          <div className="flex items-center justify-between">
            <span className="text-xs font-bold text-white flex items-center gap-1.5">
              <Cpu className="w-4 h-4 text-emerald-400" />
              Cryptographic Verification
            </span>
            <span className="text-[10px] font-mono px-2 py-0.5 rounded-full bg-emerald-500/20 text-emerald-400 font-bold">
              ED25519
            </span>
          </div>
          <p className="text-xs text-zinc-400 leading-relaxed">
            Every captured photo is signed with Ed25519, invisibly embedded into the clean JPEG metadata, and indexed with a 64-bit perceptual hash. No crypto wallets or fees required.
          </p>
          <a
            href="/.well-known/sahfee-keys.json"
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex items-center gap-1.5 text-xs font-mono text-emerald-400 hover:underline"
          >
            <span>/.well-known/sahfee-keys.json</span>
            <ExternalLink className="w-3.5 h-3.5" />
          </a>
        </div>

        <div className="pt-2 flex flex-col gap-2">
          <button
            type="button"
            onClick={() => {
              clearAllOwnerSecrets();
              setSellerName("Verified Seller");
              onClose();
            }}
            className="w-full min-h-[44px] flex items-center justify-center rounded-2xl bg-white/5 hover:bg-white/10 border border-white/10 text-xs font-semibold text-zinc-300 transition cursor-pointer"
          >
            Clear Local Device Secrets
          </button>

          <button
            type="button"
            onClick={onClose}
            className="w-full min-h-[44px] flex items-center justify-center rounded-2xl bg-white/5 hover:bg-white/10 text-xs font-semibold text-zinc-400 hover:text-white transition cursor-pointer"
          >
            Close
          </button>
        </div>
      </div>
    </div>
  );
}
