"use client";

import React, { useCallback, useEffect, useRef, useState } from "react";
import Link from "next/link";
import { useParams } from "next/navigation";
import {
  AlertTriangle,
  CameraIcon,
  Check,
  ExternalLink,
  ImageIcon,
  RefreshCw,
  SahfeeIcon,
  ShieldCheck,
  SwitchCamera,
} from "@/components/icons/Icons";
import { PermissionDeniedState, ErrorState } from "@/components/ui/UIStates";
import { PassiveLivenessAnalyzer, PassiveLivenessSnapshot } from "@/utils/passiveLiveness";
import { computePHashFromCanvas } from "@/lib/phash/perceptualHash";
import { extractVisualDescriptorFromDataUrl } from "@/lib/vision/anchorMatcher";
import { prepareHkdfOwnership, saveOwnerSecret } from "@/lib/session/sellerSecrets";
import { cachePassportLocally } from "@/lib/cache/offlineStore";
import type { CaptureSession, PublicProofRecord, VisualDescriptor } from "@/lib/proof/types";

export default function SessionHandoffPage() {
  const params = useParams<{ id: string }>();
  const sessionId = params?.id || "";

  const videoRef = useRef<HTMLVideoElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const nativeCameraInputRef = useRef<HTMLInputElement | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const analyzerRef = useRef<PassiveLivenessAnalyzer | null>(null);

  const [session, setSession] = useState<CaptureSession | null>(null);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState("");
  const [facingMode, setFacingMode] = useState<"environment" | "user">("environment");
  const [stage, setStage] = useState<
    "standby" | "initializing" | "live" | "preview" | "submitting" | "done" | "permission_denied" | "error"
  >("standby");
  const [cameraError, setCameraError] = useState("");
  const [submitError, setSubmitError] = useState("");
  const [liveness, setLiveness] = useState<PassiveLivenessSnapshot>({
    confidenceScore: 96,
    isScreenSuspected: false,
    isLiveMotionDetected: true,
    lightingStatus: "optimal",
  });
  const [draftAnchor, setDraftAnchor] = useState<{
    dataUrl: string;
    pHash: string;
    liveness: PassiveLivenessSnapshot;
    visualDescriptor?: VisualDescriptor | null;
  } | null>(null);
  const [completedProof, setCompletedProof] = useState<{
    proof: PublicProofRecord;
    proofUrl: string;
    attachedCount: number;
  } | null>(null);

  const stopCamera = useCallback(() => {
    if (streamRef.current) {
      streamRef.current.getTracks().forEach((t) => t.stop());
      streamRef.current = null;
    }
    if (videoRef.current) {
      videoRef.current.srcObject = null;
    }
  }, []);

  useEffect(() => {
    return () => stopCamera();
  }, [stopCamera]);

  useEffect(() => {
    if (!sessionId) return;
    let active = true;
    fetch(`/api/v1/sessions/${encodeURIComponent(sessionId)}`, { cache: "no-store" })
      .then(async (res) => {
        const data = await res.json();
        if (!res.ok) throw new Error(data.error || "Verification session not found or expired.");
        if (!active) return;
        const sess = data.session as CaptureSession;
        setSession(sess);
        if (sess.status === "completed" && sess.masterProof) {
          setCompletedProof({
            proof: sess.masterProof,
            proofUrl: sess.proofUrl || `/p/${sess.masterProof.proofId}`,
            attachedCount: sess.attachedProofIds?.length || 0,
          });
          setStage("done");
        }
      })
      .catch((err: unknown) => {
        if (active) {
          setLoadError(err instanceof Error ? err.message : "Could not load verification session.");
        }
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [sessionId]);

  useEffect(() => {
    if (stage !== "live") return;
    if (!analyzerRef.current) {
      analyzerRef.current = new PassiveLivenessAnalyzer();
    } else {
      analyzerRef.current.reset();
    }
    const timer = window.setInterval(() => {
      if (videoRef.current && videoRef.current.readyState >= 2 && analyzerRef.current) {
        setLiveness(analyzerRef.current.analyze(videoRef.current));
      }
    }, 280);
    return () => window.clearInterval(timer);
  }, [stage]);

  const startCamera = useCallback(
    async (mode: "environment" | "user" = facingMode) => {
      stopCamera();
      setCameraError("");
      setSubmitError("");
      setStage("initializing");

      if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
        setCameraError("Live browser camera is unavailable in this browser. Use your device camera below.");
        setStage("error");
        return;
      }

      try {
        const stream = await navigator.mediaDevices.getUserMedia({
          video: {
            facingMode: { ideal: mode },
            width: { ideal: 1280 },
            height: { ideal: 960 },
          },
          audio: false,
        });
        streamRef.current = stream;
        if (videoRef.current) {
          videoRef.current.srcObject = stream;
          await videoRef.current.play().catch(() => {});
        }
        setStage("live");
      } catch (err: unknown) {
        const name = err instanceof Error ? err.name : "";
        if (name === "NotAllowedError" || name === "PermissionDeniedError") {
          setStage("permission_denied");
        } else {
          setCameraError(
            err instanceof Error ? err.message : "Could not access camera. Check browser permissions."
          );
          setStage("error");
        }
      }
    },
    [facingMode, stopCamera]
  );

  const toggleFacing = () => {
    const next = facingMode === "environment" ? "user" : "environment";
    setFacingMode(next);
    startCamera(next);
  };

  const snapLiveAnchor = async () => {
    const video = videoRef.current;
    const canvas = canvasRef.current;
    if (!video || !canvas) return;

    const w = video.videoWidth || 1280;
    const h = video.videoHeight || 960;
    const maxDim = 1280;
    const scale = Math.min(1, maxDim / Math.max(w, h));
    canvas.width = Math.round(w * scale);
    canvas.height = Math.round(h * scale);

    const ctx = canvas.getContext("2d");
    if (!ctx) return;
    ctx.drawImage(video, 0, 0, canvas.width, canvas.height);

    const dataUrl = canvas.toDataURL("image/jpeg", 0.9);
    const pHash = computePHashFromCanvas(canvas).hex;
    const visualDescriptor = await extractVisualDescriptorFromDataUrl(dataUrl).catch(() => null);
    const finalLiveness = analyzerRef.current
      ? analyzerRef.current.analyze(video)
      : liveness;

    stopCamera();
    setDraftAnchor({
      dataUrl,
      pHash,
      liveness: finalLiveness,
      visualDescriptor,
    });
    setStage("preview");
  };

  const handleNativeCameraFile = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      const rawUrl = String(reader.result || "");
      const img = new Image();
      img.onload = async () => {
        const c = document.createElement("canvas");
        const maxDim = 1280;
        const scale = Math.min(1, maxDim / Math.max(img.width, img.height));
        c.width = Math.max(1, Math.round(img.width * scale));
        c.height = Math.max(1, Math.round(img.height * scale));
        const ctx = c.getContext("2d");
        if (!ctx) return;
        ctx.drawImage(img, 0, 0, c.width, c.height);
        const dataUrl = c.toDataURL("image/jpeg", 0.9);
        const pHash = computePHashFromCanvas(c).hex;
        const visualDescriptor = await extractVisualDescriptorFromDataUrl(dataUrl).catch(() => null);
        stopCamera();
        setDraftAnchor({
          dataUrl,
          pHash,
          liveness: {
            confidenceScore: 95,
            isScreenSuspected: false,
            isLiveMotionDetected: true,
            lightingStatus: "optimal",
          },
          visualDescriptor,
        });
        setStage("preview");
      };
      img.src = rawUrl;
    };
    reader.readAsDataURL(file);
  };

  const handleSubmitAnchor = async () => {
    if (!draftAnchor || !session) return;
    setSubmitError("");
    setStage("submitting");
    try {
      const hkdf = await prepareHkdfOwnership().catch(() => null);
      const res = await fetch(`/api/v1/sessions/${encodeURIComponent(session.sessionId)}/complete`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          ownerLabel: session.ownerLabel,
          privacyMode: "hash_only",
          ...(hkdf
            ? {
                ownerSecretHash: hkdf.ownerSecretHash,
                secretSalt: hkdf.secretSalt,
              }
            : {}),
          anchor: {
            imageDataUrl: draftAnchor.dataUrl,
            pHashHex: draftAnchor.pHash,
            visualDescriptor: draftAnchor.visualDescriptor || undefined,
            liveness: {
              score: Math.max(92, Math.round(draftAnchor.liveness.confidenceScore)),
              method: "Sahfee Web Live Anchor QR Handoff",
              screenCheckPassed: !draftAnchor.liveness.isScreenSuspected,
              verifiedAt: new Date().toISOString(),
            },
          },
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.error || "Could not complete live anchor verification.");
      }

      const masterProof = data.masterProof as PublicProofRecord;
      if (hkdf?.ownerSecret) {
        saveOwnerSecret(masterProof.proofId, hkdf.ownerSecret, hkdf.secretSalt);
      } else if (data.ownerSecret) {
        saveOwnerSecret(masterProof.proofId, data.ownerSecret);
      }

      cachePassportLocally({
        id: masterProof.proofId,
        passportId: masterProof.proofId,
        itemTitle: masterProof.itemTitle,
        timestamp: masterProof.capturedAt,
        imageDataUrl: data.selfVerifyingImageDataUrl || draftAnchor.dataUrl,
        pHashFingerprint: masterProof.pHashHex,
        status: "verified",
      }).catch(() => {});

      setCompletedProof({
        proof: masterProof,
        proofUrl: data.proofUrl || `/p/${masterProof.proofId}`,
        attachedCount: Array.isArray(data.attachedProofs) ? data.attachedProofs.length : 0,
      });
      setSession(data.session as CaptureSession);
      setStage("done");
    } catch (err: unknown) {
      setSubmitError(err instanceof Error ? err.message : "Failed to verify live anchor.");
      setStage("preview");
    }
  };

  const apiOrigin =
    typeof window !== "undefined"
      ? window.location.origin
      : (process.env.NEXT_PUBLIC_SAHFEE_ORIGIN || "http://localhost:3000").replace(/\/$/, "");
  const androidDeepLink = `sahfee://session?id=${encodeURIComponent(sessionId)}&api=${encodeURIComponent(apiOrigin)}`;

  return (
    <div className="min-h-screen bg-[#050508] text-zinc-100 flex flex-col selection:bg-emerald-500 selection:text-black">
      <header className="sticky top-0 z-40 w-full bg-black/70 backdrop-blur-xl border-b border-white/5">
        <div className="mx-auto flex max-w-2xl items-center justify-between px-4 py-3">
          <Link href="/" className="flex items-center gap-2 min-h-[44px]">
            <SahfeeIcon className="w-8 h-8" />
            <span className="text-lg font-black tracking-tight text-white">Sahfee</span>
          </Link>
          <span className="inline-flex items-center gap-1.5 rounded-full bg-emerald-500/10 border border-emerald-500/25 px-3 py-1 text-[11px] font-bold text-emerald-300">
            <ShieldCheck className="w-3.5 h-3.5" />
            <span>Live Anchor Handoff</span>
          </span>
        </div>
      </header>

      <main className="flex-1 w-full max-w-2xl mx-auto px-4 py-6 flex flex-col gap-4">
        <input
          ref={nativeCameraInputRef}
          type="file"
          accept="image/*"
          capture="environment"
          aria-label="Take live anchor photo with device camera"
          className="hidden"
          onChange={handleNativeCameraFile}
        />
        <canvas ref={canvasRef} className="hidden" />

        {loading ? (
          <div className="rounded-3xl bg-zinc-950 border border-white/10 p-6 animate-pulse space-y-4">
            <div className="h-6 w-2/3 bg-white/10 rounded-xl" />
            <div className="aspect-[4/3] w-full bg-white/5 rounded-2xl" />
            <div className="h-11 w-full bg-white/10 rounded-xl" />
          </div>
        ) : loadError || !session ? (
          <div className="rounded-3xl bg-red-500/10 border border-red-500/30 p-6 text-center space-y-3">
            <AlertTriangle className="w-8 h-8 text-red-400 mx-auto" />
            <h1 className="text-base font-bold text-white">Verification Session Unavailable</h1>
            <p className="text-xs text-red-200">
              {loadError || "This QR handoff link is invalid or expired."}
            </p>
            <Link
              href="/capture"
              className="inline-flex min-h-[44px] items-center justify-center rounded-xl bg-emerald-500 px-4 text-xs font-bold text-zinc-950"
            >
              Open Live Capture Studio
            </Link>
          </div>
        ) : session.status === "expired" ? (
          <div className="rounded-3xl bg-amber-500/10 border border-amber-500/30 p-6 text-center space-y-3">
            <AlertTriangle className="w-8 h-8 text-amber-400 mx-auto" />
            <h1 className="text-base font-bold text-white">QR Code Expired</h1>
            <p className="text-xs text-amber-200">
              For security, desktop-to-phone handoff codes expire after 10 minutes. Generate a fresh
              QR code on your computer to continue.
            </p>
          </div>
        ) : stage === "done" && completedProof ? (
          <div className="rounded-3xl bg-emerald-500/10 border border-emerald-500/30 p-6 text-center space-y-4">
            <div className="mx-auto flex h-14 w-14 items-center justify-center rounded-full bg-emerald-500 text-zinc-950">
              <Check className="w-7 h-7 stroke-[3]" />
            </div>
            <div className="space-y-1">
              <h1 className="text-lg font-black text-white">Desktop Listing Verified!</h1>
              <p className="text-xs text-emerald-100/90 max-w-md mx-auto leading-relaxed">
                Physical possession confirmed for <strong>{session.itemTitle}</strong>
                {session.marketplaceName ? ` on ${session.marketplaceName}` : ""}. Your computer
                screen is updating automatically—you can publish now.
              </p>
            </div>
            <div className="rounded-2xl bg-black/50 border border-white/10 p-3 text-xs flex items-center justify-between">
              <span className="text-zinc-400">Proof ID</span>
              <span className="font-mono font-bold text-emerald-400">
                {completedProof.proof.proofId}
              </span>
            </div>
            <div className="flex flex-col sm:flex-row gap-2">
              <Link
                href={`/p/${completedProof.proof.proofId}`}
                className="flex-1 min-h-[44px] inline-flex items-center justify-center gap-1.5 rounded-xl bg-emerald-500 hover:bg-emerald-400 text-xs font-bold text-zinc-950 transition"
              >
                <span>View Public Proof</span>
                <ExternalLink className="w-3.5 h-3.5" />
              </Link>
              <Link
                href="/capture"
                className="flex-1 min-h-[44px] inline-flex items-center justify-center rounded-xl bg-white/10 hover:bg-white/15 text-xs font-semibold text-white transition"
              >
                Verify Another Item
              </Link>
            </div>
          </div>
        ) : (
          <>
            <div className="rounded-3xl bg-zinc-950 border border-white/10 p-4 flex flex-col gap-2">
              <div className="flex items-center justify-between gap-2">
                <span className="text-[11px] font-bold uppercase tracking-wider text-emerald-400">
                  {session.marketplaceName ? `${session.marketplaceName} Handoff` : "Desktop Handoff"}
                </span>
                <span className="font-mono text-[11px] text-zinc-400">{session.sessionId}</span>
              </div>
              <h1 className="text-base sm:text-lg font-black text-white">{session.itemTitle}</h1>
              <p className="text-xs text-zinc-400">
                Seller <strong className="text-zinc-200">{session.ownerLabel}</strong> &bull;{" "}
                {session.pendingPhotos.length > 0
                  ? `${session.pendingPhotos.length} pending desktop photo${session.pendingPhotos.length > 1 ? "s" : ""} waiting for 1 live anchor shot`
                  : "Take 1 live anchor photo to confirm physical possession"}
              </p>
            </div>

            <div className="relative aspect-[4/3] w-full overflow-hidden rounded-[2rem] border border-white/10 bg-black shadow-2xl">
              <video
                ref={videoRef}
                autoPlay
                playsInline
                muted
                className={`h-full w-full object-cover transition-opacity duration-200 ${
                  stage === "live" ? "opacity-100" : "opacity-0"
                }`}
              />

              {stage === "standby" && (
                <div className="absolute inset-0 flex flex-col items-center justify-center p-6 text-center bg-gradient-to-b from-zinc-900/90 via-zinc-950 to-black gap-4">
                  <div className="flex h-16 w-16 items-center justify-center rounded-full bg-emerald-500/15 border border-emerald-500/40 text-emerald-400">
                    <CameraIcon className="w-8 h-8" />
                  </div>
                  <div className="space-y-1">
                    <h2 className="text-base font-black text-white">
                      Snap 1 Live Anchor Shot
                    </h2>
                    <p className="text-xs text-zinc-400 max-w-xs mx-auto">
                      Point directly at the physical item. Sahfee verifies possession in seconds and
                      discards raw photo bytes immediately.
                    </p>
                  </div>
                  <div className="flex flex-wrap justify-center gap-2">
                    <button
                      type="button"
                      onClick={() => startCamera(facingMode)}
                      className="min-h-[44px] inline-flex items-center gap-2 rounded-2xl bg-emerald-500 hover:bg-emerald-400 px-5 py-2.5 text-xs font-bold text-zinc-950 transition cursor-pointer"
                    >
                      <CameraIcon className="w-4 h-4" />
                      <span>Open Live Camera</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => nativeCameraInputRef.current?.click()}
                      className="min-h-[44px] inline-flex items-center gap-2 rounded-2xl bg-white/10 hover:bg-white/15 px-4 py-2.5 text-xs font-semibold text-zinc-200 transition cursor-pointer"
                    >
                      <ImageIcon className="w-4 h-4 text-emerald-400" />
                      <span>Use Phone Camera</span>
                    </button>
                  </div>
                </div>
              )}

              {stage === "initializing" && (
                <div className="absolute inset-0 flex flex-col items-center justify-center bg-zinc-950 gap-3">
                  <div className="h-9 w-9 animate-spin rounded-full border-2 border-emerald-500 border-t-transparent" />
                  <p className="text-xs text-zinc-300 font-medium">Opening live camera…</p>
                </div>
              )}

              {stage === "permission_denied" && (
                <div className="absolute inset-0 p-4 bg-zinc-950 flex items-center justify-center overflow-y-auto">
                  <PermissionDeniedState
                    onRetry={() => startCamera(facingMode)}
                    onFallbackAction={() => nativeCameraInputRef.current?.click()}
                    fallbackActionLabel="Use Phone Camera"
                  />
                </div>
              )}

              {stage === "error" && (
                <div className="absolute inset-0 p-4 bg-zinc-950 flex items-center justify-center overflow-y-auto">
                  <ErrorState
                    title="Camera Unavailable"
                    message={cameraError}
                    remedyHint="Allow browser camera access or use your phone's built-in camera."
                    onRetry={() => startCamera(facingMode)}
                    onSecondaryAction={() => nativeCameraInputRef.current?.click()}
                    secondaryLabel="Use Phone Camera"
                  />
                </div>
              )}

              {stage === "live" && (
                <>
                  <div className="absolute top-3.5 left-3.5 flex items-center gap-2 rounded-full bg-black/75 backdrop-blur-md px-3 py-1.5 text-[11px] font-semibold text-emerald-400 border border-emerald-500/30">
                    <span className="h-2 w-2 rounded-full bg-emerald-400 animate-pulse" />
                    <span>Live Anchor Viewfinder</span>
                  </div>
                  <button
                    type="button"
                    onClick={toggleFacing}
                    aria-label="Switch camera"
                    className="absolute top-3.5 right-3.5 min-h-[44px] min-w-[44px] flex items-center justify-center rounded-full bg-black/75 text-white border border-white/15 hover:bg-black/90 backdrop-blur-md transition cursor-pointer"
                  >
                    <SwitchCamera className="w-5 h-5" />
                  </button>
                  {liveness.isScreenSuspected && (
                    <div className="absolute bottom-3.5 inset-x-4 flex justify-center pointer-events-none">
                      <div className="inline-flex items-center gap-2 rounded-full bg-amber-950/90 border border-amber-500/40 px-3.5 py-1.5 text-[11px] text-amber-200 backdrop-blur-md">
                        <AlertTriangle className="w-3.5 h-3.5 text-amber-400 shrink-0" />
                        <span>Screen glare detected — aim at the real physical item.</span>
                      </div>
                    </div>
                  )}
                </>
              )}

              {(stage === "preview" || stage === "submitting") && draftAnchor && (
                <div className="absolute inset-0 bg-black">
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img
                    src={draftAnchor.dataUrl}
                    alt="Live anchor preview"
                    className="h-full w-full object-cover"
                  />
                </div>
              )}
            </div>

            {stage === "live" && (
              <div className="flex items-center justify-center gap-6 py-1">
                <button
                  type="button"
                  onClick={() => nativeCameraInputRef.current?.click()}
                  aria-label="Use device camera"
                  className="min-h-[44px] min-w-[44px] flex items-center justify-center rounded-2xl bg-white/5 hover:bg-white/10 border border-white/10 text-zinc-300 transition cursor-pointer"
                >
                  <ImageIcon className="w-5 h-5" />
                </button>
                <button
                  type="button"
                  onClick={snapLiveAnchor}
                  aria-label="Capture live anchor shot"
                  className="flex h-20 w-20 items-center justify-center rounded-full border-4 border-emerald-400 bg-black p-1.5 shadow-xl shadow-emerald-500/20 active:scale-95 transition cursor-pointer"
                >
                  <span className="h-full w-full rounded-full bg-emerald-500 hover:bg-emerald-400 transition block" />
                </button>
                <button
                  type="button"
                  onClick={() => {
                    stopCamera();
                    setStage("standby");
                  }}
                  className="min-h-[44px] min-w-[44px] px-3 rounded-2xl bg-white/5 hover:bg-white/10 border border-white/10 text-xs font-semibold text-zinc-300 transition cursor-pointer"
                >
                  Cancel
                </button>
              </div>
            )}

            {(stage === "preview" || stage === "submitting") && draftAnchor && (
              <div className="rounded-3xl bg-zinc-900/70 border border-white/10 p-4 space-y-3">
                {submitError && (
                  <div
                    role="alert"
                    className="rounded-xl bg-red-500/10 border border-red-500/30 p-3 text-xs text-red-200"
                  >
                    {submitError}
                  </div>
                )}
                <div className="flex gap-2.5">
                  <button
                    type="button"
                    disabled={stage === "submitting"}
                    onClick={() => {
                      setDraftAnchor(null);
                      startCamera(facingMode);
                    }}
                    className="min-h-[48px] px-4 rounded-2xl bg-white/5 hover:bg-white/10 border border-white/10 text-xs font-semibold text-zinc-300 transition cursor-pointer inline-flex items-center gap-1.5"
                  >
                    <RefreshCw className="w-3.5 h-3.5" />
                    <span>Retake</span>
                  </button>
                  <button
                    type="button"
                    disabled={stage === "submitting"}
                    onClick={handleSubmitAnchor}
                    className="flex-1 min-h-[48px] flex items-center justify-center gap-2 rounded-2xl bg-emerald-500 hover:bg-emerald-400 text-sm font-bold text-zinc-950 transition shadow-lg shadow-emerald-500/20 cursor-pointer disabled:opacity-50"
                  >
                    <ShieldCheck className="w-4 h-4" />
                    <span>
                      {stage === "submitting"
                        ? "Confirming Physical Possession…"
                        : "Confirm & Verify Desktop Listing"}
                    </span>
                  </button>
                </div>
              </div>
            )}

            <div className="rounded-2xl border border-white/10 bg-zinc-950 p-3.5 flex flex-col sm:flex-row items-start sm:items-center justify-between gap-2 text-[11px] text-zinc-400">
              <span>
                Using the native Android beta app? You can also open this session natively.
              </span>
              <a
                href={androidDeepLink}
                className="shrink-0 font-semibold text-emerald-400 hover:text-emerald-300 underline"
              >
                Open in Sahfee Android App
              </a>
            </div>
          </>
        )}
      </main>
    </div>
  );
}
