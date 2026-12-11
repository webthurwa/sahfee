"use client";

import React, { useEffect, useState, useRef, useCallback } from "react";
import Link from "next/link";
import { useParams } from "next/navigation";
import {
  AlertTriangle,
  CameraIcon,
  Check,
  Copy,
  ExternalLink,
  SahfeeIcon,
  ShieldCheck,
} from "@/components/icons/Icons";
import { PassiveLivenessAnalyzer, PassiveLivenessSnapshot } from "@/utils/passiveLiveness";
import { computePHashFromCanvas } from "@/lib/phash/perceptualHash";
import { extractVisualDescriptorFromDataUrl } from "@/lib/vision/anchorMatcher";
import type { AgentInvite, AuthorizedAgent, PublicProofRecord } from "@/lib/proof/types";

interface AgentPortalPayload {
  invite: AgentInvite;
  agent: AuthorizedAgent;
  masterProof: PublicProofRecord;
  masterGallery: PublicProofRecord[];
  agentPhotos: PublicProofRecord[];
  isActive: boolean;
}

export default function AgentPortalPage() {
  const params = useParams<{ token: string }>();
  const token = params?.token || "";

  const videoRef = useRef<HTMLVideoElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const analyzerRef = useRef<PassiveLivenessAnalyzer | null>(null);

  const [data, setData] = useState<AgentPortalPayload | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [copied, setCopied] = useState(false);

  // Agent live photo capture state
  const [cameraOpen, setCameraOpen] = useState(false);
  const [caption, setCaption] = useState("");
  const [uploading, setUploading] = useState(false);
  const [uploadSuccess, setUploadSuccess] = useState("");
  const [liveness, setLiveness] = useState<PassiveLivenessSnapshot>({
    confidenceScore: 96,
    isScreenSuspected: false,
    isLiveMotionDetected: true,
    lightingStatus: "optimal",
  });

  const stopCamera = useCallback(() => {
    if (streamRef.current) {
      streamRef.current.getTracks().forEach((t) => t.stop());
      streamRef.current = null;
    }
  }, []);

  const loadPortal = useCallback(async () => {
    if (!token) return;
    setError("");
    try {
      const res = await fetch(`/api/v1/agents/${encodeURIComponent(token)}`, {
        cache: "no-store",
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error || "Agent authorization link is invalid or revoked.");
      setData(json as AgentPortalPayload);
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : "Could not load agent portal.");
    } finally {
      setLoading(false);
    }
  }, [token]);

  useEffect(() => {
    let active = true;
    if (!token) return () => stopCamera();
    fetch(`/api/v1/agents/${encodeURIComponent(token)}`, { cache: "no-store" })
      .then(async (res) => {
        const json = await res.json();
        if (!res.ok) throw new Error(json.error || "Agent authorization link is invalid or revoked.");
        if (active) setData(json as AgentPortalPayload);
      })
      .catch((err: unknown) => {
        if (active) {
          setError(err instanceof Error ? err.message : "Could not load agent portal.");
        }
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
      stopCamera();
    };
  }, [token, stopCamera]);

  useEffect(() => {
    if (!cameraOpen) return;
    if (!analyzerRef.current) analyzerRef.current = new PassiveLivenessAnalyzer();
    else analyzerRef.current.reset();
    const timer = window.setInterval(() => {
      if (videoRef.current && videoRef.current.readyState >= 2 && analyzerRef.current) {
        setLiveness(analyzerRef.current.analyze(videoRef.current));
      }
    }, 500);
    return () => window.clearInterval(timer);
  }, [cameraOpen]);

  const openLiveCamera = async () => {
    setError("");
    setUploadSuccess("");
    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        video: { facingMode: "environment", width: { ideal: 1280 }, height: { ideal: 720 } },
        audio: false,
      });
      streamRef.current = stream;
      setCameraOpen(true);
      setTimeout(() => {
        if (videoRef.current) {
          videoRef.current.srcObject = stream;
          videoRef.current.play().catch(() => {});
        }
      }, 60);
    } catch {
      setError("Camera permission denied. Allow camera access to attach a live broker photo.");
    }
  };

  const snapAndAttach = async () => {
    if (!videoRef.current || !canvasRef.current) return;
    if (liveness.isScreenSuspected) {
      setError("Screen glare detected — aim directly at the physical item.");
      return;
    }
    const video = videoRef.current;
    const canvas = canvasRef.current;
    canvas.width = video.videoWidth || 1280;
    canvas.height = video.videoHeight || 720;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;

    ctx.drawImage(video, 0, 0, canvas.width, canvas.height);
    const dataUrl = canvas.toDataURL("image/jpeg", 0.92);
    let pHashHex = "";
    try {
      pHashHex = computePHashFromCanvas(canvas).hex;
    } catch {
      pHashHex = "";
    }
    const visualDescriptor = await extractVisualDescriptorFromDataUrl(dataUrl);
    stopCamera();
    setCameraOpen(false);
    setUploading(true);
    setError("");

    try {
      const res = await fetch(`/api/v1/agents/${encodeURIComponent(token)}/photos`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          imageDataUrl: dataUrl,
          pHashHex: pHashHex || undefined,
          visualDescriptor: visualDescriptor || undefined,
          caption: caption.trim() || undefined,
          liveness: {
            score: liveness.confidenceScore,
            method: "Authorized Agent Live Capture",
            screenCheckPassed: !liveness.isScreenSuspected,
            verifiedAt: new Date().toISOString(),
          },
        }),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error || "Could not attach live photo.");
      setCaption("");
      setUploadSuccess(`Live broker photo attached (${json.proof?.proofId})!`);
      await loadPortal();
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : "Failed to attach photo.");
    } finally {
      setUploading(false);
    }
  };

  return (
    <div className="min-h-screen bg-[#050508] text-zinc-100 flex flex-col">
      <header className="sticky top-0 z-40 w-full bg-black/70 backdrop-blur-xl border-b border-white/5">
        <div className="mx-auto flex max-w-2xl items-center justify-between px-4 py-3">
          <Link href="/" className="flex items-center gap-2 min-h-[44px]">
            <SahfeeIcon className="w-8 h-8" />
            <span className="text-lg font-black tracking-tight text-white">Sahfee</span>
          </Link>
          <span className="rounded-full bg-emerald-500/15 border border-emerald-500/30 px-3 py-1 text-[11px] font-bold text-emerald-300">
            Authorized Agent Portal
          </span>
        </div>
      </header>

      <main className="flex-1 max-w-2xl w-full mx-auto px-4 py-6 flex flex-col gap-4">
        <canvas ref={canvasRef} className="hidden" />

        {loading ? (
          <div className="rounded-3xl bg-zinc-950 border border-white/10 p-6 animate-pulse space-y-4">
            <div className="h-6 w-2/3 bg-white/10 rounded-xl" />
            <div className="aspect-[4/3] w-full bg-white/5 rounded-2xl" />
            <div className="h-10 w-full bg-white/10 rounded-xl" />
          </div>
        ) : !data ? (
          <div className="rounded-3xl bg-red-500/10 border border-red-500/30 p-6 text-center space-y-3">
            <AlertTriangle className="w-8 h-8 text-red-400 mx-auto" />
            <h1 className="text-base font-bold text-white">Agent Link Unavailable</h1>
            <p className="text-xs text-red-200">{error || "This link is invalid or revoked."}</p>
            <Link
              href="/"
              className="inline-flex min-h-[44px] items-center justify-center rounded-xl bg-white/10 px-4 text-xs font-bold text-white"
            >
              Return to Sahfee
            </Link>
          </div>
        ) : (
          <>
            <div
              className={`rounded-2xl p-4 border flex items-center gap-3 ${
                data.isActive
                  ? "bg-emerald-500/10 border-emerald-500/30"
                  : "bg-red-500/15 border-red-500/40"
              }`}
            >
              {data.isActive ? (
                <ShieldCheck className="w-6 h-6 text-emerald-400 shrink-0" />
              ) : (
                <AlertTriangle className="w-6 h-6 text-red-400 shrink-0" />
              )}
              <div>
                <p className="text-sm font-black text-white">
                  {data.isActive
                    ? `Authorized Agent: ${data.agent.agentLabel}`
                    : `Listing Closed (${data.agent.status.replace(/_/g, " ")})`}
                </p>
                <p className="text-xs text-zinc-300 mt-0.5">
                  On behalf of Owner <strong>{data.masterProof.ownerLabel}</strong> &bull; Valid
                  until {new Date(data.agent.expiresAt).toLocaleDateString()}
                </p>
              </div>
            </div>

            <div className="rounded-3xl bg-zinc-950 border border-white/10 p-5 flex flex-col gap-4">
              <div className="flex items-start justify-between gap-2">
                <div>
                  <h1 className="text-lg font-black text-white">{data.masterProof.itemTitle}</h1>
                  <p className="text-xs text-zinc-400">
                    Master Proof: <span className="font-mono">{data.masterProof.proofId}</span>
                  </p>
                </div>
                <Link
                  href={`/p/${data.masterProof.proofId}`}
                  className="min-h-[44px] inline-flex items-center gap-1 rounded-xl bg-white/5 hover:bg-white/10 border border-white/10 px-3 text-xs font-semibold text-zinc-200"
                >
                  <span>Master Proof</span>
                  <ExternalLink className="w-3.5 h-3.5" />
                </Link>
              </div>

              {data.masterProof.imageUrl && (
                <div className="aspect-[4/3] w-full overflow-hidden rounded-2xl bg-black border border-white/10">
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img
                    src={data.masterProof.imageUrl}
                    alt={data.masterProof.itemTitle}
                    className="h-full w-full object-cover"
                  />
                </div>
              )}

              <button
                type="button"
                onClick={() => {
                  const url = `${window.location.origin}/p/${data.masterProof.proofId}`;
                  navigator.clipboard.writeText(url);
                  setCopied(true);
                  setTimeout(() => setCopied(false), 2000);
                }}
                className="w-full min-h-[44px] inline-flex items-center justify-center gap-2 rounded-xl bg-white/10 hover:bg-white/15 text-xs font-bold text-white cursor-pointer"
              >
                {copied ? <Check className="w-4 h-4 text-emerald-400" /> : <Copy className="w-4 h-4" />}
                <span>
                  {copied ? "Buyer Verification Link Copied!" : "Copy Master Verification Link for Buyers"}
                </span>
              </button>

              {data.isActive && data.agent.canAttachOwnPhotos && (
                <div className="rounded-2xl bg-white/[0.03] border border-white/10 p-4 space-y-3">
                  <h2 className="text-xs font-bold text-white">
                    Attach Your Own Live Photos (Linked to Master Proof)
                  </h2>
                  <p className="text-[11px] text-zinc-400">
                    Any live photo you snap here automatically displays your Authorized Agent badge
                    and closes automatically when the owner completes a sale.
                  </p>

                  {!cameraOpen ? (
                    <div className="space-y-2">
                      <input
                        type="text"
                        value={caption}
                        onChange={(e) => setCaption(e.target.value)}
                        placeholder="Optional angle label (e.g. Rear view, Dashboard)"
                        className="w-full min-h-[44px] rounded-xl bg-zinc-900 px-3 text-xs text-white placeholder-zinc-500 border border-white/10"
                      />
                      <button
                        type="button"
                        disabled={uploading}
                        onClick={openLiveCamera}
                        className="w-full min-h-[48px] inline-flex items-center justify-center gap-2 rounded-xl bg-emerald-500 hover:bg-emerald-400 text-xs font-bold text-zinc-950 cursor-pointer disabled:opacity-50"
                      >
                        <CameraIcon className="w-4 h-4" />
                        <span>{uploading ? "Attaching Live Photo..." : "Snap Live Agent Photo"}</span>
                      </button>
                    </div>
                  ) : (
                    <div className="space-y-3">
                      <div className="relative aspect-[4/3] rounded-2xl overflow-hidden bg-black border border-white/15">
                        <video
                          ref={videoRef}
                          autoPlay
                          playsInline
                          muted
                          className="h-full w-full object-cover"
                        />
                      </div>
                      <div className="flex gap-2">
                        <button
                          type="button"
                          onClick={() => {
                            stopCamera();
                            setCameraOpen(false);
                          }}
                          className="min-h-[44px] px-4 rounded-xl bg-white/10 text-xs font-semibold text-zinc-200 cursor-pointer"
                        >
                          Cancel
                        </button>
                        <button
                          type="button"
                          onClick={snapAndAttach}
                          className="flex-1 min-h-[44px] rounded-xl bg-emerald-500 hover:bg-emerald-400 text-xs font-bold text-zinc-950 cursor-pointer"
                        >
                          Capture &amp; Link to Master Proof
                        </button>
                      </div>
                    </div>
                  )}

                  {uploadSuccess && (
                    <p className="text-xs text-emerald-300 bg-emerald-500/10 border border-emerald-500/30 rounded-xl p-2.5">
                      {uploadSuccess}
                    </p>
                  )}
                  {error && (
                    <p className="text-xs text-red-300 bg-red-500/10 border border-red-500/30 rounded-xl p-2.5">
                      {error}
                    </p>
                  )}
                </div>
              )}

              {data.agentPhotos.length > 0 && (
                <div className="space-y-2">
                  <p className="text-xs font-bold text-zinc-300">
                    Your Attached Live Photos ({data.agentPhotos.length})
                  </p>
                  <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
                    {data.agentPhotos.map((p) => (
                      <Link
                        key={p.proofId}
                        href={`/p/${p.proofId}`}
                        className="rounded-xl overflow-hidden border border-white/10 bg-black block"
                      >
                        {p.imageUrl ? (
                          // eslint-disable-next-line @next/next/no-img-element
                          <img
                            src={p.imageUrl}
                            alt={p.itemTitle}
                            className="aspect-[4/3] w-full object-cover"
                          />
                        ) : (
                          <div className="aspect-[4/3] flex items-center justify-center text-[11px] text-zinc-400 p-2 text-center">
                            Private Hash-Only Photo
                          </div>
                        )}
                      </Link>
                    ))}
                  </div>
                </div>
              )}
            </div>
          </>
        )}
      </main>
    </div>
  );
}
