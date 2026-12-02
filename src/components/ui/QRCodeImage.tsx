"use client";

import React, { useEffect, useState } from "react";
import QRCode from "qrcode";

interface QRCodeImageProps {
  value: string;
  size?: number;
  label?: string;
  className?: string;
}

/**
 * Renders a real, scannable ISO-18004 QR code PNG for iOS/Android cameras.
 */
export function QRCodeImage({
  value,
  size = 208,
  label = "Scannable QR code",
  className = "",
}: QRCodeImageProps) {
  const [dataUrl, setDataUrl] = useState<string>("");
  const [error, setError] = useState<boolean>(false);

  useEffect(() => {
    let active = true;
    if (!value) return;

    QRCode.toDataURL(value, {
      width: size,
      margin: 2,
      errorCorrectionLevel: "M",
      color: {
        dark: "#09090b",
        light: "#ffffff",
      },
    })
      .then((url) => {
        if (active) {
          setDataUrl(url);
          setError(false);
        }
      })
      .catch(() => {
        if (active) setError(true);
      });

    return () => {
      active = false;
    };
  }, [value, size]);

  if (error) {
    return (
      <div
        style={{ width: size, height: size }}
        className={`flex items-center justify-center rounded-2xl bg-zinc-100 text-xs text-zinc-600 p-4 text-center ${className}`}
      >
        Unable to render QR code
      </div>
    );
  }

  if (!dataUrl) {
    return (
      <div
        style={{ width: size, height: size }}
        className={`rounded-2xl bg-zinc-200 animate-pulse ${className}`}
        aria-label="Generating QR code"
      />
    );
  }

  return (
    // eslint-disable-next-line @next/next/no-img-element
    <img
      src={dataUrl}
      width={size}
      height={size}
      alt={label}
      className={`rounded-xl block ${className}`}
    />
  );
}
