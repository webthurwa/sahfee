"use client";

import React, { useState } from "react";
import Link from "next/link";
import {
  Lock,
  QrCode,
  Copy,
  Check,
  Trash2,
  Share2,
  ExternalLink,
  AlertTriangle,
} from "@/components/icons/Icons";
import { EmptyState } from "@/components/ui/UIStates";
import { TransferModal } from "@/components/transfer/TransferModal";
import { exportPhotoToDevice } from "@/utils/photoExport";
import { getOwnerSecret } from "@/lib/session/sellerSecrets";

export interface ItemPassport {
  id: string;
  itemTitle: string;
  timestamp: string;
  imageDataUrl: string;
  pHashFingerprint: string;
  status: "verified" | "transferred" | "reported_stolen" | "disputed" | "revoked_by_challenge";
  livenessAttestation?: {
    challengeType: string;
    confidenceScore: number;
    moireStatus: string;
    tremorStatus: string;
    parallaxAngle?: string;
    verifiedAt: string;
  };
}

interface PassportListProps {
  passports: ItemPassport[];
  onCreateNew: () => void;
  onDeletePassport?: (id: string) => void;
  onStatusChange?: (id: string, status: ItemPassport["status"]) => void;
}

export function PassportList({
  passports,
  onCreateNew,
  onDeletePassport,
  onStatusChange,
}: PassportListProps) {
  const [selectedItemForTransfer, setSelectedItemForTransfer] = useState<ItemPassport | null>(null);
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [exportedId, setExportedId] = useState<string | null>(null);
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const [reportingId, setReportingId] = useState<string | null>(null);

  const getOrigin = () =>
    typeof window !== "undefined"
      ? window.location.origin
      : (process.env.NEXT_PUBLIC_SAHFEE_ORIGIN || "http://localhost:3000").replace(/\/$/, "");

  const handleCopyLink = (id: string) => {
    const origin = getOrigin();
    navigator.clipboard.writeText(`${origin}/p/${id}`);
    setCopiedId(id);
    setTimeout(() => setCopiedId(null), 2000);
  };

  const handleExportPhoto = async (item: ItemPassport) => {
    const origin = getOrigin();
    const result = await exportPhotoToDevice(item.imageDataUrl, {
      filename: `sahfee-${item.id}.jpg`,
      title: item.itemTitle || "Sahfee Verified Item",
      text: `Verified on Sahfee: ${origin}/p/${item.id}`,
    });
    if (result.success) {
      setExportedId(item.id);
      setTimeout(() => setExportedId(null), 2500);
    }
  };

  const handleReportStolen = async (item: ItemPassport) => {
    const secret = getOwnerSecret(item.id);
    if (!secret) return;
    setReportingId(item.id);
    try {
      const res = await fetch(`/api/v1/proofs/${encodeURIComponent(item.id)}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "report_stolen", ownerSecret: secret }),
      });
      if (res.ok) {
        onStatusChange?.(item.id, "reported_stolen");
      }
    } finally {
      setReportingId(null);
    }
  };

  if (passports.length === 0) {
    return (
      <EmptyState
        title="No Verified Photos Yet"
        description="Snap a live photo of an item you are selling to create a signed proof and protect your listing from photo theft."
        actionLabel="Snap First Photo"
        onAction={onCreateNew}
        icon={<Lock className="w-6 h-6 text-zinc-400" />}
      />
    );
  }

  return (
    <div className="w-full flex flex-col gap-3">
      <div className="flex items-center justify-between px-1">
        <div>
          <h2 className="text-xs font-bold uppercase tracking-wider text-white">
            Your Verified Photos
          </h2>
          <p className="text-[11px] text-zinc-400">Saved locally on this device</p>
        </div>
        <button
          type="button"
          onClick={onCreateNew}
          className="min-h-[44px] rounded-full bg-emerald-500/10 px-4 py-2 text-xs font-bold text-emerald-400 border border-emerald-500/30 hover:bg-emerald-500/20 transition cursor-pointer"
        >
          + New Photo
        </button>
      </div>

      <div className="space-y-3">
        {passports.map((item) => {
          const isStolen = item.status === "reported_stolen";
          const canReport = !isStolen && Boolean(getOwnerSecret(item.id));

          return (
            <div
              key={item.id}
              className="rounded-3xl border border-white/10 bg-zinc-950 p-4 shadow-lg flex flex-col gap-3"
            >
              <div className="flex items-center gap-3">
                <Link
                  href={`/p/${item.id}`}
                  className="h-16 w-16 shrink-0 overflow-hidden rounded-xl border border-white/10 bg-black"
                >
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img
                    src={item.imageDataUrl}
                    alt={item.itemTitle}
                    className="h-full w-full object-cover"
                  />
                </Link>

                <div className="flex-1 min-w-0">
                  <div className="flex items-center gap-2">
                    <Link
                      href={`/p/${item.id}`}
                      className="text-sm font-bold text-white hover:text-emerald-400 transition truncate"
                    >
                      {item.itemTitle}
                    </Link>
                    <span
                      className={`shrink-0 rounded-full px-2 py-0.5 text-[10px] font-bold border ${
                        isStolen
                          ? "bg-red-500/15 text-red-300 border-red-500/30"
                          : item.status === "transferred"
                          ? "bg-zinc-800 text-zinc-300 border-white/10"
                          : "bg-emerald-500/10 text-emerald-400 border-emerald-500/20"
                      }`}
                    >
                      {isStolen ? "STOLEN" : item.status === "transferred" ? "TRANSFERRED" : "ACTIVE"}
                    </span>
                  </div>
                  <p className="text-[11px] font-mono text-zinc-400 mt-0.5 truncate">
                    /p/{item.id}
                  </p>
                  <p className="text-[11px] text-zinc-500 mt-0.5">{item.timestamp}</p>
                </div>

                <Link
                  href={`/p/${item.id}`}
                  aria-label={`Open proof for ${item.itemTitle}`}
                  className="min-h-[44px] min-w-[44px] flex items-center justify-center rounded-xl bg-white/5 hover:bg-white/10 text-zinc-300 transition shrink-0"
                >
                  <ExternalLink className="w-4 h-4" />
                </Link>
              </div>

              <div className="grid grid-cols-3 gap-2 pt-2 border-t border-white/5">
                <button
                  type="button"
                  onClick={() => handleExportPhoto(item)}
                  className="min-h-[44px] flex items-center justify-center gap-1.5 rounded-xl bg-white/5 hover:bg-white/10 px-2.5 text-xs font-semibold text-zinc-200 transition cursor-pointer"
                >
                  {exportedId === item.id ? (
                    <Check className="w-3.5 h-3.5 text-emerald-400" />
                  ) : (
                    <Share2 className="w-3.5 h-3.5 text-emerald-400" />
                  )}
                  <span>{exportedId === item.id ? "Saved" : "Save Photo"}</span>
                </button>

                <button
                  type="button"
                  onClick={() => handleCopyLink(item.id)}
                  className="min-h-[44px] flex items-center justify-center gap-1.5 rounded-xl bg-white/5 hover:bg-white/10 px-2.5 text-xs font-semibold text-zinc-200 transition cursor-pointer"
                >
                  {copiedId === item.id ? (
                    <Check className="w-3.5 h-3.5 text-emerald-400" />
                  ) : (
                    <Copy className="w-3.5 h-3.5" />
                  )}
                  <span>{copiedId === item.id ? "Copied" : "Copy Link"}</span>
                </button>

                <button
                  type="button"
                  disabled={isStolen}
                  onClick={() => setSelectedItemForTransfer(item)}
                  className="min-h-[44px] flex items-center justify-center gap-1.5 rounded-xl bg-emerald-500/10 hover:bg-emerald-500/20 px-2.5 text-xs font-bold text-emerald-400 border border-emerald-500/20 transition cursor-pointer disabled:opacity-40"
                >
                  <QrCode className="w-3.5 h-3.5" />
                  <span>Transfer</span>
                </button>
              </div>

              <div className="flex items-center justify-between pt-1 text-[11px]">
                {canReport ? (
                  <button
                    type="button"
                    disabled={reportingId === item.id}
                    onClick={() => handleReportStolen(item)}
                    className="min-h-[36px] inline-flex items-center gap-1 text-zinc-500 hover:text-amber-300 transition cursor-pointer px-1"
                  >
                    <AlertTriangle className="w-3 h-3" />
                    <span>{reportingId === item.id ? "Flagging..." : "Report Stolen"}</span>
                  </button>
                ) : (
                  <span />
                )}

                {onDeletePassport &&
                  (confirmDeleteId === item.id ? (
                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        onClick={() => {
                          onDeletePassport(item.id);
                          setConfirmDeleteId(null);
                        }}
                        className="min-h-[36px] px-2.5 rounded-lg bg-red-500/20 text-red-300 border border-red-500/30 font-bold cursor-pointer"
                      >
                        Confirm Delete
                      </button>
                      <button
                        type="button"
                        onClick={() => setConfirmDeleteId(null)}
                        className="min-h-[36px] px-2 text-zinc-400 hover:text-white cursor-pointer"
                      >
                        Cancel
                      </button>
                    </div>
                  ) : (
                    <button
                      type="button"
                      onClick={() => setConfirmDeleteId(item.id)}
                      className="min-h-[36px] inline-flex items-center gap-1 text-zinc-500 hover:text-red-400 transition cursor-pointer px-1"
                    >
                      <Trash2 className="w-3 h-3" />
                      <span>Remove</span>
                    </button>
                  ))}
              </div>
            </div>
          );
        })}
      </div>

      {selectedItemForTransfer && (
        <TransferModal
          isOpen={true}
          onClose={() => setSelectedItemForTransfer(null)}
          passportId={selectedItemForTransfer.id}
          itemTitle={selectedItemForTransfer.itemTitle}
        />
      )}
    </div>
  );
}
