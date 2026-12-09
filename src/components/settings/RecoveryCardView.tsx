"use client";

import React, { useState } from "react";
import { Check, Copy, Download, ShieldCheck, ArrowLeft } from "@/components/icons/Icons";
import { QRCodeImage } from "@/components/ui/QRCodeImage";

interface RecoveryCardViewProps {
  recoveryCode: string;
  qrPayload: string;
  vaultId: string | null;
  onBack: () => void;
}

export function RecoveryCardView({
  recoveryCode,
  qrPayload,
  vaultId,
  onBack,
}: RecoveryCardViewProps) {
  const [copied, setCopied] = useState(false);

  const handleCopy = async () => {
    await navigator.clipboard.writeText(recoveryCode).catch(() => {});
    setCopied(true);
    setTimeout(() => setCopied(false), 2200);
  };

  const handlePrint = () => {
    const win = window.open("", "_blank", "width=640,height=780");
    if (!win) {
      window.print();
      return;
    }
    const safeCode = recoveryCode.replace(/</g, "&lt;");
    const safeVault = (vaultId || "Pending first sync").replace(/</g, "&lt;");
    win.document.write(`<!doctype html>
<html>
<head>
  <meta charset="utf-8" />
  <title>Sahfee Passport Recovery Card</title>
  <style>
    body { font-family: -apple-system, BlinkMacSystemFont, sans-serif; padding: 32px; color: #09090b; }
    .card { border: 2px solid #09090b; border-radius: 20px; padding: 28px; max-width: 520px; margin: 0 auto; }
    .brand { font-size: 20px; font-weight: 900; letter-spacing: -0.02em; }
    .sub { font-size: 12px; color: #52525b; margin-top: 4px; }
    .code { font-family: ui-monospace, monospace; font-size: 15px; font-weight: 700; background: #f4f4f5; padding: 14px; border-radius: 12px; word-break: break-all; margin: 16px 0; }
    .warn { font-size: 12px; line-height: 1.5; color: #3f3f46; border-top: 1px solid #e4e4e7; padding-top: 12px; }
  </style>
</head>
<body>
  <div class="card">
    <div class="brand">Sahfee &mdash; Passport Recovery Card</div>
    <div class="sub">Zero-Account Ownership Backup &bull; Vault ID: ${safeVault}</div>
    <div class="code">${safeCode}</div>
    <div class="warn">
      <strong>Keep this card private and safe.</strong> Anyone with this code can restore control of your verified Sahfee photos, issue transfers, or delete your proofs on a new device. Sahfee stores no email or password and cannot recover this code for you.
    </div>
  </div>
  <script>window.onload = function () { window.print(); };</script>
</body>
</html>`);
    win.document.close();
  };

  return (
    <div className="flex flex-col gap-4">
      <button
        type="button"
        onClick={onBack}
        className="self-start min-h-[44px] inline-flex items-center gap-1.5 text-xs font-semibold text-zinc-400 hover:text-white transition cursor-pointer"
      >
        <ArrowLeft className="w-4 h-4" />
        <span>Back to Settings</span>
      </button>

      <div className="rounded-2xl bg-white/[0.04] border border-emerald-500/30 p-4 flex flex-col items-center gap-3 text-center">
        <div className="flex items-center gap-1.5 text-emerald-400 text-xs font-bold">
          <ShieldCheck className="w-4 h-4" />
          <span>Sahfee Passport Recovery Card</span>
        </div>

        <div className="bg-white p-2.5 rounded-2xl">
          <QRCodeImage value={qrPayload} size={160} label="Sahfee Recovery Card QR Code" />
        </div>

        <div className="w-full rounded-xl bg-black/60 border border-white/10 p-3 text-left">
          <p className="text-[10px] uppercase tracking-wider text-zinc-400 font-semibold mb-1">
            Backup Code {vaultId ? `• ${vaultId}` : ""}
          </p>
          <p className="font-mono text-xs text-emerald-300 break-all leading-relaxed select-all">
            {recoveryCode}
          </p>
        </div>

        <p className="text-[11px] text-zinc-400 leading-relaxed">
          Keep this card somewhere private. If you lose your phone, scan or enter this code on a new device to restore control of all your verified Sahfee photos.
        </p>

        <div className="w-full grid grid-cols-2 gap-2 pt-1">
          <button
            type="button"
            onClick={handleCopy}
            className="min-h-[44px] inline-flex items-center justify-center gap-1.5 rounded-xl bg-white/10 hover:bg-white/15 text-xs font-bold text-white transition cursor-pointer"
          >
            {copied ? (
              <>
                <Check className="w-4 h-4 text-emerald-400" />
                <span>Copied</span>
              </>
            ) : (
              <>
                <Copy className="w-4 h-4" />
                <span>Copy Code</span>
              </>
            )}
          </button>
          <button
            type="button"
            onClick={handlePrint}
            className="min-h-[44px] inline-flex items-center justify-center gap-1.5 rounded-xl bg-emerald-500 hover:bg-emerald-400 text-xs font-bold text-zinc-950 transition cursor-pointer"
          >
            <Download className="w-4 h-4" />
            <span>Print Card</span>
          </button>
        </div>
      </div>
    </div>
  );
}
