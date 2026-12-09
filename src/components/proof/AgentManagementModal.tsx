"use client";

import React, { useState } from "react";
import { Check, Copy, QrCode, ShieldCheck, Trash2, X } from "@/components/icons/Icons";
import { QRCodeImage } from "@/components/ui/QRCodeImage";
import { getOwnerSecret } from "@/lib/session/sellerSecrets";
import type { AuthorizedAgent } from "@/lib/proof/types";

interface AgentManagementModalProps {
  isOpen: boolean;
  onClose: () => void;
  proofId: string;
  itemTitle: string;
  initialAgents: AuthorizedAgent[];
  onUpdated: () => void;
}

export function AgentManagementModal({
  isOpen,
  onClose,
  proofId,
  itemTitle,
  initialAgents,
  onUpdated,
}: AgentManagementModalProps) {
  const [agents, setAgents] = useState<AuthorizedAgent[]>(initialAgents);
  const [agentLabel, setAgentLabel] = useState("");
  const [ttlDays, setTtlDays] = useState<number>(14);
  const [canAttachOwnPhotos, setCanAttachOwnPhotos] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [createdLink, setCreatedLink] = useState<{ label: string; url: string } | null>(null);
  const [copied, setCopied] = useState(false);

  if (!isOpen) return null;

  const handleCreateAgent = async (e: React.FormEvent) => {
    e.preventDefault();
    const secret = getOwnerSecret(proofId);
    if (!secret) {
      setError("Owner key not found on this device.");
      return;
    }
    if (!agentLabel.trim()) {
      setError("Enter the agent or broker's name / marketplace handle.");
      return;
    }

    setBusy(true);
    setError("");
    try {
      const res = await fetch(`/api/v1/proofs/${encodeURIComponent(proofId)}/agents`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          ownerSecret: secret,
          agentLabel: agentLabel.trim(),
          ttlDays,
          canAttachOwnPhotos,
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Could not authorize agent.");

      const portalUrl = `${window.location.origin}/agent/${data.token}`;
      setCreatedLink({ label: data.agent.agentLabel, url: portalUrl });
      setAgents(data.proof?.authorizedAgents || [...agents, data.agent]);
      setAgentLabel("");
      onUpdated();
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : "Failed to authorize agent.");
    } finally {
      setBusy(false);
    }
  };

  const handleRevoke = async (agentId: string) => {
    const secret = getOwnerSecret(proofId);
    if (!secret) return;
    setBusy(true);
    setError("");
    try {
      const res = await fetch(
        `/api/v1/proofs/${encodeURIComponent(proofId)}/agents/${encodeURIComponent(agentId)}`,
        {
          method: "DELETE",
          headers: { "x-sahfee-owner-secret": secret },
        }
      );
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Could not revoke agent.");
      setAgents(data.proof?.authorizedAgents || []);
      onUpdated();
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : "Failed to revoke agent.");
    } finally {
      setBusy(false);
    }
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="agents-modal-title"
      className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/85 backdrop-blur-md"
    >
      <div className="w-full max-w-md rounded-[2rem] bg-zinc-950 border border-white/10 p-6 shadow-2xl flex flex-col gap-4 text-zinc-100 max-h-[90vh] overflow-y-auto">
        <div className="flex items-center justify-between border-b border-white/10 pb-3">
          <div className="flex items-center gap-2">
            <ShieldCheck className="w-5 h-5 text-emerald-400" />
            <div>
              <h3 id="agents-modal-title" className="text-sm font-bold text-white">
                Authorized Agents &amp; Brokers
              </h3>
              <p className="text-[11px] text-zinc-400 truncate max-w-[240px]">{itemTitle}</p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close authorized agents"
            className="min-h-[44px] min-w-[44px] flex items-center justify-center rounded-full hover:bg-white/10 text-zinc-400 hover:text-white cursor-pointer"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <p className="text-xs text-zinc-400 leading-relaxed">
          Authorized agents can share your verified photos (or add their own live shots) with zero
          false stolen-photo alerts. When you sell and transfer this item, every agent link closes
          automatically.
        </p>

        {createdLink && (
          <div className="rounded-2xl bg-emerald-500/10 border border-emerald-500/30 p-4 flex flex-col items-center gap-3 text-center">
            <div className="flex items-center gap-1.5 text-xs font-bold text-emerald-300">
              <QrCode className="w-4 h-4" />
              <span>Agent Link Ready for {createdLink.label}</span>
            </div>
            <div className="bg-white p-2 rounded-xl">
              <QRCodeImage value={createdLink.url} size={140} label="Agent Authorization QR" />
            </div>
            <p className="text-[11px] font-mono text-zinc-300 break-all">{createdLink.url}</p>
            <button
              type="button"
              onClick={() => {
                navigator.clipboard.writeText(createdLink.url);
                setCopied(true);
                setTimeout(() => setCopied(false), 2000);
              }}
              className="w-full min-h-[44px] inline-flex items-center justify-center gap-1.5 rounded-xl bg-emerald-500 hover:bg-emerald-400 text-xs font-bold text-zinc-950 cursor-pointer"
            >
              {copied ? <Check className="w-4 h-4" /> : <Copy className="w-4 h-4" />}
              <span>{copied ? "Agent Link Copied!" : "Copy Agent Link"}</span>
            </button>
          </div>
        )}

        <form onSubmit={handleCreateAgent} className="rounded-2xl bg-white/[0.03] border border-white/10 p-4 space-y-3">
          <div>
            <label htmlFor="agent-handle" className="text-xs font-bold text-white block mb-1">
              Agent Name or Marketplace Handle
            </label>
            <input
              id="agent-handle"
              type="text"
              value={agentLabel}
              onChange={(e) => setAgentLabel(e.target.value)}
              placeholder="e.g. @john_motors or Nairobi Auto Brokers"
              className="w-full min-h-[44px] rounded-xl bg-zinc-900 px-3 text-xs text-white placeholder-zinc-500 border border-white/10 focus:border-emerald-500 focus:outline-none"
            />
          </div>

          <div className="grid grid-cols-2 gap-2 items-center">
            <label htmlFor="agent-ttl" className="text-xs text-zinc-300 font-semibold">
              Authorization Window
            </label>
            <select
              id="agent-ttl"
              value={ttlDays}
              onChange={(e) => setTtlDays(Number(e.target.value))}
              className="min-h-[44px] rounded-xl bg-zinc-900 px-3 text-xs text-white border border-white/10"
            >
              <option value={7}>7 days</option>
              <option value={14}>14 days (Recommended)</option>
              <option value={30}>30 days</option>
              <option value={60}>60 days (Max)</option>
            </select>
          </div>

          <label className="flex items-center justify-between gap-2 rounded-xl bg-black/40 px-3 py-2 border border-white/5 cursor-pointer min-h-[44px]">
            <span className="text-xs text-zinc-200">Allow agent to attach their own live photos</span>
            <input
              type="checkbox"
              checked={canAttachOwnPhotos}
              onChange={(e) => setCanAttachOwnPhotos(e.target.checked)}
              className="h-4 w-4 accent-emerald-500 cursor-pointer"
            />
          </label>

          {error && (
            <p className="text-xs text-red-300 bg-red-500/10 border border-red-500/30 rounded-xl p-2.5">
              {error}
            </p>
          )}

          <button
            type="submit"
            disabled={busy || !agentLabel.trim()}
            className="w-full min-h-[44px] rounded-xl bg-emerald-500 hover:bg-emerald-400 text-xs font-bold text-zinc-950 transition cursor-pointer disabled:opacity-50"
          >
            {busy ? "Authorizing..." : "Generate Authorized Agent Link"}
          </button>
        </form>

        {agents.length > 0 && (
          <div className="space-y-2">
            <p className="text-[11px] font-bold uppercase tracking-wider text-zinc-400">
              Linked Agents ({agents.length})
            </p>
            {agents.map((a) => (
              <div
                key={a.agentId}
                className="rounded-xl bg-white/[0.03] border border-white/10 p-3 flex items-center justify-between gap-2"
              >
                <div className="min-w-0">
                  <p className="text-xs font-bold text-white truncate">{a.agentLabel}</p>
                  <p className="text-[11px] text-zinc-400">
                    Status:{" "}
                    <span
                      className={
                        a.status === "active"
                          ? "text-emerald-400 font-semibold"
                          : "text-zinc-500"
                      }
                    >
                      {a.status.replace(/_/g, " ")}
                    </span>{" "}
                    &bull; {a.attachedProofIds?.length || 0} own photo(s)
                  </p>
                </div>
                {a.status === "active" && (
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => handleRevoke(a.agentId)}
                    className="min-h-[44px] px-3 rounded-xl bg-red-500/10 hover:bg-red-500/20 border border-red-500/30 text-xs font-semibold text-red-300 inline-flex items-center gap-1 cursor-pointer"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                    <span>Revoke</span>
                  </button>
                )}
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
