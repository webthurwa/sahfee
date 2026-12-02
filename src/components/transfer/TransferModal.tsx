"use client";

import React, { useState, useEffect, useCallback } from "react";
import {
  QrCode,
  Link as LinkIcon,
  Check,
  Copy,
  Clock,
  ShieldCheck,
  X,
  RefreshCw,
  Share2,
  AlertTriangle,
} from "@/components/icons/Icons";
import { QRCodeImage } from "@/components/ui/QRCodeImage";
import { getOwnerSecret } from "@/lib/session/sellerSecrets";
import type { TransferClaim } from "@/lib/proof/types";

interface TransferModalProps {
  isOpen: boolean;
  onClose: () => void;
  passportId: string;
  itemTitle: string;
}

export function TransferModal({
  isOpen,
  onClose,
  passportId,
  itemTitle,
}: TransferModalProps) {
  const [tab, setTab] = useState<"qr" | "link">("qr");
  const [claim, setClaim] = useState<TransferClaim | null>(null);
  const [claimUrl, setClaimUrl] = useState<string>("");
  const [isLoading, setIsLoading] = useState<boolean>(true);
  const [error, setError] = useState<string>("");
  const [copiedLink, setCopiedLink] = useState<boolean>(false);
  const [retryCount, setRetryCount] = useState<number>(0);

  const requestTransfer = useCallback(async () => {
    const ownerSecret = getOwnerSecret(passportId);
    if (!ownerSecret) {
      throw new Error(
        "Ownership key not found on this device. Only the device that created or claimed this proof can transfer it."
      );
    }

    const res = await fetch(`/api/v1/proofs/${encodeURIComponent(passportId)}/transfer`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ ownerSecret, ttlHours: 48 }),
    });

    const data = await res.json();
    if (!res.ok) {
      throw new Error(data.error || "Could not create transfer link.");
    }

    const origin = typeof window !== "undefined" ? window.location.origin : "";
    const resolvedUrl =
      origin && data.claim?.token
        ? `${origin}/claim/${data.claim.token}`
        : data.claimUrl;

    return { claim: data.claim as TransferClaim, claimUrl: resolvedUrl as string };
  }, [passportId]);

  useEffect(() => {
    if (!isOpen) return;
    let cancelled = false;

    requestTransfer()
      .then((res) => {
        if (!cancelled) {
          setClaim(res.claim);
          setClaimUrl(res.claimUrl);
          setError("");
          setIsLoading(false);
        }
      })
      .catch((err: unknown) => {
        if (!cancelled) {
          setError(err instanceof Error ? err.message : "Failed to generate transfer link");
          setIsLoading(false);
        }
      });

    return () => {
      cancelled = true;
    };
  }, [isOpen, retryCount, requestTransfer]);

  const handleRetry = () => {
    setIsLoading(true);
    setError("");
    setRetryCount((c) => c + 1);
  };

  if (!isOpen) return null;

  const handleCopyClaimUrl = () => {
    if (!claimUrl) return;
    navigator.clipboard.writeText(claimUrl);
    setCopiedLink(true);
    setTimeout(() => setCopiedLink(false), 2500);
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="transfer-modal-title"
      className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/80 backdrop-blur-md animate-in fade-in"
    >
      <div className="relative w-full max-w-md rounded-[2.2rem] bg-zinc-950 border border-white/10 p-6 shadow-2xl flex flex-col gap-5 text-zinc-100 max-h-[90vh] overflow-y-auto">
        <div className="flex items-center justify-between border-b border-white/10 pb-4">
          <div className="flex items-center gap-2.5">
            <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-emerald-500/10 text-emerald-400 border border-emerald-500/20">
              <ShieldCheck className="w-5 h-5" />
            </div>
            <div>
              <h3 id="transfer-modal-title" className="text-base font-bold text-white">
                Transfer to Buyer
              </h3>
              <p className="text-xs text-zinc-400 truncate max-w-[220px]">{itemTitle}</p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close transfer modal"
            className="min-h-[44px] min-w-[44px] flex items-center justify-center rounded-full hover:bg-white/10 text-zinc-400 hover:text-white transition cursor-pointer"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="grid grid-cols-2 p-1 rounded-2xl bg-zinc-900 border border-white/5">
          <button
            type="button"
            onClick={() => setTab("qr")}
            className={`min-h-[44px] rounded-xl text-xs font-bold transition flex items-center justify-center gap-2 cursor-pointer ${
              tab === "qr"
                ? "bg-emerald-500 text-zinc-950 shadow-md"
                : "text-zinc-400 hover:text-white"
            }`}
          >
            <QrCode className="w-4 h-4" />
            <span>In-Person QR</span>
          </button>
          <button
            type="button"
            onClick={() => setTab("link")}
            className={`min-h-[44px] rounded-xl text-xs font-bold transition flex items-center justify-center gap-2 cursor-pointer ${
              tab === "link"
                ? "bg-emerald-500 text-zinc-950 shadow-md"
                : "text-zinc-400 hover:text-white"
            }`}
          >
            <LinkIcon className="w-4 h-4" />
            <span>One-Time Link</span>
          </button>
        </div>

        {isLoading ? (
          <div className="flex flex-col items-center justify-center py-12 gap-3">
            <div className="h-8 w-8 animate-spin rounded-full border-2 border-emerald-500 border-t-transparent" />
            <p className="text-xs text-zinc-400">Creating single-use transfer code...</p>
          </div>
        ) : error ? (
          <div className="rounded-2xl bg-red-500/10 border border-red-500/30 p-5 text-center flex flex-col items-center gap-3">
            <AlertTriangle className="w-7 h-7 text-red-400" />
            <p className="text-xs text-red-200 leading-relaxed">{error}</p>
            <button
              type="button"
              onClick={handleRetry}
              className="min-h-[44px] inline-flex items-center gap-1.5 rounded-xl bg-white/10 hover:bg-white/15 px-4 py-2 text-xs font-semibold text-white transition cursor-pointer"
            >
              <RefreshCw className="w-3.5 h-3.5" />
              <span>Try Again</span>
            </button>
          </div>
        ) : tab === "qr" && claimUrl ? (
          <div className="flex flex-col items-center gap-4 text-center">
            <div className="p-4 rounded-3xl bg-white shadow-2xl flex flex-col items-center gap-2">
              <QRCodeImage
                value={claimUrl}
                size={208}
                label={`Transfer QR code for ${itemTitle}`}
              />
              <span className="text-[10px] font-mono font-bold text-zinc-700 tracking-wider uppercase">
                {passportId}
              </span>
            </div>

            <div className="flex items-center gap-2 rounded-full bg-zinc-900 border border-white/5 px-3.5 py-1.5 text-xs text-zinc-300">
              <Clock className="w-4 h-4 text-emerald-400" />
              <span>Single-use code &bull; Expires in 48h</span>
            </div>

            <p className="text-xs text-zinc-400 max-w-xs leading-relaxed">
              Let the buyer scan this QR code with their normal phone camera during pickup to claim verified ownership immediately.
            </p>
          </div>
        ) : (
          <div className="flex flex-col gap-4">
            <div className="rounded-2xl bg-white/[0.03] p-4 border border-white/5 space-y-3">
              <div className="flex items-center justify-between text-xs">
                <span className="text-zinc-400 font-medium">One-Time Transfer Link</span>
                <span className="text-emerald-400 font-mono text-[11px]">
                  {claim ? "Valid 48h" : ""}
                </span>
              </div>
              <div className="flex items-center gap-2 rounded-xl bg-zinc-900 px-3 py-2 border border-white/10 text-xs font-mono text-zinc-300 break-all select-all">
                <span className="truncate">{claimUrl}</span>
              </div>
            </div>

            <p className="text-xs text-zinc-400 leading-relaxed">
              Send this single-use link to your buyer via Messenger, WhatsApp, or SMS. Once claimed, the link stops working automatically.
            </p>

            <button
              type="button"
              onClick={handleCopyClaimUrl}
              className="w-full min-h-[48px] flex items-center justify-center gap-2 rounded-2xl bg-emerald-500 font-bold text-zinc-950 hover:bg-emerald-400 transition shadow-lg shadow-emerald-500/20 cursor-pointer"
            >
              {copiedLink ? <Check className="w-4 h-4" /> : <Copy className="w-4 h-4" />}
              <span>{copiedLink ? "Transfer Link Copied!" : "Copy Transfer Link"}</span>
            </button>

            <button
              type="button"
              onClick={() => {
                if (claimUrl && typeof navigator !== "undefined" && navigator.share) {
                  navigator
                    .share({
                      title: `Sahfee Ownership Transfer: ${itemTitle}`,
                      text: `Tap to claim verified ownership of ${itemTitle} on Sahfee:`,
                      url: claimUrl,
                    })
                    .catch(() => {});
                } else {
                  handleCopyClaimUrl();
                }
              }}
              className="w-full min-h-[44px] flex items-center justify-center gap-2 rounded-2xl bg-white/5 border border-white/10 hover:bg-white/10 text-xs font-semibold text-zinc-300 transition cursor-pointer"
            >
              <Share2 className="w-4 h-4" />
              <span>Share via Messenger or WhatsApp</span>
            </button>
          </div>
        )}
      </div>
    </div>
  );
}
