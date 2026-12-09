import React from "react";
import type { Metadata } from "next";
import Link from "next/link";
import { getProofBundleChildren, getPublicProofById } from "@/lib/proof/service";
import { getIssuerOrigin, verifySignedProof } from "@/lib/proof/signer";
import {
  ShieldCheck,
  Check,
  Cpu,
  ExternalLink,
  SahfeeIcon,
  AlertTriangle,
  Lock,
} from "@/components/icons/Icons";
import { OfflinePassportFallback } from "@/components/pwa/OfflinePassportFallback";
import { ProofActions } from "@/components/proof/ProofActions";

interface Props {
  params: Promise<{ id: string }>;
}

function formatRelativeTime(isoDate: string): string {
  const diffMs = Date.now() - new Date(isoDate).getTime();
  const mins = Math.max(0, Math.floor(diffMs / 60000));
  if (mins < 1) return "just now";
  if (mins < 60) return `${mins}m ago`;
  const hours = Math.floor(mins / 60);
  if (hours < 24) return `${hours}h ago`;
  const days = Math.floor(hours / 24);
  return `${days}d ago`;
}

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { id } = await params;
  const proof = await getPublicProofById(id);
  const origin = getIssuerOrigin();

  if (!proof) {
    return {
      title: "Proof Not Found | Sahfee",
      description: "No verified Sahfee live photo proof was found with this ID.",
    };
  }

  const hasHostedImage = proof.imageStored !== false && Boolean(proof.imageUrl);
  const absoluteImageUrl = hasHostedImage
    ? proof.imageUrl.startsWith("http")
      ? proof.imageUrl
      : `${origin}${proof.imageUrl}`
    : `${origin}/icons/icon-512x512.png`;

  return {
    title: `Verified: ${proof.itemTitle} | Sahfee`,
    description:
      proof.privacyMode === "hash_only"
        ? `Private Hash-Only cryptographic proof for "${proof.itemTitle}". Open to verify Ed25519 signature and status.`
        : `Cryptographically signed live photo proof for "${proof.itemTitle}". Open to verify authenticity.`,
    openGraph: {
      title: `Verified Live Photo: ${proof.itemTitle}`,
      description: `Captured live on ${new Date(proof.capturedAt).toUTCString()}. Verified with Ed25519 signature & pHash.`,
      url: `${origin}/p/${id}`,
      siteName: "Sahfee",
      images: [
        {
          url: absoluteImageUrl,
          width: 1200,
          height: 900,
          alt: `Sahfee verified photo of ${proof.itemTitle}`,
        },
      ],
      type: "article",
    },
    twitter: {
      card: "summary_large_image",
      title: `Verified Live Photo: ${proof.itemTitle} | Sahfee`,
      description: `Cryptographically signed proof of physical possession.`,
      images: [absoluteImageUrl],
    },
  };
}

