/**
 * Sahfee Visual Anchor & Originality Matcher
 *
 * Zero-dependency visual object consistency checker used for:
 *  1. Verifying that gallery multi-select photos match the 2-second Live Anchor Shot
 *  2. Verifying that Live Challenge counter-proofs depict the same physical item
 *  3. Pure-JS JPEG/PNG dimension inspection for Forensic Originality scoring
 *
 * Optionally delegates to an external CLIP/MobileNet embedding service when
 * `SAHFEE_VISION_EMBEDDING_URL` is configured in production.
 */

import { comparePHashes } from "../phash/perceptualHash";
import type { VisualDescriptor } from "../proof/types";

export interface AnchorMatchEvaluation {
  /** Normalized 0..1 similarity score */
  score: number;
  /** Integer 0..100 percentage */
  scorePercent: number;
  verdict: "strong_match" | "detail_angle" | "mismatch";
  reason: string;
}

export interface ImageDimensions {
  width: number;
  height: number;
}

/**
 * Pure-JS binary parser to read real width/height from JPEG (SOF0/SOF2) or PNG (IHDR) headers.
 * Prevents clients from forging resolution claims during originality disputes.
 */
export function parseImageDimensions(bytes: Uint8Array): ImageDimensions | null {
  if (!bytes || bytes.length < 24) return null;

  // PNG: 89 50 4E 47 0D 0A 1A 0A ... IHDR width (bytes 16..19), height (bytes 20..23)
  if (
    bytes[0] === 0x89 &&
    bytes[1] === 0x50 &&
    bytes[2] === 0x4e &&
    bytes[3] === 0x47
  ) {
    const width =
      ((bytes[16] << 24) | (bytes[17] << 16) | (bytes[18] << 8) | bytes[19]) >>> 0;
    const height =
      ((bytes[20] << 24) | (bytes[21] << 16) | (bytes[22] << 8) | bytes[23]) >>> 0;
    if (width > 0 && height > 0) return { width, height };
    return null;
  }

  // JPEG: FF D8 ... scan for SOF0 (C0), SOF1 (C1), SOF2 (C2), SOF3 (C3)
  if (bytes[0] === 0xff && bytes[1] === 0xd8) {
    let offset = 2;
    while (offset + 9 < bytes.length) {
      if (bytes[offset] !== 0xff) break;
      while (offset < bytes.length && bytes[offset] === 0xff) offset++;
      if (offset >= bytes.length) break;
      const marker = bytes[offset++];
      if (marker === 0xd9 || marker === 0xda) break;
      if (marker === 0x01 || (marker >= 0xd0 && marker <= 0xd7)) continue;

      if (offset + 2 > bytes.length) break;
      const segLen = (bytes[offset] << 8) | bytes[offset + 1];
      if (segLen < 2 || offset + segLen > bytes.length) break;

      if (marker === 0xc0 || marker === 0xc1 || marker === 0xc2 || marker === 0xc3) {
        if (offset + 7 <= bytes.length) {
          const height = (bytes[offset + 3] << 8) | bytes[offset + 4];
          const width = (bytes[offset + 5] << 8) | bytes[offset + 6];
          if (width > 0 && height > 0) return { width, height };
        }
        break;
      }
      offset += segLen;
    }
  }

  return null;
}

/**
 * Extracts a compact VisualDescriptor from an RGBA pixel buffer (browser canvas or Android bitmap).
 */
