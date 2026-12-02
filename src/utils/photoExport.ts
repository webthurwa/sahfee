/**
 * Universal Cross-Platform Photo Export Utility
 * 
 * Supports:
 * - iOS Safari & PWA (Native iOS Share Sheet -> "Save Image" to Apple Photos Camera Roll)
 * - Android Chrome & PWA (Android Sharesheet -> Gallery / Google Photos / Direct to Marketplace)
 * - macOS & Windows Desktop (Direct file download to Downloads/Pictures)
 * - Embedded in-app browsers (Instagram, FB Messenger, TikTok) via long-press preview fallback
 */

export interface ExportPhotoOptions {
  filename?: string;
  title?: string;
  text?: string;
  onFallbackNeeded?: () => void;
}

export interface ExportPhotoResult {
  success: boolean;
  method: "share" | "download" | "fallback_needed";
  error?: string;
}

/**
 * Converts a base64/dataURL string into a binary Blob
 */
export function dataUrlToBlob(dataUrl: string): Blob {
  const parts = dataUrl.split(",");
  const mimeMatch = parts[0].match(/:(.*?);/);
  const mime = mimeMatch ? mimeMatch[1] : "image/jpeg";
  const bstr = atob(parts[1]);
  let n = bstr.length;
  const u8arr = new Uint8Array(n);
  while (n--) {
    u8arr[n] = bstr.charCodeAt(n);
  }
  return new Blob([u8arr], { type: mime });
}

/**
 * Universally exports an image to the user's device photo library or downloads folder.
 */
export async function exportPhotoToDevice(
  imageDataUrl: string,
  options: ExportPhotoOptions = {}
): Promise<ExportPhotoResult> {
  const filename = options.filename || `sahfee-verified-${Date.now()}.jpg`;
  const title = options.title || "Sahfee Verified Item";
  const text =
    options.text ||
    "Official proof of physical possession verified on Sahfee (https://sahfee.tech)";

  try {
    const blob = dataUrlToBlob(imageDataUrl);
    const file = new File([blob], filename, { type: blob.type || "image/jpeg" });

    // Tier 1: Mobile Share Sheet (iOS Apple Photos & Android Gallery)
    if (
      typeof navigator !== "undefined" &&
      navigator.share &&
      navigator.canShare &&
      navigator.canShare({ files: [file] })
    ) {
      try {
        await navigator.share({
          files: [file],
          title,
          text,
        });
        return { success: true, method: "share" };
      } catch (err: unknown) {
        // User tapped 'Cancel' in the native share sheet
        if (err instanceof Error && err.name === "AbortError") {
          return { success: true, method: "share" };
        }
        // If navigator.share fails for another reason, fallback to download
        console.warn("navigator.share failed, falling back to download:", err);
      }
    }

    // Tier 2: Desktop & Android programmatic download (<a download>)
    if (typeof document !== "undefined") {
      const blobUrl = URL.createObjectURL(blob);
      const link = document.createElement("a");
      link.href = blobUrl;
      link.download = filename;
      link.rel = "noopener";
      document.body.appendChild(link);
      link.click();
      document.body.removeChild(link);

      // Clean up object URL after a short timeout
      setTimeout(() => URL.revokeObjectURL(blobUrl), 1500);
      return { success: true, method: "download" };
    }

    // Tier 3: If neither worked, signal that fallback long-press modal is needed
    if (options.onFallbackNeeded) {
      options.onFallbackNeeded();
    }
    return { success: false, method: "fallback_needed" };
  } catch (err) {
    console.error("exportPhotoToDevice error:", err);
    if (options.onFallbackNeeded) {
      options.onFallbackNeeded();
    }
    return {
      success: false,
      method: "fallback_needed",
      error: err instanceof Error ? err.message : "Export failed",
    };
  }
}
