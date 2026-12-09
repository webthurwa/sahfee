"use client";

import React, { useState, useRef, useEffect, useCallback } from "react";
import {
  AlertTriangle,
  CameraIcon,
  Check,
  ShieldCheck,
  X,
} from "@/components/icons/Icons";
import { PassiveLivenessAnalyzer, PassiveLivenessSnapshot } from "@/utils/passiveLiveness";
import { computePHashFromCanvas } from "@/lib/phash/perceptualHash";
import { extractVisualDescriptorFromDataUrl } from "@/lib/vision/anchorMatcher";
import {
  getOwnerSecret,
  getSellerLabel,
  prepareHkdfOwnership,
  saveOwnerSecret,
} from "@/lib/session/sellerSecrets";
import type { LiveChallenge } from "@/lib/proof/types";

interface LiveChallengeModalProps {
  isOpen: boolean;
  onClose: () => void;
  proofId: string;
  itemTitle: string;
  mode: "dispute" | "counter_dispute";
  onCompleted: () => void;
}

export function LiveChallengeModal({
  isOpen,
  onClose,
  proofId,
  itemTitle,
  mode,
  onCompleted,
}: LiveChallengeModalProps) {
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const analyzerRef = useRef<PassiveLivenessAnalyzer | null>(null);
  const origInputRef = useRef<HTMLInputElement | null>(null);

  const [step, setStep] = useState<"intro" | "camera" | "submitting" | "done">("intro");
  const [challenge, setChallenge] = useState<LiveChallenge | null>(null);
  const [originalDataUrl, setOriginalDataUrl] = useState<string>("");
  const [error, setError] = useState<string>("");
  const [resultMessage, setResultMessage] = useState<string>("");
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
    if (videoRef.current) {
      videoRef.current.srcObject = null;
    }
  }, []);

  const handleClose = useCallback(() => {
    stopCamera();
    setStep("intro");
    setError("");
    setResultMessage("");
    setOriginalDataUrl("");
    onClose();
  }, [stopCamera, onClose]);

  useEffect(() => {
    if (!isOpen) {
      stopCamera();
    }
    return () => stopCamera();
  }, [isOpen, stopCamera]);

  useEffect(() => {
    if (step !== "camera") return;
    if (!analyzerRef.current) {
      analyzerRef.current = new PassiveLivenessAnalyzer();
    } else {
      analyzerRef.current.reset();
    }
    const timer = window.setInterval(() => {
      if (videoRef.current && videoRef.current.readyState >= 2 && analyzerRef.current) {
        setLiveness(analyzerRef.current.analyze(videoRef.current));
      }
    }, 500);
    return () => window.clearInterval(timer);
  }, [step]);

  if (!isOpen) return null;

  const handleStartChallenge = async () => {
    setError("");
    try {
      const res = await fetch(`/api/v1/proofs/${encodeURIComponent(proofId)}/challenge`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ purpose: mode }),
      });
      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.error || "Could not start live challenge.");
      }
      setChallenge(data.challenge);

      if (!navigator.mediaDevices?.getUserMedia) {
        throw new Error("Live camera access is required to complete a Live Challenge.");
      }

      const stream = await navigator.mediaDevices.getUserMedia({
        video: { facingMode: "environment", width: { ideal: 1280 }, height: { ideal: 720 } },
        audio: false,
      });
      streamRef.current = stream;
      setStep("camera");
      setTimeout(() => {
        if (videoRef.current) {
          videoRef.current.srcObject = stream;
          videoRef.current.play().catch(() => {});
        }
      }, 60);
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : "Could not open camera for Live Challenge.");
    }
  };

  const handleOriginalFile = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = (ev) => {
      if (typeof ev.target?.result === "string") {
        setOriginalDataUrl(ev.target.result);
      }
    };
    reader.readAsDataURL(file);
    e.target.value = "";
  };

  const handleCaptureAndSubmit = async () => {
    if (!videoRef.current || !canvasRef.current || !challenge) return;
    if (liveness.isScreenSuspected) {
      setError("Screen glare detected — aim directly at the physical item, not a screen.");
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
    setStep("submitting");
    setError("");

    try {
      if (mode === "counter_dispute") {
        const ownerSecret = getOwnerSecret(proofId);
        if (!ownerSecret) {
          throw new Error("Original owner secret not found on this device.");
        }
        const res = await fetch(
          `/api/v1/proofs/${encodeURIComponent(proofId)}/challenge/${encodeURIComponent(challenge.challengeId)}/counter`,
          {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
              ownerSecret,
              imageDataUrl: dataUrl,
              pHashHex: pHashHex || undefined,
              visualDescriptor: visualDescriptor || undefined,
              liveness: {
                score: liveness.confidenceScore,
                method: `Live Counter-Challenge (${challenge.nonceCode})`,
                screenCheckPassed: !liveness.isScreenSuspected,
                verifiedAt: new Date().toISOString(),
              },
            }),
          }
        );
        const data = await res.json();
        if (!res.ok) throw new Error(data.error || "Counter-challenge failed.");
        setResultMessage("Live physical custody confirmed! The dispute has been cleared.");
        setStep("done");
        onCompleted();
        return;
      }

      const hkdf = await prepareHkdfOwnership();
      const res = await fetch(
        `/api/v1/proofs/${encodeURIComponent(proofId)}/challenge/${encodeURIComponent(challenge.challengeId)}/submit`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            imageDataUrl: dataUrl,
            pHashHex: pHashHex || undefined,
            visualDescriptor: visualDescriptor || undefined,
            originalImageDataUrl: originalDataUrl || undefined,
            ownerLabel: getSellerLabel(),
            ownerSecretHash: hkdf?.ownerSecretHash,
            secretSalt: hkdf?.secretSalt,
            liveness: {
              score: liveness.confidenceScore,
              method: `Live Challenge (${challenge.nonceCode})`,
              screenCheckPassed: !liveness.isScreenSuspected,
              verifiedAt: new Date().toISOString(),
            },
          }),
        }
      );
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Live challenge submission failed.");

      const secret = hkdf?.ownerSecret || data.challengerOwnerSecret;
      if (data.challengerProof?.proofId && secret) {
        saveOwnerSecret(data.challengerProof.proofId, secret, hkdf?.secretSalt);
      }

      setResultMessage(
        `Proof immediately flagged as Disputed! Your live counter-proof (${data.challengerProof?.proofId}) is now active. If the original claimant cannot prove live possession within 24 hours, their proof will be permanently revoked.`
      );
      setStep("done");
      onCompleted();
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : "Could not complete Live Challenge.");
      setStep("intro");
    }
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="challenge-modal-title"
      className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/85 backdrop-blur-md"
    >
      <div className="w-full max-w-md rounded-[2rem] bg-zinc-950 border border-white/10 p-6 shadow-2xl flex flex-col gap-4 text-zinc-100 max-h-[90vh] overflow-y-auto">
        <div className="flex items-center justify-between border-b border-white/10 pb-3">
          <div className="flex items-center gap-2">
            <AlertTriangle className="w-5 h-5 text-amber-400" />
            <h3 id="challenge-modal-title" className="text-sm font-bold text-white">
              {mode === "counter_dispute"
                ? "Prove Live Custody (24h Counter-Challenge)"
                : "Challenge Ownership via Live Capture"}
            </h3>
          </div>
          <button
            type="button"
            onClick={handleClose}
            aria-label="Close live challenge"
            className="min-h-[44px] min-w-[44px] flex items-center justify-center rounded-full hover:bg-white/10 text-zinc-400 hover:text-white cursor-pointer"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <canvas ref={canvasRef} className="hidden" />
        <input
          ref={origInputRef}
          type="file"
          accept="image/*"
          className="hidden"
          onChange={handleOriginalFile}
        />

        {step === "intro" && (
          <div className="flex flex-col gap-3">
            <p className="text-xs text-zinc-300 leading-relaxed">
              {mode === "counter_dispute" ? (
                <>
                  Someone challenged your proof for <strong>{itemTitle}</strong>. Snap a 3-second
                  live camera photo of the physical item right now to clear the dispute.
                </>
              ) : (
                <>
                  Do you physically hold <strong>{itemTitle}</strong>? Capture a fresh live camera
                  photo right now to immediately flag this proof as{" "}
                  <strong className="text-amber-300">Ownership Disputed</strong> and protect buyers.
                </>
              )}
            </p>

            {mode === "dispute" && (
              <div className="rounded-xl bg-white/[0.03] border border-white/10 p-3 space-y-2">
                <p className="text-[11px] font-semibold text-zinc-300">
                  Optional Forensic Original (Boosts Dispute Strength)
                </p>
                <p className="text-[11px] text-zinc-400">
                  Attach your higher-resolution uncropped original photo if you have it.
                </p>
                <button
                  type="button"
                  onClick={() => origInputRef.current?.click()}
                  className="min-h-[44px] w-full rounded-xl bg-white/5 hover:bg-white/10 border border-white/10 text-xs font-semibold text-zinc-200 cursor-pointer"
                >
                  {originalDataUrl ? "Original Photo Attached ✓" : "Attach Original High-Res Photo"}
                </button>
              </div>
            )}

            {error && (
              <div className="rounded-xl bg-red-500/10 border border-red-500/30 p-3 text-xs text-red-200">
                {error}
              </div>
            )}

            <button
              type="button"
              onClick={handleStartChallenge}
              className="w-full min-h-[48px] inline-flex items-center justify-center gap-2 rounded-2xl bg-amber-400 hover:bg-amber-300 text-xs font-bold text-zinc-950 transition cursor-pointer"
            >
              <CameraIcon className="w-4 h-4" />
              <span>Start 3-Minute Live Challenge</span>
            </button>
          </div>
        )}

        {step === "camera" && challenge && (
          <div className="flex flex-col gap-3">
            <div className="rounded-xl bg-amber-500/10 border border-amber-500/30 p-3 space-y-1">
              <div className="flex items-center justify-between text-[11px] font-mono text-amber-300 font-bold">
                <span>NONCE: {challenge.nonceCode}</span>
                <span>3 MIN WINDOW</span>
              </div>
              <p className="text-xs text-amber-100">{challenge.promptText}</p>
            </div>

            <div className="relative aspect-[4/3] w-full rounded-2xl overflow-hidden bg-black border border-white/15">
              <video
                ref={videoRef}
                autoPlay
                playsInline
                muted
                className="h-full w-full object-cover"
              />
              {liveness.isScreenSuspected && (
                <div className="absolute bottom-2 inset-x-2 rounded-xl bg-red-950/90 border border-red-500/50 px-3 py-1.5 text-[11px] text-red-200 text-center">
                  Screen glare suspected — point at the physical item.
                </div>
              )}
            </div>

            {error && (
              <div className="rounded-xl bg-red-500/10 border border-red-500/30 p-2.5 text-xs text-red-200">
                {error}
              </div>
            )}

            <button
              type="button"
              onClick={handleCaptureAndSubmit}
              className="w-full min-h-[48px] inline-flex items-center justify-center gap-2 rounded-2xl bg-emerald-500 hover:bg-emerald-400 text-xs font-bold text-zinc-950 transition cursor-pointer"
            >
              <ShieldCheck className="w-4 h-4" />
              <span>Snap Live Challenge Photo</span>
            </button>
          </div>
        )}

        {step === "submitting" && (
          <div className="py-8 flex flex-col items-center gap-3 text-center">
            <div className="h-8 w-8 animate-spin rounded-full border-2 border-emerald-400 border-t-transparent" />
            <p className="text-xs text-zinc-300">Verifying live custody &amp; visual match...</p>
          </div>
        )}

        {step === "done" && (
          <div className="flex flex-col gap-3">
            <div className="rounded-2xl bg-emerald-500/10 border border-emerald-500/30 p-4 flex items-start gap-2.5">
              <Check className="w-5 h-5 text-emerald-400 shrink-0 mt-0.5" />
              <p className="text-xs text-emerald-200 leading-relaxed">{resultMessage}</p>
            </div>
            <button
              type="button"
              onClick={handleClose}
              className="w-full min-h-[44px] rounded-xl bg-white/10 hover:bg-white/15 text-xs font-bold text-white cursor-pointer"
            >
              Done
            </button>
          </div>
        )}
      </div>
    </div>
  );
}
