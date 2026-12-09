"use client";

import React, { useState, useRef, useEffect, useCallback, Suspense } from "react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import {
  Search,
  Upload,
  AlertTriangle,
  Check,
  Sliders,
  ExternalLink,
  ArrowLeft,
  Copy,
  SahfeeIcon,
  Cpu,
} from "@/components/icons/Icons";
import { computePHashFromDataUrl } from "@/lib/phash/perceptualHash";
import type { VerifyResult } from "@/lib/proof/types";

function VerifyPageContent() {
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const searchParams = useSearchParams();
  const compareProofId = searchParams.get("compare") || "";

  const [query, setQuery] = useState<string>("");
  const [claimedSeller, setClaimedSeller] = useState<string>("");
  const [uploadedImage, setUploadedImage] = useState<string | null>(null);
  const [isDragging, setIsDragging] = useState<boolean>(false);
  const [isLoading, setIsLoading] = useState<boolean>(false);
  const [result, setResult] = useState<VerifyResult | null>(null);
  const [errorMessage, setErrorMessage] = useState<string>("");
  const [sliderPos, setSliderPos] = useState<number>(50);
  const [copiedTemplate, setCopiedTemplate] = useState<boolean>(false);

  const handleFileUpload = useCallback(
    async (file: File) => {
      if (!file.type.startsWith("image/")) return;

      setIsLoading(true);
      setResult(null);
      setErrorMessage("");

      const reader = new FileReader();
      reader.onload = async (e) => {
        const dataUrl = e.target?.result as string;
        setUploadedImage(dataUrl);

        try {
          let pHashHex: string | undefined;
          try {
            const computed = await computePHashFromDataUrl(dataUrl);
            pHashHex = computed.hex;
          } catch {
            pHashHex = undefined;
          }

          const res = await fetch("/api/v1/verify", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
              imageDataUrl: dataUrl,
              pHash: pHashHex,
              claimedSeller,
            }),
          });

          const data = await res.json();
          if (!res.ok) {
            throw new Error(data.error || "Verification request failed");
          }
          setResult(data as VerifyResult);
        } catch (err: unknown) {
          setErrorMessage(err instanceof Error ? err.message : "Could not verify photo.");
        } finally {
          setIsLoading(false);
        }
      };
      reader.readAsDataURL(file);
    },
    [claimedSeller]
  );

  // Zero-friction Cmd+V / Ctrl+V screenshot paste anywhere on the page
  useEffect(() => {
    const onPaste = (e: ClipboardEvent) => {
      const items = e.clipboardData?.items;
      if (!items) return;
      for (const item of Array.from(items)) {
        if (item.type.startsWith("image/")) {
          const file = item.getAsFile();
          if (file) {
            e.preventDefault();
            handleFileUpload(file);
            return;
          }
        }
      }
    };
    window.addEventListener("paste", onPaste);
    return () => window.removeEventListener("paste", onPaste);
  }, [handleFileUpload]);

  const runSearch = async (text: string) => {
    if (!text.trim()) return;

    setIsLoading(true);
    setResult(null);
    setErrorMessage("");

    try {
      const res = await fetch("/api/v1/verify", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          query: text.trim(),
          claimedSeller,
        }),
      });

      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.error || "Lookup failed");
      }
      setResult(data as VerifyResult);
      if (data.match?.proof?.imageUrl) {
        setUploadedImage(data.match.proof.imageUrl);
      }
    } catch (err: unknown) {
      setErrorMessage(err instanceof Error ? err.message : "Lookup failed");
    } finally {
      setIsLoading(false);
    }
  };

  const handleTextSearch = async (e: React.FormEvent) => {
    e.preventDefault();
    await runSearch(query);
  };

  const handleCopyProofRequest = () => {
    const text = `Hi! Before sending any deposit, could you snap a quick 5-second live photo proof on ${window.location.origin}? It's free and protects both of us.`;
    navigator.clipboard.writeText(text);
    setCopiedTemplate(true);
    setTimeout(() => setCopiedTemplate(false), 2500);
  };

  const isWarningVerdict =
    result?.verdict === "reported_stolen" ||
    result?.verdict === "stolen_or_reused" ||
    result?.verdict === "disputed" ||
    result?.verdict === "in_transit";

  return (
    <div className="min-h-screen bg-[#050508] text-zinc-100 flex flex-col selection:bg-emerald-500 selection:text-black">
      <header className="sticky top-0 z-40 w-full bg-black/70 backdrop-blur-xl border-b border-white/5">
        <div className="mx-auto flex max-w-2xl items-center justify-between px-4 py-3">
          <Link href="/" className="flex items-center gap-2 group min-h-[44px]">
            <SahfeeIcon className="w-8 h-8 group-hover:scale-105 transition" />
            <span className="text-lg font-black tracking-tight text-white">Sahfee</span>
          </Link>
          <Link
            href="/"
            className="min-h-[44px] inline-flex items-center gap-1.5 px-3 rounded-full text-xs font-semibold text-zinc-300 hover:text-white bg-white/5 hover:bg-white/10 border border-white/10 transition"
          >
            <ArrowLeft className="w-4 h-4" />
            <span>Snap Proof</span>
          </Link>
        </div>
      </header>

      <main className="flex-1 max-w-2xl w-full mx-auto px-4 py-6 flex flex-col gap-5">
        <div className="text-center space-y-1.5">
          <h1 className="text-2xl sm:text-3xl font-black text-white tracking-tight">
            Check a Listing Photo
          </h1>
          <p className="text-xs sm:text-sm text-zinc-400">
            Drop, pick, or paste (<kbd className="rounded bg-white/10 px-1.5 py-0.5 text-[11px] font-mono text-zinc-200">⌘V</kbd>) any marketplace screenshot to verify authenticity.
          </p>
        </div>

        {compareProofId && (
          <div className="rounded-2xl bg-emerald-500/10 border border-emerald-500/25 px-4 py-3 text-xs text-emerald-200 flex items-center justify-between gap-2">
            <span>
              Comparing against proof <strong className="font-mono text-white">{compareProofId}</strong> &mdash; drop or paste the listing screenshot below.
            </span>
            <Link
              href={`/p/${compareProofId}`}
              className="shrink-0 text-emerald-400 hover:underline font-semibold"
            >
              View
            </Link>
          </div>
        )}

        {/* Unified Drop / Paste Zone */}
        <div
          role="button"
          tabIndex={0}
          onKeyDown={(e) => {
            if (e.key === "Enter" || e.key === " ") {
              e.preventDefault();
              fileInputRef.current?.click();
            }
          }}
          onDragOver={(e) => {
            e.preventDefault();
            setIsDragging(true);
          }}
          onDragLeave={() => setIsDragging(false)}
          onDrop={(e) => {
            e.preventDefault();
            setIsDragging(false);
            const file = e.dataTransfer.files?.[0];
            if (file) handleFileUpload(file);
          }}
          onClick={() => fileInputRef.current?.click()}
          className={`rounded-3xl border-2 border-dashed p-7 sm:p-9 text-center cursor-pointer transition flex flex-col items-center justify-center gap-3 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-400 ${
            isDragging
              ? "border-emerald-400 bg-emerald-500/10"
              : "border-white/15 bg-zinc-900/60 hover:border-emerald-500/50 hover:bg-zinc-900"
          }`}
        >
          <input
            ref={fileInputRef}
            type="file"
            accept="image/*"
            onChange={(e) => {
              const file = e.target.files?.[0];
              if (file) handleFileUpload(file);
            }}
            className="hidden"
          />

          <div className="h-14 w-14 rounded-2xl bg-emerald-500/10 text-emerald-400 border border-emerald-500/20 flex items-center justify-center">
            <Upload className="w-6 h-6" />
          </div>

          <div>
            <p className="text-sm sm:text-base font-bold text-white">
              Tap to choose a photo, drop it here, or paste a screenshot
            </p>
            <p className="text-xs text-zinc-400 mt-1">
              Checks embedded Ed25519 signature first, then 64-bit visual fingerprint
            </p>
          </div>
        </div>

        {/* Link / Proof ID Bar + Optional Seller Cross-Check */}
        <div className="flex flex-col gap-2.5">
          <form onSubmit={handleTextSearch} className="flex gap-2">
            <div className="relative flex-1">
              <input
                type="text"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder="Or paste a Sahfee link (sahfee.tech/p/...) or item name"
                className="w-full rounded-2xl bg-zinc-900/80 pl-10 pr-3.5 py-2.5 text-xs sm:text-sm text-white placeholder-zinc-500 border border-white/10 focus:border-emerald-500 focus:outline-none transition min-h-[44px]"
              />
              <Search className="absolute left-3.5 top-3.5 w-4 h-4 text-zinc-400" />
            </div>
            <button
              type="submit"
              className="min-h-[44px] rounded-2xl bg-emerald-500 px-5 text-xs font-bold text-zinc-950 hover:bg-emerald-400 transition cursor-pointer"
            >
              Check
            </button>
          </form>

          <details className="rounded-2xl bg-zinc-900/40 border border-white/5 overflow-hidden">
            <summary className="px-4 py-2.5 text-xs text-zinc-400 hover:text-zinc-200 cursor-pointer select-none min-h-[44px] flex items-center justify-between">
              <span>Optional: Cross-check against seller&apos;s marketplace name</span>
              <span className="text-zinc-500">▾</span>
            </summary>
            <div className="px-4 pb-3.5 pt-1">
              <input
                type="text"
                value={claimedSeller}
                onChange={(e) => setClaimedSeller(e.target.value)}
                placeholder="e.g. @alex_deals or Marketplace Seller Name"
                className="w-full rounded-xl bg-black/60 px-3.5 py-2 text-xs text-white placeholder-zinc-500 border border-white/10 focus:border-emerald-500 focus:outline-none min-h-[44px]"
              />
            </div>
          </details>
        </div>

        {/* Live Verdict Result Area */}
        <div aria-live="polite">
          {isLoading ? (
            <div className="rounded-3xl bg-zinc-900/60 border border-white/10 p-8 flex flex-col items-center justify-center text-center gap-3">
              <div className="h-9 w-9 animate-spin rounded-full border-2 border-emerald-500 border-t-transparent" />
              <p className="text-xs font-bold text-white">Verifying photo...</p>
            </div>
          ) : errorMessage ? (
            <div
              role="alert"
              className="rounded-3xl bg-red-500/10 border border-red-500/30 p-5 text-center flex flex-col items-center gap-2"
            >
              <AlertTriangle className="w-6 h-6 text-red-400" />
              <p className="text-xs font-bold text-red-200">{errorMessage}</p>
            </div>
          ) : result?.match ? (
            <div className="rounded-[2rem] bg-zinc-950 border border-white/10 p-5 shadow-2xl flex flex-col gap-4">
              {/* Traffic-Light Verdict */}
              {isWarningVerdict ? (
                <div
                  role="alert"
                  className="rounded-2xl bg-red-500/15 border border-red-500/40 p-4 flex items-start gap-3 text-red-100"
                >
                  <AlertTriangle className="w-5 h-5 text-red-400 shrink-0 mt-0.5" />
                  <div>
                    <p className="text-sm font-black">{result.headline}</p>
                    <p className="text-xs text-red-200/90 mt-0.5 leading-relaxed">{result.summary}</p>
                  </div>
                </div>
              ) : (
                <div className="rounded-2xl bg-emerald-500/10 border border-emerald-500/30 p-4 flex items-start gap-3 text-emerald-100">
                  <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-xl bg-emerald-500/20 text-emerald-400">
                    <Check className="w-4 h-4 stroke-[3]" />
                  </div>
                  <div>
                    <p className="text-sm font-black text-white">{result.headline}</p>
                    <p className="text-xs text-emerald-200/90 mt-0.5 leading-relaxed">{result.summary}</p>
                  </div>
                </div>
              )}

              {/* Authorized Agent Broker Transparency Banner */}
              {result.match.authorizedAgentMatch && (
                <div className="rounded-2xl bg-emerald-500/10 border border-emerald-500/25 px-4 py-3 text-xs text-emerald-200">
                  <strong>Broker Transparency:</strong> Listed by authorized agent{" "}
                  <strong>{result.match.authorizedAgentMatch.agentLabel}</strong> on behalf of
                  verified owner <strong>{result.match.authorizedAgentMatch.ownerLabel}</strong>.
                </div>
              )}

              {/* Interactive Side-by-Side Comparison (or Private Hash-Only Notice) */}
              {result.match.proof.imageUrl ? (
              <div className="space-y-1.5">
                <div className="flex items-center justify-between text-xs px-1">
                  <span className="font-semibold text-zinc-200 flex items-center gap-1.5">
                    <Sliders className="w-3.5 h-3.5 text-emerald-400" />
                    <span>Original vs. Uploaded</span>
                  </span>
                  <span className="font-mono text-emerald-400 font-bold">
                    {result.match.similarityPercent}% Match
                  </span>
                </div>

                <div className="relative aspect-[4/3] w-full overflow-hidden rounded-2xl border border-white/10 bg-black select-none">
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img
                    src={result.match.proof.imageUrl}
                    alt="Verified original photo"
                    className="absolute inset-0 h-full w-full object-cover"
                  />
                  <span className="absolute top-2.5 right-2.5 rounded-full bg-black/80 px-2.5 py-0.5 text-[10px] font-mono text-emerald-400 border border-emerald-500/30">
                    Original
                  </span>

                  {uploadedImage && uploadedImage !== result.match.proof.imageUrl && (
                    <>
                      <div
                        className="absolute inset-0 overflow-hidden border-r-2 border-white"
                        style={{ width: `${sliderPos}%` }}
                      >
                        {/* eslint-disable-next-line @next/next/no-img-element */}
                        <img
                          src={uploadedImage}
                          alt="Uploaded listing photo"
                          className="h-full w-full object-cover"
                        />
                        <span className="absolute top-2.5 left-2.5 rounded-full bg-black/80 px-2.5 py-0.5 text-[10px] font-mono text-zinc-200 border border-white/15">
                          Uploaded
                        </span>
                      </div>

                      <input
                        type="range"
                        min="5"
                        max="95"
                        value={sliderPos}
                        onChange={(e) => setSliderPos(Number(e.target.value))}
                        className="absolute inset-0 w-full h-full opacity-0 cursor-ew-resize z-20"
                        aria-label="Compare uploaded photo with original proof"
                      />
                      <div
                        className="pointer-events-none absolute top-0 bottom-0 w-7 -ml-3.5 flex items-center justify-center z-10"
                        style={{ left: `${sliderPos}%` }}
                      >
                        <div className="h-7 w-7 rounded-full bg-white text-zinc-950 flex items-center justify-center shadow-md text-[10px] font-bold">
                          ↔
                        </div>
                      </div>
                    </>
                  )}
                </div>
              </div>
              ) : (
                <div className="rounded-2xl bg-white/[0.03] border border-white/10 p-4 text-xs text-zinc-300">
                  <strong>Private Hash-Only Proof:</strong> Verified via cryptographic fingerprint (
                  {result.match.similarityPercent}% match) without storing the raw image on Sahfee
                  servers.
                </div>
              )}

              <div className="flex items-center justify-between text-xs text-zinc-400 px-1">
                <span>
                  Owner: <strong className="text-white">{result.match.proof.ownerLabel}</strong>
                </span>
                <span>
                  Item: <strong className="text-zinc-200">{result.match.proof.itemTitle}</strong>
                </span>
              </div>

              <Link
                href={`/p/${result.match.proof.proofId}`}
                className="w-full min-h-[44px] flex items-center justify-center gap-1.5 rounded-2xl bg-emerald-500 hover:bg-emerald-400 font-bold text-xs text-zinc-950 transition"
              >
                <span>Open Full Verified Proof</span>
                <ExternalLink className="w-3.5 h-3.5" />
              </Link>

              <details className="rounded-xl bg-white/[0.02] border border-white/5 overflow-hidden">
                <summary className="px-3.5 py-2.5 text-xs text-zinc-400 hover:text-white cursor-pointer select-none min-h-[44px] flex items-center justify-between">
                  <span className="flex items-center gap-1.5 font-medium">
                    <Cpu className="w-3.5 h-3.5 text-emerald-400" />
                    <span>Technical Match Details</span>
                  </span>
                  <span className="text-zinc-500">▾</span>
                </summary>
                <div className="px-3.5 pb-3 pt-2 text-xs font-mono space-y-1.5 border-t border-white/5 text-zinc-400">
                  <div className="flex justify-between">
                    <span className="text-zinc-500">Ed25519 Signature:</span>
                    <span className={result.match.signatureValid ? "text-emerald-400 font-bold" : "text-red-400"}>
                      {result.match.signatureValid ? "Valid ✓" : "Invalid"}
                    </span>
                  </div>
                  <div className="flex justify-between">
                    <span className="text-zinc-500">Match Source:</span>
                    <span className="text-zinc-200">{result.match.matchSource}</span>
                  </div>
                  <div className="flex justify-between">
                    <span className="text-zinc-500">Hamming Distance:</span>
                    <span className="text-emerald-400">{result.match.hammingDistance} / 64 bits</span>
                  </div>
                  <div className="flex justify-between">
                    <span className="text-zinc-500">pHash:</span>
                    <span className="text-zinc-300">{result.match.proof.pHashHex}</span>
                  </div>
                </div>
              </details>
            </div>
          ) : result?.verdict === "unverified" ? (
            <div className="rounded-[2rem] bg-zinc-950 border border-amber-500/30 p-5 flex flex-col gap-4">
              <div className="flex items-start gap-3">
                <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-amber-500/15 text-amber-400">
                  <AlertTriangle className="w-5 h-5" />
                </div>
                <div>
                  <p className="text-sm font-black text-white">{result.headline}</p>
                  <p className="text-xs text-zinc-400 mt-0.5 leading-relaxed">{result.summary}</p>
                </div>
              </div>

              <button
                type="button"
                onClick={handleCopyProofRequest}
                className="w-full min-h-[44px] flex items-center justify-center gap-2 rounded-xl bg-amber-500/15 hover:bg-amber-500/25 border border-amber-500/40 text-xs font-bold text-amber-200 transition cursor-pointer"
              >
                {copiedTemplate ? <Check className="w-4 h-4" /> : <Copy className="w-4 h-4" />}
                <span>
                  {copiedTemplate
                    ? "Copied Request Message!"
                    : "Copy Message Asking Seller for a 5-Sec Proof"}
                </span>
              </button>

              {result.suggestions && result.suggestions.length > 0 && (
                <div className="flex flex-wrap items-center gap-1.5 pt-1 text-xs">
                  <span className="text-zinc-500">Recent proofs:</span>
                  {result.suggestions.map((s, idx) => (
                    <button
                      key={idx}
                      type="button"
                      onClick={() => {
                        setQuery(s);
                        runSearch(s);
                      }}
                      className="px-2.5 py-1 rounded-lg bg-white/5 border border-white/10 text-[11px] text-zinc-300 hover:text-white cursor-pointer"
                    >
                      {s}
                    </button>
                  ))}
                </div>
              )}
            </div>
          ) : null}
        </div>
      </main>
    </div>
  );
}

export default function VerifyPage() {
  return (
    <Suspense
      fallback={
        <div className="min-h-screen bg-[#050508] text-zinc-100 flex items-center justify-center">
          <div className="h-8 w-8 animate-spin rounded-full border-2 border-emerald-500 border-t-transparent" />
        </div>
      }
    >
      <VerifyPageContent />
    </Suspense>
  );
}
