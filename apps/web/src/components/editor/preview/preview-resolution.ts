export const PREVIEW_MAX_DIMENSION = 1920;

export function computePreviewResolution(
  width: number,
  height: number,
  maxDimension: number = PREVIEW_MAX_DIMENSION,
): { width: number; height: number; scale: number } {
  if (width <= 0 || height <= 0) {
    return {
      width: Math.max(1, Math.round(width)),
      height: Math.max(1, Math.round(height)),
      scale: 1,
    };
  }

  const longest = Math.max(width, height);
  const scale = longest > maxDimension ? maxDimension / longest : 1;

  return {
    width: Math.max(1, Math.round(width * scale)),
    height: Math.max(1, Math.round(height * scale)),
    scale,
  };
}

export type PreviewQuality = "auto" | "full" | "half" | "quarter";

export const PREVIEW_QUALITY_OPTIONS: {
  value: PreviewQuality;
  label: string;
}[] = [
  { value: "auto", label: "Auto" },
  { value: "full", label: "Full" },
  { value: "half", label: "½" },
  { value: "quarter", label: "¼" },
];

export function previewQualityScale(
  quality: PreviewQuality,
  width: number,
  height: number,
  backend: "webgpu" | "canvas2d" = "canvas2d",
): number {
  switch (quality) {
    case "full":
      return 1;
    case "half":
      return 0.5;
    case "quarter":
      return 0.25;
    case "auto":
    default:
      // A GPU backend composites at full resolution cheaply, so auto keeps
      // it. The software path halves 720p and above (1080p -> 960x540):
      // Canvas2D compositing at full resolution is too slow for smooth
      // playback. Export is unaffected (it never uses this scale).
      if (backend === "webgpu") return 1;
      return Math.max(width, height) >= 1280 ? 0.5 : 1;
  }
}
