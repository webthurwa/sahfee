"use client";

import React, { useEffect, useSyncExternalStore } from "react";
import { WifiOff } from "@/components/icons/Icons";

function subscribeOnline(callback: () => void) {
  if (typeof window === "undefined") return () => {};
  window.addEventListener("online", callback);
  window.addEventListener("offline", callback);
  return () => {
    window.removeEventListener("online", callback);
    window.removeEventListener("offline", callback);
  };
}

function getOnlineSnapshot() {
  return typeof navigator !== "undefined" ? navigator.onLine : true;
}

function getOnlineServerSnapshot() {
  return true;
}

export function ServiceWorkerRegister() {
  const isOnline = useSyncExternalStore(
    subscribeOnline,
    getOnlineSnapshot,
    getOnlineServerSnapshot
  );

  useEffect(() => {
    if (typeof window !== "undefined" && "serviceWorker" in navigator) {
      window.addEventListener("load", () => {
        navigator.serviceWorker
          .register("/sw.js")
          .then((reg) => {
            console.log("Sahfee PWA Service Worker registered with scope:", reg.scope);
          })
          .catch((err) => {
            console.warn("Service worker registration failed:", err);
          });
      });
    }
  }, []);

  if (isOnline) return null;

  return (
    <div
      role="status"
      aria-live="polite"
      className="fixed bottom-4 left-4 right-4 z-50 mx-auto max-w-md rounded-2xl bg-amber-500/95 text-zinc-950 px-4 py-3 shadow-2xl backdrop-blur-md flex items-center justify-between border border-amber-400 font-medium text-xs animate-in fade-in slide-in-from-bottom-2 duration-300"
    >
      <div className="flex items-center gap-2.5">
        <WifiOff className="w-4 h-4 text-zinc-950 shrink-0" />
        <div>
          <p className="font-bold">Offline: Showing cached proof</p>
          <p className="text-[11px] text-zinc-900">Cached proofs in local vault remain accessible.</p>
        </div>
      </div>
      <span className="text-[10px] font-mono uppercase tracking-wider bg-black/10 px-2 py-1 rounded-lg">
        Vault
      </span>
    </div>
  );
}
