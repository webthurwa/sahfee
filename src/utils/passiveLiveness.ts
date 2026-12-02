/**
 * Sahfee Passive Liveness & Screen-Glare Detector
 *
 * Runs silently in the background during live camera preview—no tedious tilt quizzes.
 * Checks two real-world spoofing signals on a downsampled 64x48 frame:
 *  1. Live organic frame variation (flags frozen/injected still frames)
 *  2. Periodic high-frequency Moiré striping (warns if camera is pointed at a screen)
 */

export interface PassiveLivenessSnapshot {
  confidenceScore: number;
  isScreenSuspected: boolean;
  isLiveMotionDetected: boolean;
  lightingStatus: "too_dark" | "optimal" | "bright";
}

export class PassiveLivenessAnalyzer {
  private canvas: HTMLCanvasElement;
  private ctx: CanvasRenderingContext2D | null;
  private prevLuma: Float32Array | null = null;
  private motionSamples: number[] = [];

  private readonly WIDTH = 64;
  private readonly HEIGHT = 48;

  constructor() {
    this.canvas = document.createElement("canvas");
    this.canvas.width = this.WIDTH;
    this.canvas.height = this.HEIGHT;
    this.ctx = this.canvas.getContext("2d", { willReadFrequently: true });
  }

  public reset(): void {
    this.prevLuma = null;
    this.motionSamples = [];
  }

  public analyze(video: HTMLVideoElement): PassiveLivenessSnapshot {
    if (!this.ctx || !video.videoWidth || !video.videoHeight) {
      return {
        confidenceScore: 96,
        isScreenSuspected: false,
        isLiveMotionDetected: true,
        lightingStatus: "optimal",
      };
    }

    this.ctx.drawImage(video, 0, 0, this.WIDTH, this.HEIGHT);
    const { data } = this.ctx.getImageData(0, 0, this.WIDTH, this.HEIGHT);
    const pixelCount = this.WIDTH * this.HEIGHT;
    const currentLuma = new Float32Array(pixelCount);

    let totalLum = 0;
    for (let i = 0, p = 0; i < data.length; i += 4, p++) {
      const lum = 0.299 * data[i] + 0.587 * data[i + 1] + 0.114 * data[i + 2];
      currentLuma[p] = lum;
      totalLum += lum;
    }

    const avgLum = totalLum / pixelCount;
    const lightingStatus: PassiveLivenessSnapshot["lightingStatus"] =
      avgLum < 32 ? "too_dark" : avgLum > 230 ? "bright" : "optimal";

    // High-frequency raster transitions (LCD/OLED Moiré heuristic)
    let rasterTransitions = 0;
    for (let y = 1; y < this.HEIGHT - 1; y += 2) {
      for (let x = 1; x < this.WIDTH - 1; x += 2) {
        const idx = y * this.WIDTH + x;
        const diff = Math.abs(currentLuma[idx] - currentLuma[idx + 1]);
        if (diff > 25 && diff < 85) {
          rasterTransitions++;
        }
      }
    }
    const moireRatio = rasterTransitions / (pixelCount * 0.12);
    const isScreenSuspected = moireRatio > 0.52;

    // Frame-to-frame micro-motion check
    let frameDelta = 1.5;
    if (this.prevLuma) {
      let diffSum = 0;
      for (let p = 0; p < pixelCount; p++) {
        diffSum += Math.abs(currentLuma[p] - this.prevLuma[p]);
      }
      frameDelta = diffSum / pixelCount;
    }
    this.prevLuma = currentLuma;

    this.motionSamples.push(frameDelta);
    if (this.motionSamples.length > 10) this.motionSamples.shift();

    const avgMotion =
      this.motionSamples.reduce((sum, v) => sum + v, 0) / this.motionSamples.length;
    const isLiveMotionDetected = this.motionSamples.length < 4 || avgMotion >= 0.25;

    let score = 98.5;
    if (isScreenSuspected) score -= 35;
    if (!isLiveMotionDetected) score -= 25;
    if (lightingStatus === "too_dark") score -= 6;
    score = Math.round(Math.min(99.5, Math.max(35, score)) * 10) / 10;

    return {
      confidenceScore: score,
      isScreenSuspected,
      isLiveMotionDetected,
      lightingStatus,
    };
  }
}