export function extractVisualDescriptorFromRGBA(
  data: Uint8ClampedArray | Uint8Array,
  width: number,
  height: number,
  naturalWidth?: number,
  naturalHeight?: number
): VisualDescriptor {
  // 24 bins: 16 hue bins (chromatic pixels) + 8 grayscale luminance bins (achromatic pixels)
  const colorHistogram = new Array<number>(24).fill(0);
  const gridSums = new Array<number>(16).fill(0);
  const gridCounts = new Array<number>(16).fill(0);
  const edgeHistogram = new Array<number>(8).fill(0);

  const luma = new Float32Array(width * height);
  let totalPixels = 0;

  for (let y = 0; y < height; y++) {
    const gy = Math.min(3, Math.floor((y * 4) / height));
    for (let x = 0; x < width; x++) {
      const gx = Math.min(3, Math.floor((x * 4) / width));
      const idx = (y * width + x) * 4;
      const r = data[idx] / 255;
      const g = data[idx + 1] / 255;
      const b = data[idx + 2] / 255;

      const yLum = 0.299 * r + 0.587 * g + 0.114 * b;
      luma[y * width + x] = yLum;

      const cell = gy * 4 + gx;
      gridSums[cell] += yLum;
      gridCounts[cell] += 1;

      const max = Math.max(r, g, b);
      const min = Math.min(r, g, b);
      const delta = max - min;
      const sat = max === 0 ? 0 : delta / max;

      if (sat < 0.16 || max < 0.12) {
        const grayBin = Math.min(7, Math.floor(yLum * 8));
        colorHistogram[16 + grayBin] += 1;
      } else {
        let hue = 0;
        if (delta > 0) {
          if (max === r) hue = ((g - b) / delta) % 6;
          else if (max === g) hue = (b - r) / delta + 2;
          else hue = (r - g) / delta + 4;
          hue *= 60;
          if (hue < 0) hue += 360;
        }
        const hueBin = Math.min(15, Math.floor((hue / 360) * 16));
        colorHistogram[hueBin] += 1;
      }
      totalPixels++;
    }
  }

  // Sobel-lite gradient orientation histogram (8 orientation bins across 0..180 deg)
  let edgeTotal = 0;
  for (let y = 1; y < height - 1; y++) {
    for (let x = 1; x < width - 1; x++) {
      const gx =
        luma[y * width + (x + 1)] - luma[y * width + (x - 1)];
      const gy =
        luma[(y + 1) * width + x] - luma[(y - 1) * width + x];
      const mag = Math.hypot(gx, gy);
      if (mag > 0.04) {
        let angle = Math.atan2(gy, gx); // -pi..pi
        if (angle < 0) angle += Math.PI; // 0..pi
        const bin = Math.min(7, Math.floor((angle / Math.PI) * 8));
        edgeHistogram[bin] += mag;
        edgeTotal += mag;
      }
    }
  }

  const safeTotal = Math.max(1, totalPixels);
  const safeEdge = Math.max(1e-6, edgeTotal);

  return {
    colorHistogram: colorHistogram.map((v) => Math.round((v / safeTotal) * 10000) / 10000),
    spatialGrid: gridSums.map((s, i) =>
      Math.round((s / Math.max(1, gridCounts[i])) * 10000) / 10000
    ),
    edgeHistogram: edgeHistogram.map((v) => Math.round((v / safeEdge) * 10000) / 10000),
    width: naturalWidth ?? width,
    height: naturalHeight ?? height,
  };
}

/**
 * Browser helper: extracts a VisualDescriptor from an image Data URL using an offscreen 64x64 canvas.
 */
export async function extractVisualDescriptorFromDataUrl(
  dataUrl: string
): Promise<VisualDescriptor | null> {
  if (typeof window === "undefined" || typeof document === "undefined") {
    return null;
  }

  return new Promise((resolve) => {
    const img = new Image();
    img.crossOrigin = "anonymous";
    img.onload = () => {
      try {
        const size = 64;
        const canvas = document.createElement("canvas");
        canvas.width = size;
        canvas.height = size;
        const ctx = canvas.getContext("2d", { willReadFrequently: true });
        if (!ctx) {
          resolve(null);
          return;
        }
        ctx.drawImage(img, 0, 0, size, size);
        const imageData = ctx.getImageData(0, 0, size, size);
        resolve(
          extractVisualDescriptorFromRGBA(
            imageData.data,
            size,
            size,
            img.naturalWidth || img.width,
            img.naturalHeight || img.height
          )
        );
      } catch {
        resolve(null);
      }
    };
    img.onerror = () => resolve(null);
    img.src = dataUrl;
  });
}

function bhattacharyya(a: number[], b: number[]): number {
  const len = Math.min(a.length, b.length);
  if (len === 0) return 0;
  let sum = 0;
  for (let i = 0; i < len; i++) {
    sum += Math.sqrt(Math.max(0, a[i]) * Math.max(0, b[i]));
  }
  return Math.min(1, Math.max(0, sum));
}

