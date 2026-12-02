import React from "react";
import { AlertCircle, RefreshCw, CameraOff, WifiOff } from "@/components/icons/Icons";

interface SkeletonProps {
  className?: string;
}

export function Skeleton({ className = "h-4 w-full" }: SkeletonProps) {
  return (
    <div
      className={`animate-pulse rounded-xl bg-zinc-800/60 backdrop-blur-sm ${className}`}
      aria-hidden="true"
    />
  );
}

interface EmptyStateProps {
  title: string;
  description: string;
  actionLabel?: string;
  onAction?: () => void;
  icon?: React.ReactNode;
}

export function EmptyState({
  title,
  description,
  actionLabel,
  onAction,
  icon,
}: EmptyStateProps) {
  return (
    <div className="flex flex-col items-center justify-center p-8 text-center rounded-2xl border border-dashed border-zinc-800 bg-zinc-900/30">
      <div className="mb-4 flex h-14 w-14 items-center justify-center rounded-2xl bg-zinc-800/80 text-zinc-400">
        {icon || <AlertCircle className="w-7 h-7" />}
      </div>
      <h3 className="text-lg font-semibold text-zinc-100">{title}</h3>
      <p className="mt-1 text-sm text-zinc-400 max-w-sm">{description}</p>
      {actionLabel && onAction && (
        <button
          onClick={onAction}
          className="mt-6 inline-flex items-center justify-center rounded-xl bg-emerald-500 px-5 py-2.5 text-sm font-semibold text-zinc-950 transition hover:bg-emerald-400 active:scale-98 shadow-sm cursor-pointer"
        >
          {actionLabel}
        </button>
      )}
    </div>
  );
}

interface ErrorStateProps {
  title?: string;
  message: string;
  remedyHint?: string;
  onRetry?: () => void;
  retryLabel?: string;
  onSecondaryAction?: () => void;
  secondaryLabel?: string;
}

export function ErrorState({
  title = "Something went wrong",
  message,
  remedyHint,
  onRetry,
  retryLabel = "Try Again",
  onSecondaryAction,
  secondaryLabel,
}: ErrorStateProps) {
  return (
    <div className="rounded-2xl border border-red-500/20 bg-red-950/20 p-6 text-left">
      <div className="flex items-start gap-3">
        <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-red-500/10 text-red-400">
          <AlertCircle className="w-5 h-5" />
        </div>
        <div className="flex-1">
          <h4 className="text-base font-semibold text-red-200">{title}</h4>
          <p className="mt-1 text-sm text-red-300/80">{message}</p>
          {remedyHint && (
            <p className="mt-2 text-xs font-medium text-red-400/90 bg-red-950/40 p-2.5 rounded-lg border border-red-500/10">
              💡 {remedyHint}
            </p>
          )}
          <div className="mt-4 flex flex-wrap items-center gap-2">
            {onRetry && (
              <button
                onClick={onRetry}
                className="inline-flex items-center gap-2 rounded-xl bg-red-500/20 px-4 py-2 text-xs font-semibold text-red-200 hover:bg-red-500/30 active:scale-98 transition cursor-pointer"
              >
                <RefreshCw className="w-3.5 h-3.5" />
                {retryLabel}
              </button>
            )}
            {onSecondaryAction && secondaryLabel && (
              <button
                onClick={onSecondaryAction}
                className="inline-flex items-center gap-2 rounded-xl bg-emerald-500 px-4 py-2 text-xs font-bold text-zinc-950 hover:bg-emerald-400 active:scale-98 transition cursor-pointer"
              >
                {secondaryLabel}
              </button>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}

interface PermissionDeniedStateProps {
  onRetry: () => void;
  onFallbackAction?: () => void;
  fallbackActionLabel?: string;
}

export function PermissionDeniedState({
  onRetry,
  onFallbackAction,
  fallbackActionLabel,
}: PermissionDeniedStateProps) {
  return (
    <div className="rounded-2xl border border-amber-500/20 bg-amber-950/20 p-6 text-center">
      <div className="mx-auto flex h-14 w-14 items-center justify-center rounded-2xl bg-amber-500/10 text-amber-400">
        <CameraOff className="w-7 h-7" />
      </div>
      <h3 className="mt-4 text-lg font-semibold text-amber-200">Camera Access Blocked</h3>
      <p className="mt-2 text-sm text-amber-300/80 max-w-md mx-auto">
        Sahfee requires camera access to prove physical possession of the item and detect marketplace photo theft.
      </p>
      <div className="mt-4 text-xs text-zinc-400 bg-zinc-900/80 p-3 rounded-xl border border-zinc-800 text-left max-w-sm mx-auto">
        <p className="font-semibold text-zinc-300 mb-1">How to enable on iPhone / Safari:</p>
        <ol className="list-decimal list-inside space-y-1 text-zinc-400">
          <li>Tap the <strong>aA</strong> or lock icon in the Safari address bar.</li>
          <li>Tap <strong>Website Settings</strong> &gt; set <strong>Camera</strong> to <strong>Allow</strong>.</li>
          <li>Tap the button below or reload.</li>
        </ol>
      </div>
      <div className="mt-5 flex flex-wrap items-center justify-center gap-3">
        <button
          onClick={onRetry}
          className="inline-flex items-center gap-2 rounded-xl bg-amber-500 px-4 py-2.5 text-xs font-semibold text-zinc-950 hover:bg-amber-400 active:scale-98 transition cursor-pointer"
        >
          <RefreshCw className="w-3.5 h-3.5" />
          Grant Camera Permission
        </button>
        {onFallbackAction && fallbackActionLabel && (
          <button
            onClick={onFallbackAction}
            className="inline-flex items-center gap-2 rounded-xl bg-emerald-500 px-4 py-2.5 text-xs font-bold text-zinc-950 hover:bg-emerald-400 active:scale-98 transition cursor-pointer"
          >
            {fallbackActionLabel}
          </button>
        )}
      </div>
    </div>
  );
}

export function OfflineNotice() {
  return (
    <div className="flex items-center gap-2.5 rounded-xl bg-zinc-900 border border-zinc-800 px-3.5 py-2 text-xs text-zinc-300">
      <WifiOff className="w-4 h-4 text-amber-400 shrink-0" />
      <span>Offline mode: You can still review cached verified passports.</span>
    </div>
  );
}