export default async function ProofDisplayPage({ params }: Props) {
  const { id } = await params;
  const proof = await getPublicProofById(id);

  if (!proof) {
    return <OfflinePassportFallback id={id} />;
  }

  const children = await getProofBundleChildren(proof.proofId);
  const galleryPhotos = children.filter((c) => c.anchorProofId === proof.proofId);
  const activeAgents = (proof.authorizedAgents || []).filter((a) => a.status === "active");

  const isStolen = proof.status === "reported_stolen";
  const isDisputed = proof.status === "disputed";
  const isRevoked = proof.status === "revoked_by_challenge";
  const isInTransit = proof.status === "in_transit";
  const isHashOnly = proof.privacyMode === "hash_only" || proof.imageStored === false;
  const signatureValid = verifySignedProof(proof.signedProof);
  const relativeAge = formatRelativeTime(proof.capturedAt);
  const formattedUtc = new Date(proof.capturedAt).toLocaleString("en-US", {
    dateStyle: "medium",
    timeStyle: "short",
    timeZone: "UTC",
  });

  return (
    <div className="min-h-screen bg-[#050508] text-zinc-100 flex flex-col selection:bg-emerald-500 selection:text-black">
      <header className="sticky top-0 z-40 w-full bg-black/70 backdrop-blur-xl border-b border-white/5">
        <div className="mx-auto flex max-w-2xl items-center justify-between px-4 py-3">
          <Link href="/" className="flex items-center gap-2 group min-h-[44px]">
            <SahfeeIcon className="w-8 h-8 group-hover:scale-105 transition" />
            <span className="text-lg font-black tracking-tight text-white">Sahfee</span>
          </Link>
          <Link
            href="/verify"
            className="min-h-[44px] inline-flex items-center gap-1.5 rounded-full bg-white/5 hover:bg-white/10 px-3.5 text-xs font-semibold text-zinc-200 border border-white/10 transition"
          >
            <ShieldCheck className="w-4 h-4 text-emerald-400" />
            <span>Check Another Photo</span>
          </Link>
        </div>
      </header>

      <main className="flex-1 max-w-2xl w-full mx-auto px-4 py-5 flex flex-col gap-4">
        {/* 1. Traffic-Light Verdict Banner (3-Second Trust) */}
        {isStolen ? (
          <div
            role="alert"
            className="rounded-2xl bg-red-500/15 border border-red-500/40 p-4 text-red-100 flex items-center gap-3"
          >
            <div className="flex-shrink-0 h-10 w-10 rounded-xl bg-red-500/20 text-red-300 flex items-center justify-center">
              <AlertTriangle className="w-5 h-5" />
            </div>
            <div>
              <p className="text-sm font-black">Reported Stolen &mdash; Do Not Buy</p>
              <p className="text-xs text-red-200/90 mt-0.5">
                The verified owner flagged this item as lost or stolen. Do not send deposits.
              </p>
            </div>
          </div>
        ) : isDisputed || isRevoked ? (
          <div
            role="alert"
            className="rounded-2xl bg-amber-500/15 border border-amber-500/40 p-4 text-amber-100 flex items-center gap-3"
          >
            <div className="flex-shrink-0 h-10 w-10 rounded-xl bg-amber-500/20 text-amber-300 flex items-center justify-center">
              <AlertTriangle className="w-5 h-5" />
            </div>
            <div>
              <p className="text-sm font-black">
                {isRevoked
                  ? "Proof Revoked — Failed Ownership Challenge"
                  : "Ownership Disputed — Do Not Send Deposit"}
              </p>
              <p className="text-xs text-amber-200/90 mt-0.5">
                {isRevoked
                  ? "Another party proved live physical possession of this item and this proof was revoked."
                  : "Someone with live physical possession has challenged this proof. Transfers are locked pending 24h resolution."}
              </p>
            </div>
          </div>
        ) : isInTransit ? (
          <div
            role="alert"
            className="rounded-2xl bg-amber-500/15 border border-amber-500/35 p-4 text-amber-100 flex items-center gap-3"
          >
            <div className="flex-shrink-0 h-10 w-10 rounded-xl bg-amber-500/20 text-amber-300 flex items-center justify-center">
              <Lock className="w-5 h-5" />
            </div>
            <div>
              <p className="text-sm font-black">Item In Transit &mdash; Not Available For Sale</p>
              <p className="text-xs text-amber-200/90 mt-0.5">
                Locked for an active delivery handover. Do not pay deposits on duplicate ads.
              </p>
            </div>
          </div>
        ) : (
          <div className="rounded-2xl bg-emerald-500/10 border border-emerald-500/30 p-4 flex items-center justify-between gap-3">
            <div className="flex items-center gap-3">
              <div className="flex-shrink-0 h-10 w-10 rounded-xl bg-emerald-500/20 text-emerald-400 flex items-center justify-center">
                <Check className="w-5 h-5 stroke-[3]" />
              </div>
              <div>
                <p className="text-sm font-black text-white">
                  {proof.proofTier === "live_anchored"
                    ? "Verified Physical Possession (Live-Anchored)"
                    : "Verified Live Photo"}
                </p>
                <p className="text-xs text-emerald-300/90">
                  Captured {relativeAge} &bull; Not reported stolen
                </p>
              </div>
            </div>
            <span className="shrink-0 rounded-full bg-emerald-500/20 px-2.5 py-1 text-[10px] font-mono font-bold text-emerald-300 uppercase">
              {proof.status === "transferred" ? "Transferred" : "Active"}
            </span>
          </div>
        )}

        {/* Authorized Agent Transparency Banner (when viewing an agent-attached photo) */}
        {proof.authorizedAgentLabel && proof.parentProofId && (
          <div className="rounded-2xl bg-white/[0.04] border border-emerald-500/25 p-3.5 flex items-center justify-between gap-3">
            <div>
              <p className="text-xs font-bold text-emerald-300">
                Listed by Authorized Agent: {proof.authorizedAgentLabel}
              </p>
              <p className="text-[11px] text-zinc-400">
                Authorized on behalf of Owner <strong>{proof.ownerLabel}</strong>
              </p>
            </div>
            <Link
              href={`/p/${proof.parentProofId}`}
              className="min-h-[44px] inline-flex items-center gap-1 rounded-xl bg-white/5 hover:bg-white/10 px-3 text-xs font-semibold text-zinc-200"
            >
              <span>Master</span>
              <ExternalLink className="w-3.5 h-3.5" />
            </Link>
          </div>
        )}

        {/* 2. Clean Hero Photo (or Hash-Only Privacy Placeholder) & Summary Card */}
        <div className="rounded-[2rem] bg-zinc-950 border border-white/10 overflow-hidden shadow-2xl">
          <div className="relative aspect-[4/3] w-full bg-black flex items-center justify-center">
            {isHashOnly || !proof.imageUrl ? (
              <div className="p-6 text-center flex flex-col items-center gap-3 max-w-sm">
                <div className="h-14 w-14 rounded-2xl bg-emerald-500/15 border border-emerald-500/30 flex items-center justify-center text-emerald-400">
                  <Lock className="w-7 h-7" />
                </div>
                <p className="text-sm font-bold text-white">Private Hash-Only Mode</p>
                <p className="text-xs text-zinc-400 leading-relaxed">
                  The owner chose not to host the raw photo on Sahfee servers. You can still paste
                  any listing screenshot on{" "}
                  <Link href="/verify" className="text-emerald-400 underline">
                    /verify
                  </Link>{" "}
                  to match its cryptographic fingerprint.
                </p>
              </div>
            ) : (
              // eslint-disable-next-line @next/next/no-img-element
              <img
                src={proof.imageUrl}
                alt={proof.itemTitle}
                fetchPriority="high"
                decoding="async"
                className="h-full w-full object-cover"
              />
            )}
          </div>

          {/* Pillar 1: Attached Live-Anchored Gallery Strip */}
          {galleryPhotos.length > 0 && (
            <div className="px-5 pt-4 border-t border-white/5">
              <p className="text-[11px] font-bold uppercase tracking-wider text-zinc-400 mb-2">
                Live-Anchored Gallery ({galleryPhotos.length} verified photo
                {galleryPhotos.length > 1 ? "s" : ""})
              </p>
              <div className="flex gap-2 overflow-x-auto pb-1">
                {galleryPhotos.map((g) => (
                  <Link
                    key={g.proofId}
                    href={`/p/${g.proofId}`}
                    className="shrink-0 w-24 rounded-xl overflow-hidden border border-white/10 bg-black block"
                  >
                    {g.imageUrl ? (
                      // eslint-disable-next-line @next/next/no-img-element
                      <img
                        src={g.imageUrl}
                        alt={g.itemTitle}
                        className="h-16 w-24 object-cover"
                      />
                    ) : (
                      <div className="h-16 w-24 flex items-center justify-center text-[10px] text-zinc-400">
                        Hash-Only
                      </div>
                    )}
                    <div className="px-1.5 py-0.5 text-[10px] font-mono text-emerald-300 bg-zinc-900 text-center">
                      {g.anchorSimilarityScore ?? 90}% match
                    </div>
                  </Link>
                ))}
              </div>
            </div>
          )}

          <div className="p-5 flex flex-col gap-4">
            <div className="flex items-start justify-between gap-3">
              <div>
                <h1 className="text-xl font-black text-white leading-tight">{proof.itemTitle}</h1>
                <p className="text-xs text-zinc-400 mt-1">
                  Owner: <strong className="text-zinc-200">{proof.ownerLabel}</strong> &bull;{" "}
                  {formattedUtc} UTC
                </p>
                {activeAgents.length > 0 && (
                  <p className="text-[11px] text-emerald-300 mt-1 font-medium">
                    Authorized Agents:{" "}
                    {activeAgents.map((a) => a.agentLabel).join(", ")}
                  </p>
                )}
                {proof.transferCount > 0 && (
                  <p className="text-[11px] text-emerald-400 mt-1 font-medium">
                    Verified ownership transferred {proof.transferCount} time
                    {proof.transferCount > 1 ? "s" : ""}
                  </p>
                )}
              </div>
              <span className="text-[11px] font-mono text-zinc-500 shrink-0">{proof.proofId}</span>
            </div>

            {/* 3. Buyer & Contextual Owner Actions */}
            <ProofActions
              proofId={proof.proofId}
              itemTitle={proof.itemTitle}
              status={proof.status}
              isMasterProof={!proof.parentProofId && !proof.anchorProofId}
              authorizedAgents={proof.authorizedAgents || []}
            />

            {/* 4. Progressive Disclosure: Collapsed Technical Proof */}
            <details className="group rounded-2xl bg-white/[0.02] border border-white/5 overflow-hidden">
              <summary className="flex items-center justify-between px-4 py-3 text-xs text-zinc-400 hover:text-white cursor-pointer select-none min-h-[44px]">
                <span className="flex items-center gap-2 font-medium">
                  <Cpu className="w-3.5 h-3.5 text-emerald-400" />
                  <span>Technical Proof</span>
                </span>
                <span className="text-zinc-500 group-open:rotate-180 transition-transform">▾</span>
              </summary>

              <div className="px-4 pb-4 pt-2 text-xs space-y-2 border-t border-white/5 font-mono text-zinc-400">
                <div className="flex justify-between gap-2">
                  <span className="text-zinc-500">Ed25519 Signature:</span>
                  <span
                    className={
                      signatureValid ? "text-emerald-400 font-bold" : "text-red-400 font-bold"
                    }
                  >
                    {signatureValid ? "Valid ✓" : "Invalid ✗"}
                  </span>
                </div>
                <div className="flex justify-between gap-2">
                  <span className="text-zinc-500">Proof Tier:</span>
                  <span className="text-zinc-200">{proof.proofTier || "live"}</span>
                </div>
                <div className="flex justify-between gap-2">
                  <span className="text-zinc-500">Privacy Mode:</span>
                  <span className="text-zinc-200">{proof.privacyMode || "standard"}</span>
                </div>
                <div className="flex justify-between gap-2">
                  <span className="text-zinc-500">Key ID:</span>
                  <span className="text-zinc-200 truncate">{proof.signedProof.manifest.keyId}</span>
                </div>
                <div className="flex justify-between gap-2">
                  <span className="text-zinc-500">SHA-256:</span>
                  <span className="text-zinc-300 truncate max-w-[180px]">{proof.sha256}</span>
                </div>
                <div className="flex justify-between gap-2">
                  <span className="text-zinc-500">pHash (64-bit DCT):</span>
                  <span className="text-emerald-400">{proof.pHashHex}</span>
                </div>
                <div className="flex justify-between gap-2">
                  <span className="text-zinc-500">Capture Signal:</span>
                  <span className="text-zinc-200">
                    {proof.liveness.score}% ({proof.liveness.method})
                  </span>
                </div>
                <div className="flex justify-between items-center gap-2 pt-1.5 border-t border-white/5">
                  <span className="text-zinc-500">Public Keys (JWKS):</span>
                  <a
                    href="/.well-known/sahfee-keys.json"
                    target="_blank"
                    rel="noopener noreferrer"
                    className="text-emerald-400 hover:underline inline-flex items-center gap-1"
                  >
                    <span>Verify Offline</span>
                    <ExternalLink className="w-3 h-3" />
                  </a>
                </div>
              </div>
            </details>
          </div>
        </div>
      </main>
    </div>
  );
}
