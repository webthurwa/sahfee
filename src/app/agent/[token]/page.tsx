"use client";

import React, { useEffect, useState } from "react";
import Link from "next/link";
import { useParams } from "next/navigation";
import {
  AlertTriangle,
  Check,
  Copy,
  ExternalLink,
  SahfeeIcon,
  ShieldCheck,
} from "@/components/icons/Icons";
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

  const [data, setData] = useState<AgentPortalPayload | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [copiedMaster, setCopiedMaster] = useState(false);
  const [copiedToken, setCopiedToken] = useState(false);

  useEffect(() => {
    let active = true;
    if (!token) return;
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
    };
  }, [token]);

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
                  setCopiedMaster(true);
                  setTimeout(() => setCopiedMaster(false), 2000);
                }}
                className="w-full min-h-[44px] inline-flex items-center justify-center gap-2 rounded-xl bg-white/10 hover:bg-white/15 text-xs font-bold text-white cursor-pointer"
              >
                {copiedMaster ? (
                  <Check className="w-4 h-4 text-emerald-400" />
                ) : (
                  <Copy className="w-4 h-4" />
                )}
                <span>
                  {copiedMaster
                    ? "Buyer Verification Link Copied!"
                    : "Copy Master Verification Link for Buyers"}
                </span>
              </button>

              {data.isActive && data.agent.canAttachOwnPhotos && (
                <div className="rounded-2xl bg-white/[0.03] border border-white/10 p-4 space-y-3">
                  <h2 className="text-xs font-bold text-white">
                    Attach Live Agent Photos via the Sahfee Android App
                  </h2>
                  <p className="text-[11px] text-zinc-400 leading-relaxed">
                    All live photo capture is handled natively in the{" "}
                    <strong className="text-zinc-200">Sahfee Android app</strong>. Copy your agent
                    authorization token below and open it in the Android app to capture live photos
                    linked to this Master Proof—they will automatically close when the owner
                    completes a sale.
                  </p>
                  <button
                    type="button"
                    onClick={() => {
                      navigator.clipboard.writeText(token);
                      setCopiedToken(true);
                      setTimeout(() => setCopiedToken(false), 2000);
                    }}
                    className="w-full min-h-[44px] inline-flex items-center justify-center gap-2 rounded-xl bg-emerald-500 hover:bg-emerald-400 text-xs font-bold text-zinc-950 cursor-pointer transition"
                  >
                    {copiedToken ? <Check className="w-4 h-4" /> : <Copy className="w-4 h-4" />}
                    <span>
                      {copiedToken
                        ? "Agent Token Copied for Android App!"
                        : "Copy Agent Authorization Token"}
                    </span>
                  </button>
                </div>
              )}

              {data.agentPhotos.length > 0 && (
                <div className="space-y-2">
                  <p className="text-xs font-bold text-zinc-300">
                    Attached Live Photos ({data.agentPhotos.length})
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