function cosineSimilarity(a: number[], b: number[]): number {
  const len = Math.min(a.length, b.length);
  if (len === 0) return 0;
  let dot = 0;
  let magA = 0;
  let magB = 0;
  for (let i = 0; i < len; i++) {
    dot += a[i] * b[i];
    magA += a[i] * a[i];
    magB += b[i] * b[i];
  }
  const denom = Math.sqrt(magA) * Math.sqrt(magB);
  return denom > 0 ? Math.min(1, Math.max(0, dot / denom)) : 0;
}

export function isValidVisualDescriptor(d: unknown): d is VisualDescriptor {
  if (!d || typeof d !== "object") return false;
  const candidate = d as Partial<VisualDescriptor>;
  return (
    Array.isArray(candidate.colorHistogram) &&
    candidate.colorHistogram.length === 24 &&
    Array.isArray(candidate.spatialGrid) &&
    candidate.spatialGrid.length === 16 &&
    Array.isArray(candidate.edgeHistogram) &&
    candidate.edgeHistogram.length === 8
  );
}

/**
 * Compares two VisualDescriptors (plus optional pHash fallback) to determine whether
 * a gallery photo or live challenge photo plausibly depicts the same physical object.
 */
export function evaluateVisualAnchorMatch(params: {
  anchorDescriptor?: VisualDescriptor | null;
  candidateDescriptor?: VisualDescriptor | null;
  anchorPHash?: string;
  candidatePHash?: string;
}): AnchorMatchEvaluation {
  const { anchorDescriptor, candidateDescriptor, anchorPHash, candidatePHash } = params;

  let score: number;
  if (isValidVisualDescriptor(anchorDescriptor) && isValidVisualDescriptor(candidateDescriptor)) {
    const colorSim = bhattacharyya(
      anchorDescriptor.colorHistogram,
      candidateDescriptor.colorHistogram
    );
    const edgeSim = bhattacharyya(
      anchorDescriptor.edgeHistogram,
      candidateDescriptor.edgeHistogram
    );
    const spatialSim = cosineSimilarity(
      anchorDescriptor.spatialGrid,
      candidateDescriptor.spatialGrid
    );

    // Weighted fusion: color palette (50%) + edge structure (30%) + spatial layout (20%)
    score = colorSim * 0.5 + edgeSim * 0.3 + spatialSim * 0.2;

    if (anchorPHash && candidatePHash) {
      const pSim = comparePHashes(anchorPHash, candidatePHash).similarityPercent / 100;
      score = Math.max(score, score * 0.8 + pSim * 0.2);
    }
  } else if (anchorPHash && candidatePHash) {
    // Server-only fallback when descriptors were not supplied
    score = comparePHashes(anchorPHash, candidatePHash).similarityPercent / 100;
  } else {
    score = 0;
  }

  const clamped = Math.min(1, Math.max(0, score));
  const scorePercent = Math.round(clamped * 100);

  if (clamped >= 0.55) {
    return {
      score: clamped,
      scorePercent,
      verdict: "strong_match",
      reason: "Visual colors, edges, and layout match the Live Anchor Shot.",
    };
  }

  if (clamped >= 0.30) {
    return {
      score: clamped,
      scorePercent,
      verdict: "detail_angle",
      reason: "Different angle or close-up detail; linked transparently alongside the Live Anchor Shot.",
    };
  }

  return {
    score: clamped,
    scorePercent,
    verdict: "mismatch",
    reason:
      "This photo looks unrelated to your Live Anchor Shot. Retake the Live Anchor showing the main item clearly or remove the mismatched photo.",
  };
}

/**
 * Forensic Originality check for disputes:
 * A genuine photographer's original file almost always has strictly higher native pixel area
 * than a re-compressed marketplace download (e.g., Facebook's ~2048px cap).
 */
export function evaluateOriginalityAdvantage(params: {
  challengerDims?: ImageDimensions | null;
  targetDims?: ImageDimensions | null;
}): boolean {
  const { challengerDims, targetDims } = params;
  if (!challengerDims || !targetDims) return false;
  const challengerPixels = challengerDims.width * challengerDims.height;
  const targetPixels = targetDims.width * targetDims.height;
  if (targetPixels <= 0) return false;
  // Require at least 35% higher native pixel count to declare a forensic originality advantage
  return challengerPixels >= targetPixels * 1.35;
}
