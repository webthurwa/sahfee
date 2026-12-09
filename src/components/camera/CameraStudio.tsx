"use client";

import React, { useState, useRef, useEffect, useCallback } from "react";
import Link from "next/link";
import {
  CameraIcon,
  SwitchCamera,
  RefreshCw,
  QrCode,
  Copy,
  Check,
  ShieldCheck,
  Zap,
  ImageIcon,
  Trash2,
  Share2,
  Download,
  AlertTriangle,
  ExternalLink,
} from "@/components/icons/Icons";
import { PermissionDeniedState, ErrorState } from "@/components/ui/UIStates";
import { PassportList, ItemPassport } from "@/components/passports/PassportList";
import { TransferModal } from "@/components/transfer/TransferModal";
import { PassiveLivenessAnalyzer, PassiveLivenessSnapshot } from "@/utils/passiveLiveness";
import { computePHashFromCanvas } from "@/lib/phash/perceptualHash";
import { cachePassportLocally, deleteCachedPassportLocally } from "@/lib/cache/offlineStore";
import { exportPhotoToDevice } from "@/utils/photoExport";
import {
  getDefaultPrivacyMode,
  getOwnerSecret,
  getSellerLabel,
  prepareHkdfOwnership,
  removeOwnerSecret,
  saveOwnerSecret,
} from "@/lib/session/sellerSecrets";
import {
  evaluateVisualAnchorMatch,
  extractVisualDescriptorFromDataUrl,
} from "@/lib/vision/anchorMatcher";
import type { PrivacyMode, VisualDescriptor } from "@/lib/proof/types";

export interface CapturedItem {
  id: string;
  timestamp: string;
  imageDataUrl: string;
  itemTitle: string;
  passportHash: string;
  pHashFingerprint: string;
  status: "verified" | "transferred" | "reported_stolen" | "disputed" | "revoked_by_challenge";
  privacyMode?: PrivacyMode;
  attachedImages?: Array<{ proofId: string; dataUrl: string; role: string }>;
  livenessAttestation?: {
    challengeType: string;
    confidenceScore: number;
    moireStatus: string;
    tremorStatus: string;
    verifiedAt: string;
  };
}

interface CameraStudioProps {
  passports: ItemPassport[];
  onSavedPassport: (item: CapturedItem) => void;
  onDeletePassport?: (id: string) => void;
  onStatusChange?: (id: string, status: ItemPassport["status"]) => void;
}

async function renderOptionalCornerBadge(sourceDataUrl: string): Promise<string> {
  return new Promise((resolve) => {
    const img = new Image();
    img.onload = () => {
      const c = document.createElement("canvas");
      c.width = img.width || 1280;
      c.height = img.height || 720;
      const ctx = c.getContext("2d");
      if (!ctx) {
        resolve(sourceDataUrl);
        return;
      }
      ctx.drawImage(img, 0, 0, c.width, c.height);

      const margin = Math.max(20, Math.floor(c.width * 0.03));
      const pillHeight = Math.max(32, Math.floor(c.height * 0.05));
      const pillWidth = Math.max(164, Math.floor(c.width * 0.24));
      const pillX = c.width - pillWidth - margin;
      const pillY = c.height - pillHeight - margin;
      const radius = pillHeight / 2;

      ctx.save();
      ctx.fillStyle = "rgba(9, 9, 11, 0.78)";
      ctx.strokeStyle = "rgba(16, 185, 129, 0.4)";
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      ctx.roundRect(pillX, pillY, pillWidth, pillHeight, radius);
      ctx.fill();
      ctx.stroke();

      const dotX = pillX + radius;
      const dotY = pillY + pillHeight / 2;
      ctx.fillStyle = "#10b981";
      ctx.beginPath();
      ctx.arc(dotX, dotY, 4, 0, Math.PI * 2);
      ctx.fill();

      ctx.fillStyle = "#ffffff";
      const fontSize = Math.max(12, Math.floor(pillHeight * 0.38));
      ctx.font = `700 ${fontSize}px -apple-system, BlinkMacSystemFont, sans-serif`;
      ctx.textBaseline = "middle";
      ctx.fillText("Sahfee Verified", dotX + 10, dotY);
      ctx.restore();

      resolve(c.toDataURL("image/jpeg", 0.92));
    };
    img.onerror = () => resolve(sourceDataUrl);
    img.src = sourceDataUrl;
  });
}

