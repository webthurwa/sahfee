"use client";

import React from "react";
import { CameraIcon, ShieldCheck, QrCode } from "@/components/icons/Icons";

export function HowItWorks() {
  const steps = [
    {
      num: "01",
      title: "Capture 1 Live Anchor Shot",
      desc: "Select up to 8 gallery photos (or shoot live) and confirm physical possession with 1 quick live anchor shot right in your browser—or natively in the Sahfee Android app.",
      icon: <CameraIcon className="w-5 h-5 text-emerald-400" />,
    },
    {
      num: "02",
      title: "Share Clean Photos Anywhere",
      desc: "Post watermark-free photos to WhatsApp, Facebook Marketplace, Jiji, or OfferUp with invisible Ed25519 protection and zero raw photo storage.",
      icon: <ShieldCheck className="w-5 h-5 text-emerald-400" />,
    },
    {
      num: "03",
      title: "Instant Verification & Handover",
      desc: "Buyers verify any listing screenshot in seconds to catch stolen photos—and claim ownership with a 1-time QR or 6-digit delivery PIN at handover.",
      icon: <QrCode className="w-5 h-5 text-emerald-400" />,
    },
  ];

  return (
    <section id="how-it-works" className="w-full py-10 border-t border-white/5">
      <div className="max-w-4xl mx-auto px-4">
        <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
          {steps.map((step) => (
            <div
              key={step.num}
              className="rounded-3xl border border-white/10 bg-zinc-950 p-5 flex flex-col gap-3"
            >
              <div className="flex items-center justify-between">
                <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-emerald-500/10 border border-emerald-500/20">
                  {step.icon}
                </div>
                <span className="text-sm font-black font-mono text-zinc-600">{step.num}</span>
              </div>
              <h2 className="text-sm font-bold text-white">{step.title}</h2>
              <p className="text-xs text-zinc-400 leading-relaxed">{step.desc}</p>
            </div>
          ))}
        </div>
      </div>
    </section>
  );
}
