"use client";

import React, { useRef, useState } from "react";
import { AlertTriangle, Check, Lock, Upload } from "@/components/icons/Icons";
import { computePHashFromDataUrl } from "@/lib/phash/perceptualHash";

interface ProofPhotoCheckProps {
  proofId: string;
  relatedProofIds: string[];
  ownerLabel: string;
  itemTitle: string;
}

type CheckState =
  | { kind: "idle" }
  | { kind: "checking" }
  | { kind: "matched"; similarityPercent: number }
  | { kind: "mismatch"; otherOwner?: string; otherProofId?: string }
  | { kind: "error"; message: string };

export function ProofPhotoCheck({
  proofId,
  relatedProofIds,
  ownerLabel,
  itemTitle,
}: ProofPhotoCheckProps) {
  const inputRef = useRef<HTMLInputElement>(null);
  const [state, setState] = useState<CheckState>({ kind: "idle" });
  const [previewUrl, setPreviewUrl] = useState<string | null>(null);

  const allowedIds = new Set([proofId, ...relatedProofIds]);

  const checkFile = async (file: File) => {
    setState({ kind: "checking" });
    try {
      const dataUrl = await new Promise<string>((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => resolve(String(reader.result || ""));
        reader.onerror = () => reject(new Error("Could not read selected photo."));
        reader.readAsDataURL(file);
      });
      setPreviewUrl(dataUrl);

      let pHashHex: string | undefined;
      try {
        pHashHex = (await computePHashFromDataUrl(dataUrl)).hex;
      } catch {
        pHashHex = undefined;
      }

      const res = await fetch("/api/v1/verify", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          imageDataUrl: dataUrl,
          pHash: pHashHex,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.error || "Could not verify photo.");
      }

      const matchedProof = data?.match?.proof;
      if (
        matchedProof &&
        (allowedIds.has(matchedProof.proofId) ||
          (matchedProof.anchorProofId && allowedIds.has(matchedProof.anchorProofId)))
      ) {
        setState({
          kind: "matched",
          similarityPercent: Number(data.match.similarityPercent ?? 100),
        });
      } else if (matchedProof) {
        setState({
          kind: "mismatch",
          otherOwner: matchedProof.ownerLabel,
          otherProofId: matchedProof.proofId,
        });
      } else {
        setState({ kind: "mismatch" });
      }
    } catch (err: unknown) {
      setState({
        kind: "error",
        message: err instanceof Error ? err.message : "Could not check photo.",
      });
    }
  };

  return (
    <div
      onDragOver={(e) => e.preventDefault()}
      onDrop={(e) => {
        e.preventDefault();
        const file = e.dataTransfer.files?.[0];
        if (file) void checkFile(file);
      }}
      className="w-full p-6 text-center flex flex-col items-center justify-center gap-3.5 max-w-md mx-auto"
    >
      <input
        ref={inputRef}
        type="file"
        accept="image/*"
        className="hidden"
        onChange={(e) => {
          const file = e.target.files?.[0];
          if (file) void checkFile(file);
          e.target.value = "";
        }}
      />

      {previewUrl ? (
        // eslint-disable-next-line @next/next/no-img-element
        <img
          src={previewUrl}
          alt={`Checked listing photo for ${itemTitle}`}
          className="h-24 w-24 rounded-2xl object-cover border border-white/15"
        />
      ) : (
        <div className="h-14 w-14 rounded-2xl bg-emerald-500/15 border border-emerald-500/30 flex items-center justify-center text-emerald-400">
          <Lock className="w-7 h-7" />
        </div>
      )}

      <div className="space-y-1">
        <p className="text-sm font-bold text-white">Sahfee Never Stores Listing Photos</p>
        <p className="text-xs text-zinc-400 leading-relaxed">
          Select or drop a screenshot from the seller&apos;s listing to confirm it matches{" "}
          <strong className="text-zinc-200">{ownerLabel}</strong>&apos;s verified item.
        </p>
      </div>

      {state.kind === "checking" && (
        <div className="inline-flex items-center gap-2 text-xs text-emerald-300 font-semibold">
          <span className="h-4 w-4 animate-spin rounded-full border-2 border-emerald-400 border-t-transparent" />
          <span>Checking photo…</span>
        </div>
      )}

      {state.kind === "matched" && (
        <div className="w-full rounded-2xl bg-emerald-500/15 border border-emerald-500/40 px-4 py-3 text-left flex items-start gap-2.5">
          <Check className="w-4 h-4 text-emerald-400 shrink-0 mt-0.5 stroke-[3]" />
          <p className="text-xs text-emerald-100 leading-relaxed">
            <strong>Confirmed Match ({state.similarityPercent}%):</strong> This photo belongs to{" "}
            <strong>{ownerLabel}</strong>&apos;s verified listing.
          </p>
        </div>
      )}

      {state.kind === "mismatch" && (
        <div
          role="alert"
          className="w-full rounded-2xl bg-red-500/15 border border-red-500/40 px-4 py-3 text-left flex items-start gap-2.5"
        >
          <AlertTriangle className="w-4 h-4 text-red-400 shrink-0 mt-0.5" />
          <p className="text-xs text-red-100 leading-relaxed">
            <strong>Photo Does Not Match:</strong>{" "}
            {state.otherOwner
              ? `This photo actually belongs to a different verification by ${state.otherOwner}.`
              : "This photo does not match this verification link. Be cautious of bait-and-switch listings."}
          </p>
        </div>
      )}

      {state.kind === "error" && (
        <p role="alert" className="text-xs text-red-300">
          {state.message}
        </p>
      )}

      <button
        type="button"
        onClick={() => inputRef.current?.click()}
        className="min-h-[44px] inline-flex items-center gap-2 rounded-2xl bg-emerald-500 hover:bg-emerald-400 px-5 py-2.5 text-xs font-bold text-zinc-950 transition cursor-pointer shadow-lg shadow-emerald-500/20"
      >
        <Upload className="w-4 h-4" />
        <span>{state.kind === "idle" ? "Check a Listing Photo" : "Check Another Photo"}</span>
      </button>
    </div>
  );
}