export function CameraStudio({
  passports,
  onSavedPassport,
  onDeletePassport,
  onStatusChange,
}: CameraStudioProps) {
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const nativeCameraInputRef = useRef<HTMLInputElement | null>(null);
  const galleryInputRef = useRef<HTMLInputElement | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const analyzerRef = useRef<PassiveLivenessAnalyzer | null>(null);

  const [activeTab, setActiveTab] = useState<"capture" | "vault">("capture");
  const [stage, setStage] = useState<
    "standby" | "initializing" | "live" | "preview" | "ready" | "permission_denied" | "error"
  >("standby");

  const [facingMode, setFacingMode] = useState<"environment" | "user">("environment");
  const [torchOn, setTorchOn] = useState<boolean>(false);
  const [errorMessage, setErrorMessage] = useState<string>("");
  const [submitError, setSubmitError] = useState<string>("");
  const [isSigning, setIsSigning] = useState<boolean>(false);

  const [draftPhoto, setDraftPhoto] = useState<{
    dataUrl: string;
    pHash: string;
    liveness: PassiveLivenessSnapshot;
    source: "live_camera" | "native_camera";
    visualDescriptor?: VisualDescriptor | null;
  } | null>(null);
  const [galleryQueue, setGalleryQueue] = useState<
    Array<{
      id: string;
      dataUrl: string;
      pHash: string;
      visualDescriptor?: VisualDescriptor | null;
    }>
  >([]);
  const [privacyMode, setPrivacyMode] = useState<PrivacyMode>(() => getDefaultPrivacyMode());
  const [itemTitle, setItemTitle] = useState<string>("");
  const [includeCornerBadge, setIncludeCornerBadge] = useState<boolean>(false);

  const [verifiedItem, setVerifiedItem] = useState<CapturedItem | null>(null);
  const [copiedLink, setCopiedLink] = useState<boolean>(false);
  const [isExporting, setIsExporting] = useState<boolean>(false);
  const [exported, setExported] = useState<boolean>(false);
  const [isSaveFallbackOpen, setIsSaveFallbackOpen] = useState<boolean>(false);
  const [isTransferOpen, setIsTransferOpen] = useState<boolean>(false);

  const [liveness, setLiveness] = useState<PassiveLivenessSnapshot>({
    confidenceScore: 98.5,
    isScreenSuspected: false,
    isLiveMotionDetected: true,
    lightingStatus: "optimal",
  });

  const stopCamera = useCallback(() => {
    if (streamRef.current) {
      streamRef.current.getTracks().forEach((track) => track.stop());
      streamRef.current = null;
    }
    if (videoRef.current) {
      videoRef.current.srcObject = null;
    }
    setTorchOn(false);
  }, []);

  useEffect(() => () => stopCamera(), [stopCamera]);

  const startCamera = useCallback(
    async (mode: "environment" | "user") => {
      stopCamera();
      setStage("initializing");
      setErrorMessage("");
      setSubmitError("");

      try {
        if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
          const isInsecure = typeof window !== "undefined" && !window.isSecureContext;
          throw new Error(
            isInsecure
              ? "Live camera streaming requires HTTPS. You can still snap directly with your device camera below."
              : "Live camera API is unavailable in this browser. Tap below to use your device camera."
          );
        }

        let stream: MediaStream;
        try {
          stream = await navigator.mediaDevices.getUserMedia({
            video: { facingMode: { ideal: mode }, width: { ideal: 1280 }, height: { ideal: 720 } },
            audio: false,
          });
        } catch {
          stream = await navigator.mediaDevices.getUserMedia({
            video: { facingMode: mode },
            audio: false,
          }).catch(() => navigator.mediaDevices.getUserMedia({ video: true, audio: false }));
        }

        streamRef.current = stream;

        if (videoRef.current) {
          const video = videoRef.current;
          video.srcObject = stream;
          video.setAttribute("playsinline", "true");
          video.setAttribute("webkit-playsinline", "true");
          video.muted = true;

          await new Promise<void>((resolve) => {
            if (video.readyState >= 1) return resolve();
            const onMeta = () => {
              video.removeEventListener("loadedmetadata", onMeta);
              resolve();
            };
            video.addEventListener("loadedmetadata", onMeta);
            setTimeout(resolve, 800);
          });

          await video.play().catch(() => {});
        }

        analyzerRef.current?.reset();
        setStage("live");
      } catch (err: unknown) {
        const error = err as { name?: string; message?: string };
        if (error?.name === "AbortError") return;
        if (error?.name === "NotAllowedError" || error?.name === "PermissionDeniedError") {
          setStage("permission_denied");
        } else {
          setStage("error");
          setErrorMessage(
            error?.message || "Could not connect to camera. Check browser camera permissions."
          );
        }
      }
    },
    [stopCamera]
  );

  // Passive background liveness loop (never interrupts or forces tilt gestures)
  useEffect(() => {
    if (stage !== "live") return;
    if (!analyzerRef.current) {
      analyzerRef.current = new PassiveLivenessAnalyzer();
    }

    let frameId = 0;
    let lastSample = 0;

    const tick = (ts: number) => {
      if (ts - lastSample > 140 && videoRef.current && videoRef.current.readyState >= 2) {
        lastSample = ts;
        setLiveness(analyzerRef.current!.analyze(videoRef.current));
      }
      frameId = requestAnimationFrame(tick);
    };

    frameId = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(frameId);
  }, [stage]);

  const toggleFacing = () => {
    const next = facingMode === "environment" ? "user" : "environment";
    setFacingMode(next);
    startCamera(next);
  };

  const toggleTorch = async () => {
    const track = streamRef.current?.getVideoTracks()[0];
    if (!track || !("applyConstraints" in track)) return;
    try {
      const next = !torchOn;
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      await (track as any).applyConstraints({ advanced: [{ torch: next }] });
      setTorchOn(next);
    } catch {
      // torch unsupported on this lens
    }
  };

  const snapLivePhoto = async () => {
    if (!videoRef.current || !canvasRef.current) return;
    const video = videoRef.current;
    const canvas = canvasRef.current;
    canvas.width = video.videoWidth || 1280;
    canvas.height = video.videoHeight || 720;

    const ctx = canvas.getContext("2d");
    if (!ctx) return;

    ctx.drawImage(video, 0, 0, canvas.width, canvas.height);

    let pHash = "";
    try {
      pHash = computePHashFromCanvas(canvas).hex;
    } catch {
      pHash = "";
    }

    const cleanDataUrl = canvas.toDataURL("image/jpeg", 0.92);
    const visualDescriptor = await extractVisualDescriptorFromDataUrl(cleanDataUrl);
    stopCamera();
    setDraftPhoto({
      dataUrl: cleanDataUrl,
      pHash,
      liveness,
      source: "live_camera",
      visualDescriptor,
    });
    setSubmitError("");
    setStage("preview");
  };

  const handleGalleryMultiSelect = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const files = Array.from(e.target.files || []).filter((f) => f.type.startsWith("image/"));
    e.target.value = "";
    if (files.length === 0) return;

    const limited = files.slice(0, 8);
    const processed: Array<{
      id: string;
      dataUrl: string;
      pHash: string;
      visualDescriptor?: VisualDescriptor | null;
    }> = [];

    for (let i = 0; i < limited.length; i++) {
      const file = limited[i];
      const item = await new Promise<{
        id: string;
        dataUrl: string;
        pHash: string;
        visualDescriptor?: VisualDescriptor | null;
      } | null>((resolve) => {
        const reader = new FileReader();
        reader.onload = (ev) => {
          const rawUrl = ev.target?.result as string;
          const img = new Image();
          img.onload = async () => {
            const c = document.createElement("canvas");
            const maxDim = 1600;
            const scale = Math.min(1, maxDim / Math.max(img.width || 1280, img.height || 720));
            c.width = Math.round((img.width || 1280) * scale);
            c.height = Math.round((img.height || 720) * scale);
            const ctx = c.getContext("2d");
            if (!ctx) {
              resolve(null);
              return;
            }
            ctx.drawImage(img, 0, 0, c.width, c.height);
            let pHash = "";
            try {
              pHash = computePHashFromCanvas(c).hex;
            } catch {
              pHash = "";
            }
            const dataUrl = c.toDataURL("image/jpeg", 0.9);
            const visualDescriptor = await extractVisualDescriptorFromDataUrl(dataUrl);
            resolve({ id: `gal_${Date.now()}_${i}`, dataUrl, pHash, visualDescriptor });
          };
          img.onerror = () => resolve(null);
          img.src = rawUrl;
        };
        reader.onerror = () => resolve(null);
        reader.readAsDataURL(file);
      });
      if (item) processed.push(item);
    }

    if (processed.length > 0) {
      setGalleryQueue(processed);
      setSubmitError("");
      // Immediately open the live viewfinder to capture the mandatory 1 Live Anchor Shot
      startCamera(facingMode);
    }
  };

  const handleNativeCameraFile = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;

    const reader = new FileReader();
    reader.onload = (ev) => {
      const rawUrl = ev.target?.result as string;
      const img = new Image();
      img.onload = () => {
        const canvas = canvasRef.current || document.createElement("canvas");
        const maxDim = 1600;
        const scale = Math.min(1, maxDim / Math.max(img.width || 1280, img.height || 720));
        canvas.width = Math.round((img.width || 1280) * scale);
        canvas.height = Math.round((img.height || 720) * scale);
        const ctx = canvas.getContext("2d");
        if (!ctx) return;
        ctx.drawImage(img, 0, 0, canvas.width, canvas.height);

        let pHash = "";
        try {
          pHash = computePHashFromCanvas(canvas).hex;
        } catch {
          pHash = "";
        }

        const dataUrl = canvas.toDataURL("image/jpeg", 0.92);
        extractVisualDescriptorFromDataUrl(dataUrl).then((visualDescriptor) => {
          stopCamera();
          setDraftPhoto({
            dataUrl,
            pHash,
            liveness: {
              confidenceScore: 92,
              isScreenSuspected: false,
              isLiveMotionDetected: true,
              lightingStatus: "optimal",
            },
            source: "native_camera",
            visualDescriptor,
          });
          setSubmitError("");
          setStage("preview");
        });
      };
      img.src = rawUrl;
    };
    reader.readAsDataURL(file);
    e.target.value = "";
  };

  const handleExportPhoto = async (target?: CapturedItem) => {
    const item = target || verifiedItem;
    if (!item) return;

    setIsExporting(true);
    try {
      const exportUrl = includeCornerBadge
        ? await renderOptionalCornerBadge(item.imageDataUrl)
        : item.imageDataUrl;

      const res = await exportPhotoToDevice(exportUrl, {
        filename: `sahfee-${item.id}.jpg`,
        title: item.itemTitle,
        text: `Verified live photo on Sahfee: ${window.location.origin}/p/${item.id}`,
        onFallbackNeeded: () => setIsSaveFallbackOpen(true),
      });

      if (res.success) {
        setExported(true);
        setTimeout(() => setExported(false), 2500);
      } else if (res.method === "fallback_needed") {
        setIsSaveFallbackOpen(true);
      }
    } finally {
      setIsExporting(false);
    }
  };

  const handleSignAndSave = async () => {
    if (!draftPhoto || isSigning) return;
    setIsSigning(true);
    setSubmitError("");

    const resolvedTitle = itemTitle.trim() || "Verified Item";

    try {
      const hkdf = await prepareHkdfOwnership();

      if (galleryQueue.length > 0) {
        // Pillar 1: Gallery Multi-Select + 1 Live Anchor Shot
        const res = await fetch("/api/v1/proofs/batch", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            itemTitle: resolvedTitle,
            ownerLabel: getSellerLabel(),
            privacyMode,
            ownerSecretHash: hkdf?.ownerSecretHash,
            secretSalt: hkdf?.secretSalt,
            anchor: {
              imageDataUrl: draftPhoto.dataUrl,
              pHashHex: draftPhoto.pHash || undefined,
              visualDescriptor: draftPhoto.visualDescriptor || undefined,
              liveness: {
                score: draftPhoto.liveness.confidenceScore,
                method:
                  draftPhoto.source === "live_camera"
                    ? "Live Anchor Shot (Passive Liveness)"
                    : "Device Camera Anchor",
                screenCheckPassed: !draftPhoto.liveness.isScreenSuspected,
                verifiedAt: new Date().toISOString(),
              },
            },
            galleryPhotos: galleryQueue.map((g) => ({
              imageDataUrl: g.dataUrl,
              pHashHex: g.pHash || undefined,
              visualDescriptor: g.visualDescriptor || undefined,
            })),
          }),
        });

        const data = await res.json();
        if (!res.ok) {
          throw new Error(data.error || "Could not verify gallery batch with Live Anchor Shot.");
        }

        const effectiveSecret = hkdf?.ownerSecret || data.ownerSecret;
        if (data.masterProof?.proofId && effectiveSecret) {
          saveOwnerSecret(data.masterProof.proofId, effectiveSecret, hkdf?.secretSalt);
        }

        const anchorSelfImg =
          data.selfVerifyingImages?.[0]?.dataUrl || draftPhoto.dataUrl;
        const saved: CapturedItem = {
          id: data.masterProof.proofId,
          timestamp: new Date(data.masterProof.capturedAt).toLocaleString("en-US", {
            dateStyle: "medium",
            timeStyle: "short",
          }),
          imageDataUrl: anchorSelfImg,
          itemTitle: `${resolvedTitle} (${galleryQueue.length + 1} photos)`,
          passportHash: data.masterProof.signedProof.signature,
          pHashFingerprint: data.masterProof.pHashHex,
          status: "verified",
          privacyMode,
          attachedImages: data.selfVerifyingImages || [],
          livenessAttestation: {
            challengeType: data.masterProof.liveness.method,
            confidenceScore: data.masterProof.liveness.score,
            moireStatus: data.masterProof.liveness.screenCheckPassed ? "Clean" : "Screen Warning",
            tremorStatus: `Live Anchor + ${galleryQueue.length} Gallery`,
            verifiedAt: data.masterProof.capturedAt,
          },
        };

        setVerifiedItem(saved);
        setDraftPhoto(null);
        setGalleryQueue([]);
        setStage("ready");
        onSavedPassport(saved);
        cachePassportLocally(saved).catch(() => {});
        return;
      }

      // Single Live Photo Capture
      const res = await fetch("/api/v1/proofs", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          itemTitle: resolvedTitle,
          imageDataUrl: draftPhoto.dataUrl,
          pHashHex: draftPhoto.pHash || undefined,
          ownerLabel: getSellerLabel(),
          privacyMode,
          ownerSecretHash: hkdf?.ownerSecretHash,
          secretSalt: hkdf?.secretSalt,
          visualDescriptor: draftPhoto.visualDescriptor || undefined,
          liveness: {
            score: draftPhoto.liveness.confidenceScore,
            method:
              draftPhoto.source === "live_camera"
                ? "Passive Live Camera Check"
                : "Device Camera Capture",
            screenCheckPassed: !draftPhoto.liveness.isScreenSuspected,
            verifiedAt: new Date().toISOString(),
          },
        }),
      });

      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.error || "Could not sign verified photo.");
      }

      const effectiveSecret = hkdf?.ownerSecret || data.ownerSecret;
      if (data.proof?.proofId && effectiveSecret) {
        saveOwnerSecret(data.proof.proofId, effectiveSecret, hkdf?.secretSalt);
      }

      const saved: CapturedItem = {
        id: data.proof.proofId,
        timestamp: new Date(data.proof.capturedAt).toLocaleString("en-US", {
          dateStyle: "medium",
          timeStyle: "short",
        }),
        imageDataUrl: data.selfVerifyingImageDataUrl || draftPhoto.dataUrl,
        itemTitle: resolvedTitle,
        passportHash: data.proof.signedProof.signature,
        pHashFingerprint: data.proof.pHashHex,
        status: "verified",
        privacyMode,
        livenessAttestation: {
          challengeType: data.proof.liveness.method,
          confidenceScore: data.proof.liveness.score,
          moireStatus: data.proof.liveness.screenCheckPassed ? "Clean" : "Screen Warning",
          tremorStatus: "Live Capture",
          verifiedAt: data.proof.capturedAt,
        },
      };

      setVerifiedItem(saved);
      setDraftPhoto(null);
      setStage("ready");
      onSavedPassport(saved);
      cachePassportLocally(saved).catch(() => {});
    } catch (err: unknown) {
      setSubmitError(err instanceof Error ? err.message : "Failed to create verified proof.");
    } finally {
      setIsSigning(false);
    }
  };

  const handleRetake = () => {
    setDraftPhoto(null);
    setVerifiedItem(null);
    setItemTitle("");
    setSubmitError("");
    setCopiedLink(false);
    startCamera(facingMode);
  };

  const handleCopyLink = () => {
    if (!verifiedItem) return;
    const url = `${window.location.origin}/p/${verifiedItem.id}`;
    navigator.clipboard.writeText(url);
    setCopiedLink(true);
    setTimeout(() => setCopiedLink(false), 2200);
  };

  const handleDeleteCurrent = async () => {
    if (!verifiedItem) return;
    const id = verifiedItem.id;
    const secret = getOwnerSecret(id);
    if (secret) {
      await fetch(`/api/v1/proofs/${encodeURIComponent(id)}`, {
        method: "DELETE",
        headers: { "x-sahfee-owner-secret": secret },
      }).catch(() => {});
      removeOwnerSecret(id);
    }
    onDeletePassport?.(id);
    await deleteCachedPassportLocally(id);
    setVerifiedItem(null);
    setStage("standby");
  };

  return (
    <div className="w-full max-w-2xl mx-auto px-4 py-4 flex flex-col gap-4">
      {/* Compact Mode Toggle: Capture vs. Saved Photos */}
      <div className="flex items-center justify-between gap-2">
        <div className="inline-flex p-1 rounded-2xl bg-zinc-900 border border-white/10">
          <button
            type="button"
            onClick={() => setActiveTab("capture")}
            className={`min-h-[44px] px-4 rounded-xl text-xs font-bold transition cursor-pointer ${
              activeTab === "capture"
                ? "bg-emerald-500 text-zinc-950"
                : "text-zinc-400 hover:text-white"
            }`}
          >
            New Proof
          </button>
          <button
            type="button"
            onClick={() => {
              stopCamera();
              setActiveTab("vault");
            }}
            className={`min-h-[44px] px-4 rounded-xl text-xs font-bold transition flex items-center gap-1.5 cursor-pointer ${
              activeTab === "vault"
                ? "bg-emerald-500 text-zinc-950"
                : "text-zinc-400 hover:text-white"
            }`}
          >
            <span>My Photos</span>
            {passports.length > 0 && (
              <span
                className={`px-1.5 py-0.5 rounded-full text-[10px] font-mono ${
                  activeTab === "vault"
                    ? "bg-zinc-950/20 text-zinc-950"
                    : "bg-white/10 text-zinc-200"
                }`}
              >
                {passports.length}
              </span>
            )}
          </button>
        </div>

        <Link
          href="/verify"
          className="min-h-[44px] inline-flex items-center gap-1.5 rounded-2xl bg-white/5 hover:bg-white/10 px-3.5 text-xs font-semibold text-zinc-200 border border-white/10 transition"
        >
          <ShieldCheck className="w-4 h-4 text-emerald-400" />
          <span>Verify a Photo</span>
        </Link>
      </div>

      {activeTab === "vault" ? (
        <PassportList
          passports={passports}
          onCreateNew={() => {
            setActiveTab("capture");
            startCamera(facingMode);
          }}
          onDeletePassport={onDeletePassport}
          onStatusChange={onStatusChange}
        />
      ) : (
        <div className="flex flex-col gap-4">
          {/* Hidden native camera & gallery multi-select inputs */}
          <input
            ref={nativeCameraInputRef}
            type="file"
            accept="image/*"
            capture="environment"
            aria-label="Take photo with device camera"
            className="hidden"
            onChange={handleNativeCameraFile}
          />
          <input
            ref={galleryInputRef}
            type="file"
            accept="image/*"
            multiple
            aria-label="Select up to 8 gallery photos to anchor with 1 live shot"
            className="hidden"
            onChange={handleGalleryMultiSelect}
          />
          <canvas ref={canvasRef} className="hidden" />

          {/* HERO VIEWFINDER / PHOTO FRAME */}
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

            {/* STANDBY */}
            {stage === "standby" && (
              <div className="absolute inset-0 flex flex-col items-center justify-center p-6 text-center bg-gradient-to-b from-zinc-900/90 via-zinc-950 to-black gap-4">
                <button
                  type="button"
                  onClick={() => startCamera(facingMode)}
                  className="group flex flex-col items-center gap-3 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-400 rounded-3xl p-4"
                >
                  <div className="flex h-20 w-20 items-center justify-center rounded-full bg-emerald-500/15 border border-emerald-500/40 text-emerald-400 group-hover:scale-105 group-hover:bg-emerald-500/20 transition">
                    <CameraIcon className="w-9 h-9" />
                  </div>
                  <div className="space-y-1">
                    <h1 className="text-lg sm:text-xl font-black text-white">
                      Snap a Live Verified Photo
                    </h1>
                    <p className="text-xs sm:text-sm text-zinc-400 max-w-xs mx-auto">
                      Clean listing photo with invisible Ed25519 proof &amp; stolen-image protection.
                    </p>
                  </div>
                </button>

                <div className="flex flex-wrap items-center justify-center gap-2">
                  <button
                    type="button"
                    onClick={() => startCamera(facingMode)}
                    className="min-h-[44px] inline-flex items-center gap-2 rounded-2xl bg-emerald-500 hover:bg-emerald-400 px-5 py-2.5 text-xs font-bold text-zinc-950 transition cursor-pointer shadow-lg shadow-emerald-500/20"
                  >
                    <CameraIcon className="w-4 h-4" />
                    <span>Open Camera</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => galleryInputRef.current?.click()}
                    className="min-h-[44px] inline-flex items-center gap-2 rounded-2xl bg-white/5 hover:bg-white/10 border border-white/10 px-4 py-2.5 text-xs font-semibold text-zinc-200 transition cursor-pointer"
                  >
                    <ImageIcon className="w-4 h-4 text-emerald-400" />
                    <span>Gallery (Up to 8) + 1 Live Anchor</span>
                  </button>
                </div>
              </div>
            )}

            {/* INITIALIZING */}
            {stage === "initializing" && (
              <div className="absolute inset-0 flex flex-col items-center justify-center bg-zinc-950 gap-3">
                <div className="h-9 w-9 animate-spin rounded-full border-2 border-emerald-500 border-t-transparent" />
                <p className="text-xs text-zinc-300 font-medium">Opening camera...</p>
              </div>
            )}

            {/* PERMISSION DENIED */}
            {stage === "permission_denied" && (
              <div className="absolute inset-0 p-4 bg-zinc-950 flex items-center justify-center overflow-y-auto">
                <PermissionDeniedState
                  onRetry={() => startCamera(facingMode)}
                  onFallbackAction={() => nativeCameraInputRef.current?.click()}
                  fallbackActionLabel="Use Device Camera"
                />
              </div>
            )}

            {/* ERROR */}
            {stage === "error" && (
              <div className="absolute inset-0 p-4 bg-zinc-950 flex items-center justify-center overflow-y-auto">
                <ErrorState
                  title="Camera Unavailable"
                  message={errorMessage}
                  remedyHint="Allow camera permissions or use your native device camera."
                  onRetry={() => startCamera(facingMode)}
                  onSecondaryAction={() => nativeCameraInputRef.current?.click()}
                  secondaryLabel="Use Device Camera"
                />
              </div>
            )}

            {/* LIVE OVERLAY (Minimal, zero obstruction) */}
            {stage === "live" && (
              <>
                <div className="absolute top-3.5 left-3.5 flex items-center gap-2 rounded-full bg-black/75 backdrop-blur-md px-3 py-1.5 text-[11px] font-semibold text-emerald-400 border border-emerald-500/30">
                  <span className="h-2 w-2 rounded-full bg-emerald-400 animate-pulse" />
                  <span>
                    {galleryQueue.length > 0
                      ? `Live Anchor for ${galleryQueue.length} Gallery Photo${galleryQueue.length > 1 ? "s" : ""}`
                      : "Live"}
                  </span>
                </div>

                <div className="absolute top-3.5 right-3.5 flex items-center gap-2">
                  <button
                    type="button"
                    onClick={toggleTorch}
                    aria-label="Toggle flash"
                    className={`min-h-[44px] min-w-[44px] flex items-center justify-center rounded-full backdrop-blur-md border transition cursor-pointer ${
                      torchOn
                        ? "bg-amber-400 text-zinc-950 border-amber-300"
                        : "bg-black/75 text-white border-white/15 hover:bg-black/90"
                    }`}
                  >
                    <Zap className="w-5 h-5" />
                  </button>
                  <button
                    type="button"
                    onClick={toggleFacing}
                    aria-label="Switch camera"
                    className="min-h-[44px] min-w-[44px] flex items-center justify-center rounded-full bg-black/75 text-white border border-white/15 hover:bg-black/90 backdrop-blur-md transition cursor-pointer"
                  >
                    <SwitchCamera className="w-5 h-5" />
                  </button>
                </div>

                {(liveness.isScreenSuspected || liveness.lightingStatus === "too_dark") && (
                  <div className="absolute bottom-3.5 inset-x-4 flex justify-center pointer-events-none">
                    <div className="inline-flex items-center gap-2 rounded-full bg-amber-950/90 border border-amber-500/40 px-3.5 py-1.5 text-[11px] text-amber-200 backdrop-blur-md">
                      <AlertTriangle className="w-3.5 h-3.5 text-amber-400 shrink-0" />
                      <span>
                        {liveness.isScreenSuspected
                          ? "Screen glare detected — aim directly at the physical item."
                          : "Low light — move somewhere brighter or toggle flash."}
                      </span>
                    </div>
                  </div>
                )}
              </>
            )}

            {/* PREVIEW OR READY PHOTO */}
            {(stage === "preview" || stage === "ready") && (draftPhoto || verifiedItem) && (
              <div className="absolute inset-0 bg-black">
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img
                  src={stage === "ready" ? verifiedItem?.imageDataUrl : draftPhoto?.dataUrl}
                  alt={itemTitle || verifiedItem?.itemTitle || "Captured item"}
                  className="h-full w-full object-cover"
                />
                {stage === "ready" && (
                  <div className="absolute top-3.5 left-3.5 inline-flex items-center gap-1.5 rounded-full bg-emerald-500 px-3 py-1 text-xs font-bold text-zinc-950 shadow-lg">
                    <Check className="w-3.5 h-3.5 stroke-[3]" />
                    <span>Signed &amp; Ready</span>
                  </div>
                )}
              </div>
            )}
          </div>

          {/* STAGE CONTROLS BELOW VIEWFINDER */}
          {stage === "live" && (
            <div className="flex items-center justify-center gap-6 py-1">
              <button
                type="button"
                onClick={() => nativeCameraInputRef.current?.click()}
                aria-label="Use device camera"
                className="min-h-[44px] min-w-[44px] flex items-center justify-center rounded-2xl bg-white/5 hover:bg-white/10 border border-white/10 text-zinc-300 transition cursor-pointer"
                title="Use device camera"
              >
                <ImageIcon className="w-5 h-5" />
              </button>

              <button
                type="button"
                onClick={snapLivePhoto}
                aria-label="Snap live photo"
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
                aria-label="Close camera"
                className="min-h-[44px] min-w-[44px] px-3 rounded-2xl bg-white/5 hover:bg-white/10 border border-white/10 text-xs font-semibold text-zinc-300 transition cursor-pointer"
              >
                Cancel
              </button>
            </div>
          )}

          {stage === "preview" && draftPhoto && (
            <div className="rounded-3xl bg-zinc-900/70 border border-white/10 p-4 sm:p-5 flex flex-col gap-3.5">
              {galleryQueue.length > 0 && (
                <div className="rounded-2xl bg-black/50 border border-emerald-500/20 p-3 space-y-2">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs font-bold text-emerald-300">
                      Live Anchor + {galleryQueue.length} Gallery Photo{galleryQueue.length > 1 ? "s" : ""}
                    </span>
                    <button
                      type="button"
                      onClick={() => setGalleryQueue([])}
                      className="text-[11px] text-zinc-400 hover:text-white underline cursor-pointer"
                    >
                      Clear gallery
                    </button>
                  </div>
                  <div className="flex gap-2 overflow-x-auto pb-1">
                    {galleryQueue.map((g, idx) => {
                      const match = evaluateVisualAnchorMatch({
                        anchorDescriptor: draftPhoto.visualDescriptor,
                        candidateDescriptor: g.visualDescriptor,
                        anchorPHash: draftPhoto.pHash,
                        candidatePHash: g.pHash,
                      });
                      return (
                        <div
                          key={g.id}
                          className="relative shrink-0 w-20 rounded-xl overflow-hidden border border-white/15 bg-black"
                        >
                          {/* eslint-disable-next-line @next/next/no-img-element */}
                          <img
                            src={g.dataUrl}
                            alt={`Gallery ${idx + 1}`}
                            className="h-16 w-20 object-cover"
                          />
                          <button
                            type="button"
                            aria-label={`Remove gallery photo ${idx + 1}`}
                            onClick={() =>
                              setGalleryQueue((prev) => prev.filter((item) => item.id !== g.id))
                            }
                            className="absolute top-1 right-1 h-5 w-5 rounded-full bg-black/80 text-white text-[10px] font-bold flex items-center justify-center cursor-pointer"
                          >
                            &times;
                          </button>
                          <div
                            className={`px-1 py-0.5 text-[9px] font-bold text-center truncate ${
                              match.verdict === "mismatch"
                                ? "bg-red-500/90 text-white"
                                : match.verdict === "detail_angle"
                                  ? "bg-amber-500/90 text-zinc-950"
                                  : "bg-emerald-500/90 text-zinc-950"
                            }`}
                          >
                            {match.verdict === "mismatch"
                              ? "Mismatch"
                              : match.verdict === "detail_angle"
                                ? `Detail ${match.scorePercent}%`
                                : `${match.scorePercent}% Match`}
                          </div>
                        </div>
                      );
                    })}
                  </div>
                </div>
              )}

              <div>
                <label htmlFor="item-title-input" className="text-xs font-semibold text-zinc-300 block mb-1.5">
                  Item Name <span className="text-zinc-500 font-normal">(optional)</span>
                </label>
                <input
                  id="item-title-input"
                  type="text"
                  value={itemTitle}
                  onChange={(e) => setItemTitle(e.target.value)}
                  placeholder="e.g. 2020 Toyota Corolla SE, iPhone 16 Pro"
                  className="w-full min-h-[44px] rounded-xl bg-black/60 px-3.5 py-2.5 text-sm text-white placeholder-zinc-500 border border-white/10 focus:border-emerald-500 focus:outline-none"
                />
              </div>

              <label className="flex items-center justify-between gap-3 rounded-xl bg-black/40 px-3.5 py-2.5 border border-white/5 cursor-pointer min-h-[44px]">
                <div>
                  <span className="text-xs font-semibold text-zinc-200 block">
                    Hash-Only Private Mode (don&apos;t store photo on Sahfee)
                  </span>
                  <span className="text-[11px] text-zinc-400">
                    Keeps your raw photo off Sahfee servers while still indexing pHash stolen-photo armor
                  </span>
                </div>
                <input
                  type="checkbox"
                  checked={privacyMode === "hash_only"}
                  onChange={(e) => setPrivacyMode(e.target.checked ? "hash_only" : "standard")}
                  className="h-4 w-4 accent-emerald-500 cursor-pointer"
                />
              </label>

              <label className="flex items-center justify-between gap-3 rounded-xl bg-black/40 px-3.5 py-2.5 border border-white/5 cursor-pointer min-h-[44px]">
                <div>
                  <span className="text-xs font-semibold text-zinc-200 block">
                    Add subtle corner badge when saving photo
                  </span>
                  <span className="text-[11px] text-zinc-400">
                    Off by default &mdash; clean photo carries invisible Ed25519 proof + pHash
                  </span>
                </div>
                <input
                  type="checkbox"
                  checked={includeCornerBadge}
                  onChange={(e) => setIncludeCornerBadge(e.target.checked)}
                  className="h-4 w-4 accent-emerald-500 cursor-pointer"
                />
              </label>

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
                  onClick={handleRetake}
                  className="min-h-[48px] px-4 rounded-2xl bg-white/5 hover:bg-white/10 border border-white/10 text-xs font-semibold text-zinc-300 transition cursor-pointer"
                >
                  Retake
                </button>
                <button
                  type="button"
                  disabled={isSigning}
                  onClick={handleSignAndSave}
                  className="flex-1 min-h-[48px] flex items-center justify-center gap-2 rounded-2xl bg-emerald-500 hover:bg-emerald-400 text-sm font-bold text-zinc-950 transition shadow-lg shadow-emerald-500/20 cursor-pointer disabled:opacity-50"
                >
                  <ShieldCheck className="w-4 h-4" />
                  <span>
                    {isSigning
                      ? "Signing..."
                      : galleryQueue.length > 0
                        ? `Verify Anchor + ${galleryQueue.length} Photo${galleryQueue.length > 1 ? "s" : ""}`
                        : "Create Verified Photo"}
                  </span>
                </button>
              </div>
            </div>
          )}

          {stage === "ready" && verifiedItem && (
            <div className="rounded-3xl bg-zinc-900/70 border border-emerald-500/25 p-4 sm:p-5 flex flex-col gap-3">
              <div className="flex items-center justify-between gap-2">
                <div className="min-w-0">
                  <h2 className="text-base font-bold text-white truncate">{verifiedItem.itemTitle}</h2>
                  <p className="text-xs font-mono text-emerald-400 truncate">
                    /p/{verifiedItem.id}
                  </p>
                </div>
                <Link
                  href={`/p/${verifiedItem.id}`}
                  className="min-h-[44px] inline-flex items-center gap-1 rounded-xl bg-white/5 hover:bg-white/10 border border-white/10 px-3 text-xs font-semibold text-zinc-200 transition shrink-0"
                >
                  <span>View</span>
                  <ExternalLink className="w-3.5 h-3.5" />
                </Link>
              </div>

              <button
                type="button"
                disabled={isExporting}
                onClick={() => handleExportPhoto()}
                className="w-full min-h-[48px] flex items-center justify-center gap-2 rounded-2xl bg-emerald-500 hover:bg-emerald-400 text-sm font-bold text-zinc-950 transition shadow-lg shadow-emerald-500/20 cursor-pointer disabled:opacity-50"
              >
                {exported ? <Check className="w-4 h-4 stroke-[3]" /> : <Share2 className="w-4 h-4" />}
                <span>
                  {exported
                    ? "Saved to Photos!"
                    : isExporting
                    ? "Saving..."
                    : includeCornerBadge
                    ? "Save Photo (With Badge)"
                    : "Save Clean Photo for Listing"}
                </span>
              </button>

              <button
                type="button"
                onClick={handleCopyLink}
                className="w-full min-h-[44px] flex items-center justify-center gap-2 rounded-2xl bg-white/10 hover:bg-white/15 border border-white/10 text-xs font-bold text-white transition cursor-pointer"
              >
                {copiedLink ? <Check className="w-4 h-4 text-emerald-400" /> : <Copy className="w-4 h-4" />}
                <span>{copiedLink ? "Verification Link Copied!" : "Copy Verification Link"}</span>
              </button>

              <div className="grid grid-cols-3 gap-2 pt-1">
                <button
                  type="button"
                  onClick={() => setIsTransferOpen(true)}
                  className="min-h-[44px] flex items-center justify-center gap-1.5 rounded-xl bg-emerald-500/10 hover:bg-emerald-500/20 border border-emerald-500/30 text-xs font-semibold text-emerald-300 transition cursor-pointer"
                >
                  <QrCode className="w-3.5 h-3.5" />
                  <span>Transfer</span>
                </button>
                <button
                  type="button"
                  onClick={handleRetake}
                  className="min-h-[44px] flex items-center justify-center gap-1.5 rounded-xl bg-white/5 hover:bg-white/10 border border-white/10 text-xs font-semibold text-zinc-300 transition cursor-pointer"
                >
                  <RefreshCw className="w-3.5 h-3.5" />
                  <span>New</span>
                </button>
                <button
                  type="button"
                  onClick={handleDeleteCurrent}
                  className="min-h-[44px] flex items-center justify-center gap-1.5 rounded-xl bg-white/5 hover:bg-red-500/15 border border-white/10 hover:border-red-500/30 text-xs font-semibold text-zinc-400 hover:text-red-300 transition cursor-pointer"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                  <span>Delete</span>
                </button>
              </div>
            </div>
          )}
        </div>
      )}

      {verifiedItem && (
        <TransferModal
          isOpen={isTransferOpen}
          onClose={() => setIsTransferOpen(false)}
          passportId={verifiedItem.id}
          itemTitle={verifiedItem.itemTitle}
        />
      )}

      {isSaveFallbackOpen && verifiedItem && (
        <div
          role="dialog"
          aria-modal="true"
          className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/85 backdrop-blur-md"
        >
          <div className="w-full max-w-sm rounded-[2rem] border border-white/10 bg-zinc-950 p-6 shadow-2xl flex flex-col items-center text-center gap-4">
            <div className="flex h-12 w-12 items-center justify-center rounded-2xl bg-emerald-500/10 text-emerald-400 border border-emerald-500/30">
              <Download className="w-6 h-6" />
            </div>
            <div>
              <h3 className="text-base font-bold text-white">Save to Photos</h3>
              <p className="text-xs text-zinc-400 mt-1">
                Press and hold the photo below, then tap <strong className="text-white">Save to Photos</strong>.
              </p>
            </div>
            <div className="relative aspect-[4/3] w-full overflow-hidden rounded-2xl border border-white/15 bg-black">
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img
                src={verifiedItem.imageDataUrl}
                alt={verifiedItem.itemTitle}
                className="h-full w-full object-cover select-all"
              />
            </div>
            <button
              type="button"
              onClick={() => setIsSaveFallbackOpen(false)}
              className="w-full min-h-[44px] rounded-xl bg-white/10 text-xs font-bold text-white hover:bg-white/20 transition cursor-pointer"
            >
              Done
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
