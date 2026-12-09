"use client";

import React, { useState } from "react";
import {
  ShieldCheck,
  Check,
  X,
  Cpu,
  ExternalLink,
  Lock,
  Trash2,
  AlertTriangle,
  QrCode,
} from "@/components/icons/Icons";
import {
  activatePasskeyBackup,
  clearAllOwnerSecrets,
  getDefaultPrivacyMode,
  getLocalVaultStatus,
  getMasterKeyRecoveryDetails,
  getSellerLabel,
  getVaultDeletionCredentials,
  listAllOwnerSecrets,
  restoreFromPasskey,
  restoreFromRecoveryCode,
  setDefaultPrivacyMode,
  setSellerLabel,
  syncLocalVaultNow,
} from "@/lib/session/sellerSecrets";
import { clearAllCachedPassportsLocally } from "@/lib/cache/offlineStore";
import type { PrivacyMode } from "@/lib/proof/types";
import { RecoveryCardView } from "./RecoveryCardView";

interface SettingsModalProps {
  isOpen: boolean;
  onClose: () => void;
  onDataErased?: () => void;
}

export function SettingsModal({ isOpen, onClose, onDataErased }: SettingsModalProps) {
  const [sellerName, setSellerName] = useState<string>(() => getSellerLabel());
  const [privacyMode, setPrivacyMode] = useState<PrivacyMode>(() => getDefaultPrivacyMode());
  const [vaultStatus, setVaultStatus] = useState(() => getLocalVaultStatus());
  const [saved, setSaved] = useState<boolean>(false);

  // Single-overlay view switch (avoids stacked modals)
  const [view, setView] = useState<"main" | "recovery_card" | "restore" | "erase_confirm">("main");

  // Passkey / Vault backup feedback
  const [backupBusy, setBackupBusy] = useState(false);
  const [backupFeedback, setBackupFeedback] = useState<string>("");

  // Restore flow state
  const [recoveryInput, setRecoveryInput] = useState("");
  const [vaultIdHint, setVaultIdHint] = useState("");
  const [restoreBusy, setRestoreBusy] = useState(false);
  const [restoreMessage, setRestoreMessage] = useState("");
  const [restoreError, setRestoreError] = useState("");

  // Cascading server erase state
  const [eraseBusy, setEraseBusy] = useState(false);
  const [eraseStep, setEraseStep] = useState("");
  const [eraseResult, setEraseResult] = useState<string>("");
  const [eraseError, setEraseError] = useState<string>("");

  if (!isOpen) return null;

  const refreshStatus = () => setVaultStatus(getLocalVaultStatus());

  const handleSaveName = (e: React.FormEvent) => {
    e.preventDefault();
    setSellerLabel(sellerName);
    setSaved(true);
    setTimeout(() => setSaved(false), 2000);
  };

  const handleTogglePrivacyMode = (next: PrivacyMode) => {
    setPrivacyMode(next);
    setDefaultPrivacyMode(next);
  };

  const handleEnablePasskeyBackup = async () => {
    setBackupBusy(true);
    setBackupFeedback("");
    try {
      const res = await activatePasskeyBackup();
      if (res.success) {
        setBackupFeedback(`Passkey backup active! Encrypted Vault ID: ${res.vaultId}`);
      } else if (res.fallbackSynced) {
        setBackupFeedback(
          `${res.message} Encrypted backup synced (${res.vaultId}) — save your Recovery Card below.`
        );
      } else {
        setBackupFeedback(res.message);
      }
      refreshStatus();
    } finally {
      setBackupBusy(false);
    }
  };

  const handleOpenRecoveryCard = async () => {
    try {
      await syncLocalVaultNow();
      refreshStatus();
    } catch {
      // Recovery card still works offline even if sync fails
    }
    setView("recovery_card");
  };

  const handleRestoreByCode = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!recoveryInput.trim()) return;
    setRestoreBusy(true);
    setRestoreError("");
    setRestoreMessage("");
    try {
      const res = await restoreFromRecoveryCode(recoveryInput.trim());
      setRestoreMessage(
        res.restoredCount > 0
          ? `Restored control of ${res.restoredCount} verified proof${res.restoredCount > 1 ? "s" : ""} (Vault ${res.vaultId}).`
          : `Master Recovery Key installed on this device (Vault ${res.vaultId}).`
      );
      setRecoveryInput("");
      refreshStatus();
    } catch (err: unknown) {
      setRestoreError(err instanceof Error ? err.message : "Could not restore Recovery Code.");
    } finally {
      setRestoreBusy(false);
    }
  };

  const handleRestoreByPasskey = async () => {
    setRestoreBusy(true);
    setRestoreError("");
    setRestoreMessage("");
    try {
      const res = await restoreFromPasskey(vaultIdHint.trim() || undefined);
      setRestoreMessage(
        `Restored ${res.restoredCount} proof${res.restoredCount === 1 ? "" : "s"} via Passkey (${res.vaultId}).`
      );
      refreshStatus();
    } catch (err: unknown) {
      setRestoreError(err instanceof Error ? err.message : "Passkey restore failed.");
    } finally {
      setRestoreBusy(false);
    }
  };

  const handlePermanentEraseAll = async () => {
    setEraseBusy(true);
    setEraseError("");
    setEraseResult("");
    try {
      setEraseStep("Step 1 of 3: Preparing ownership keys...");
      const items = listAllOwnerSecrets();
      const vaultCreds = await getVaultDeletionCredentials();

      setEraseStep("Step 2 of 3: Erasing hosted photos, fingerprints, claims & vault...");
      const res = await fetch("/api/v1/proofs/erase", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          items,
          vaultId: vaultCreds?.vaultId,
          vaultAuthToken: vaultCreds?.vaultAuthToken,
          anonymizeTransferredLabels: true,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.error || "Server erasure failed.");
      }

      setEraseStep("Step 3 of 3: Clearing local device caches & keys...");
      clearAllOwnerSecrets();
      await clearAllCachedPassportsLocally();
      setSellerName("Verified Seller");
      refreshStatus();
      onDataErased?.();

      setEraseResult(
        `Deleted ${data.deletedProofs ?? 0} proof(s), ${data.deletedClaims ?? 0} active transfer link(s)${
          data.deletedVault ? ", and your encrypted backup vault" : ""
        }. Local device storage wiped.`
      );
      setEraseStep("");
    } catch (err: unknown) {
      setEraseError(err instanceof Error ? err.message : "Could not complete server erasure.");
      setEraseStep("");
    } finally {
      setEraseBusy(false);
    }
  };

  const recoveryDetails = view === "recovery_card" ? getMasterKeyRecoveryDetails() : null;

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="settings-modal-title"
      className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/80 backdrop-blur-md animate-in fade-in"
    >
      <div className="relative w-full max-w-md rounded-[2.2rem] bg-zinc-950 border border-white/10 p-6 shadow-2xl flex flex-col gap-4 text-zinc-100 max-h-[90vh] overflow-y-auto">
        <div className="flex items-center justify-between border-b border-white/10 pb-4">
          <div className="flex items-center gap-2.5">
            <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-emerald-500/10 text-emerald-400 border border-emerald-500/20">
              <ShieldCheck className="w-5 h-5" />
            </div>
            <div>
              <h3 id="settings-modal-title" className="text-base font-bold text-white">
                Seller Profile, Backup &amp; Privacy
              </h3>
              <p className="text-xs text-zinc-400">Zero-account cryptographic controls</p>
            </div>
          </div>
          <button
            type="button"
            onClick={() => {
              setView("main");
              onClose();
            }}
            aria-label="Close settings"
            className="min-h-[44px] min-w-[44px] flex items-center justify-center rounded-full hover:bg-white/10 text-zinc-400 hover:text-white transition cursor-pointer"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {view === "recovery_card" && recoveryDetails ? (
          <RecoveryCardView
            recoveryCode={recoveryDetails.recoveryCode}
            qrPayload={recoveryDetails.qrPayload}
            vaultId={vaultStatus.vaultId}
            onBack={() => setView("main")}
          />
        ) : view === "restore" ? (
          <div className="flex flex-col gap-4">
            <button
              type="button"
              onClick={() => setView("main")}
              className="self-start min-h-[44px] text-xs font-semibold text-zinc-400 hover:text-white cursor-pointer"
            >
              &larr; Back to Settings
            </button>

            <div className="rounded-2xl bg-white/[0.03] border border-white/10 p-4 space-y-3">
              <h4 className="text-xs font-bold text-white">Restore with Passkey</h4>
              <input
                type="text"
                value={vaultIdHint}
                onChange={(e) => setVaultIdHint(e.target.value)}
                placeholder="Vault ID (e.g. vlt_...)"
                className="w-full rounded-xl bg-zinc-900 px-3 py-2 text-xs text-white placeholder-zinc-500 border border-white/10 focus:border-emerald-500 focus:outline-none min-h-[44px]"
              />
              <button
                type="button"
                disabled={restoreBusy}
                onClick={handleRestoreByPasskey}
                className="w-full min-h-[44px] rounded-xl bg-emerald-500/15 hover:bg-emerald-500/25 border border-emerald-500/30 text-xs font-bold text-emerald-300 transition cursor-pointer disabled:opacity-50"
              >
                {restoreBusy ? "Checking Passkey..." : "Restore with Device Passkey"}
              </button>
            </div>

            <form
              onSubmit={handleRestoreByCode}
              className="rounded-2xl bg-white/[0.03] border border-white/10 p-4 space-y-3"
            >
              <h4 className="text-xs font-bold text-white">Restore with Recovery Card Code</h4>
              <textarea
                rows={2}
                value={recoveryInput}
                onChange={(e) => setRecoveryInput(e.target.value)}
                placeholder="Paste SHF1-XXXX-XXXX-... backup code"
                className="w-full rounded-xl bg-zinc-900 px-3 py-2 text-xs font-mono text-white placeholder-zinc-500 border border-white/10 focus:border-emerald-500 focus:outline-none"
              />
              <button
                type="submit"
                disabled={restoreBusy || !recoveryInput.trim()}
                className="w-full min-h-[44px] rounded-xl bg-emerald-500 hover:bg-emerald-400 text-xs font-bold text-zinc-950 transition cursor-pointer disabled:opacity-50"
              >
                {restoreBusy ? "Restoring..." : "Restore Passports"}
              </button>
            </form>

            {restoreMessage && (
              <div className="rounded-xl bg-emerald-500/10 border border-emerald-500/30 p-3 text-xs text-emerald-300">
                {restoreMessage}
              </div>
            )}
            {restoreError && (
              <div className="rounded-xl bg-red-500/10 border border-red-500/30 p-3 text-xs text-red-300">
                {restoreError}
              </div>
            )}
          </div>
        ) : view === "erase_confirm" ? (
          <div className="flex flex-col gap-4">
            <div className="rounded-2xl bg-red-500/10 border border-red-500/30 p-4 space-y-2.5">
              <div className="flex items-center gap-2 text-red-300 font-bold text-sm">
                <AlertTriangle className="w-5 h-5 shrink-0" />
                <span>Permanently Delete All My Data</span>
              </div>
              <p className="text-xs text-red-100/90 leading-relaxed">
                This will permanently erase <strong>{vaultStatus.secretCount}</strong> proof(s) held
                on this device from Sahfee servers—including hosted photos, perceptual search
                fingerprints, pending transfer links, agent links, and your encrypted backup vault.
              </p>
              <p className="text-[11px] text-zinc-300 leading-relaxed">
                Note: Proofs already transferred to a buyer remain owned by that buyer (your old
                display name will be anonymized). Copies already posted to Facebook Marketplace or
                saved by buyers must be removed on those platforms directly.
              </p>
            </div>

            {eraseStep && (
              <div className="rounded-xl bg-white/5 border border-white/10 p-3 text-xs text-emerald-300 animate-pulse">
                {eraseStep}
              </div>
            )}
            {eraseResult && (
              <div className="rounded-xl bg-emerald-500/10 border border-emerald-500/30 p-3 text-xs text-emerald-300">
                {eraseResult}
              </div>
            )}
            {eraseError && (
              <div className="rounded-xl bg-red-500/10 border border-red-500/30 p-3 text-xs text-red-300">
                {eraseError}
              </div>
            )}

            <div className="flex flex-col gap-2">
              {!eraseResult && (
                <button
                  type="button"
                  disabled={eraseBusy}
                  onClick={handlePermanentEraseAll}
                  className="w-full min-h-[44px] inline-flex items-center justify-center gap-2 rounded-2xl bg-red-500 hover:bg-red-400 text-xs font-bold text-white transition cursor-pointer disabled:opacity-50"
                >
                  <Trash2 className="w-4 h-4" />
                  <span>{eraseBusy ? "Erasing Everything..." : "Confirm Permanent Erasure"}</span>
                </button>
              )}
              <button
                type="button"
                disabled={eraseBusy}
                onClick={() => {
                  setView("main");
                  if (eraseResult) onClose();
                }}
                className="w-full min-h-[44px] rounded-2xl bg-white/5 hover:bg-white/10 text-xs font-semibold text-zinc-300 transition cursor-pointer"
              >
                {eraseResult ? "Done" : "Cancel"}
              </button>
            </div>
          </div>
        ) : (
          <>
            {/* 1. Seller Display Name */}
            <form
              onSubmit={handleSaveName}
              className="rounded-2xl bg-white/[0.03] p-4 border border-white/5 space-y-3"
            >
              <label htmlFor="seller-display-name" className="text-xs font-bold text-white block">
                Seller Display Name (shown on verified proofs)
              </label>
              <div className="flex gap-2">
                <input
                  id="seller-display-name"
                  type="text"
                  value={sellerName}
                  onChange={(e) => setSellerName(e.target.value)}
                  placeholder="e.g. Alex M. or @alex_deals"
                  className="flex-1 rounded-xl bg-zinc-900 px-3 py-2 text-xs text-white placeholder-zinc-500 border border-white/10 focus:border-emerald-500 focus:outline-none min-h-[44px]"
                />
                <button
                  type="submit"
                  className="min-h-[44px] rounded-xl bg-emerald-500 px-4 text-xs font-bold text-zinc-950 hover:bg-emerald-400 transition cursor-pointer"
                >
                  {saved ? <Check className="w-4 h-4" /> : "Save"}
                </button>
              </div>
            </form>

            {/* 2. Opt-In Hash-Only Privacy Mode */}
            <div className="rounded-2xl bg-white/[0.03] p-4 border border-white/5 space-y-2.5">
              <div className="flex items-center justify-between gap-2">
                <span className="text-xs font-bold text-white flex items-center gap-1.5">
                  <Lock className="w-4 h-4 text-emerald-400" />
                  Default Photo Privacy Mode
                </span>
                <span className="text-[10px] font-mono px-2 py-0.5 rounded-full bg-white/10 text-zinc-300">
                  {privacyMode === "hash_only" ? "HASH-ONLY" : "STANDARD"}
                </span>
              </div>
              <div className="grid grid-cols-2 gap-2">
                <button
                  type="button"
                  onClick={() => handleTogglePrivacyMode("standard")}
                  className={`min-h-[44px] rounded-xl px-3 text-xs font-bold border transition cursor-pointer ${
                    privacyMode === "standard"
                      ? "bg-emerald-500/15 border-emerald-500/40 text-emerald-300"
                      : "bg-white/5 border-white/10 text-zinc-400 hover:text-white"
                  }`}
                >
                  Standard Preview
                </button>
                <button
                  type="button"
                  onClick={() => handleTogglePrivacyMode("hash_only")}
                  className={`min-h-[44px] rounded-xl px-3 text-xs font-bold border transition cursor-pointer ${
                    privacyMode === "hash_only"
                      ? "bg-emerald-500/15 border-emerald-500/40 text-emerald-300"
                      : "bg-white/5 border-white/10 text-zinc-400 hover:text-white"
                  }`}
                >
                  Hash-Only Private
                </button>
              </div>
              <p className="text-[11px] text-zinc-400 leading-relaxed">
                {privacyMode === "hash_only"
                  ? "Sahfee never stores your raw photos—only irreversible search fingerprints and your Ed25519 signature."
                  : "Hosts your clean verified photo for instant Facebook/WhatsApp link previews."}
              </p>
            </div>

            {/* 3. Device-Loss Protection: Passkey Backup & Printable Recovery Card */}
            <div className="rounded-2xl bg-white/[0.03] p-4 border border-white/5 space-y-3">
              <div className="flex items-center justify-between">
                <span className="text-xs font-bold text-white flex items-center gap-1.5">
                  <QrCode className="w-4 h-4 text-emerald-400" />
                  Device-Loss Backup (Zero Account)
                </span>
                <span className="text-[10px] font-mono px-2 py-0.5 rounded-full bg-emerald-500/20 text-emerald-300 font-bold">
                  {vaultStatus.passkeyEnabled
                    ? "PASSKEY SYNCED"
                    : vaultStatus.cloudSynced
                      ? "E2EE BACKED UP"
                      : "LOCAL ONLY"}
                </span>
              </div>
              <p className="text-[11px] text-zinc-400 leading-relaxed">
                Back up your ownership keys with an encrypted Passkey or printable Recovery Card so
                you never lose control of your proofs if your phone is lost or wiped.
              </p>

              {backupFeedback && (
                <p className="text-[11px] text-emerald-300 bg-emerald-500/10 border border-emerald-500/20 rounded-xl p-2.5">
                  {backupFeedback}
                </p>
              )}

              <div className="grid grid-cols-2 gap-2">
                <button
                  type="button"
                  disabled={backupBusy}
                  onClick={handleEnablePasskeyBackup}
                  className="min-h-[44px] rounded-xl bg-emerald-500/15 hover:bg-emerald-500/25 border border-emerald-500/30 text-xs font-bold text-emerald-300 transition cursor-pointer disabled:opacity-50"
                >
                  {backupBusy ? "Syncing..." : "Enable Passkey Sync"}
                </button>
                <button
                  type="button"
                  onClick={handleOpenRecoveryCard}
                  className="min-h-[44px] rounded-xl bg-white/5 hover:bg-white/10 border border-white/10 text-xs font-semibold text-zinc-200 transition cursor-pointer"
                >
                  Recovery Card
                </button>
              </div>
              <button
                type="button"
                onClick={() => setView("restore")}
                className="w-full min-h-[44px] rounded-xl bg-white/5 hover:bg-white/10 border border-white/10 text-xs font-semibold text-zinc-300 transition cursor-pointer"
              >
                Restore Passports on This Device
              </button>
            </div>

            {/* 4. Cryptographic Verification Reference */}
            <div className="rounded-2xl bg-white/[0.03] p-3.5 border border-white/5 flex items-center justify-between">
              <span className="text-xs font-semibold text-zinc-300 flex items-center gap-1.5">
                <Cpu className="w-4 h-4 text-emerald-400" />
                Ed25519 + HKDF-SHA256
              </span>
              <a
                href="/.well-known/sahfee-keys.json"
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-1 text-xs font-mono text-emerald-400 hover:underline min-h-[44px]"
              >
                <span>JWKS</span>
                <ExternalLink className="w-3.5 h-3.5" />
              </a>
            </div>

            {/* 5. Clearly Separated Local Sign-Out vs. Permanent Cascading Server Erasure */}
            <div className="pt-1 flex flex-col gap-2">
              <button
                type="button"
                onClick={() => {
                  setEraseResult("");
                  setEraseError("");
                  setView("erase_confirm");
                }}
                className="w-full min-h-[44px] inline-flex items-center justify-center gap-2 rounded-2xl bg-red-500/10 hover:bg-red-500/20 border border-red-500/30 text-xs font-bold text-red-300 transition cursor-pointer"
              >
                <Trash2 className="w-4 h-4" />
                <span>Permanently Delete All My Data from Sahfee</span>
              </button>

              <button
                type="button"
                onClick={() => {
                  clearAllOwnerSecrets();
                  setSellerName("Verified Seller");
                  refreshStatus();
                  onClose();
                }}
                className="w-full min-h-[44px] flex items-center justify-center rounded-2xl bg-white/5 hover:bg-white/10 border border-white/10 text-xs font-semibold text-zinc-400 hover:text-zinc-200 transition cursor-pointer"
              >
                Clear This Device Only (Keep Server Proofs)
              </button>
            </div>
          </>
        )}
      </div>
    </div>
  );
}
