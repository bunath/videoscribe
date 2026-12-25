import { describe, it, expect } from "vitest";
import {
  previewQualityScale,
  computePreviewResolution,
  PREVIEW_MAX_DIMENSION,
} from "./preview-resolution";

describe("previewQualityScale", () => {
  it("returns fixed multipliers for explicit levels", () => {
    expect(previewQualityScale("full", 1920, 1080)).toBe(1);
    expect(previewQualityScale("half", 1920, 1080)).toBe(0.5);
    expect(previewQualityScale("quarter", 1920, 1080)).toBe(0.25);
  });

  it("auto halves 720p and above: 1280x720, 1920x1080 and 3840x2160", () => {
    expect(previewQualityScale("auto", 1280, 720)).toBe(0.5);
    expect(previewQualityScale("auto", 1920, 1080)).toBe(0.5);
    expect(previewQualityScale("auto", 3840, 2160)).toBe(0.5);
  });

  it("auto halves portrait 720p and above", () => {
    expect(previewQualityScale("auto", 720, 1280)).toBe(0.5);
    expect(previewQualityScale("auto", 1080, 1920)).toBe(0.5);
  });

  it("auto stays full for small projects below 720p", () => {
    expect(previewQualityScale("auto", 640, 360)).toBe(1);
    expect(previewQualityScale("auto", 1279, 720)).toBe(1);
  });

  it("composes with computePreviewResolution to halve a 1080p render target", () => {
    const scale = previewQualityScale("half", 1920, 1080);
    const res = computePreviewResolution(
      1920,
      1080,
      PREVIEW_MAX_DIMENSION * scale,
    );
    expect(res.width).toBe(960);
    expect(res.height).toBe(540);
  });

  it("auto composes with computePreviewResolution to halve a 1080p render target", () => {
    const scale = previewQualityScale("auto", 1920, 1080);
    const res = computePreviewResolution(
      1920,
      1080,
      PREVIEW_MAX_DIMENSION * scale,
    );
    expect(res.width).toBe(960);
    expect(res.height).toBe(540);
  });

  it("auto stays full on a GPU backend: compositing is cheap there", () => {
    expect(previewQualityScale("auto", 1920, 1080, "webgpu")).toBe(1);
    expect(previewQualityScale("auto", 1280, 720, "webgpu")).toBe(1);
    expect(previewQualityScale("auto", 3840, 2160, "webgpu")).toBe(1);
  });

  it("auto halves on a software backend, like the default", () => {
    expect(previewQualityScale("auto", 1920, 1080, "canvas2d")).toBe(0.5);
    expect(previewQualityScale("auto", 640, 360, "canvas2d")).toBe(1);
  });

  it("explicit levels ignore the backend", () => {
    expect(previewQualityScale("full", 1920, 1080, "canvas2d")).toBe(1);
    expect(previewQualityScale("half", 1920, 1080, "webgpu")).toBe(0.5);
    expect(previewQualityScale("quarter", 1920, 1080, "webgpu")).toBe(0.25);
  });

  it("auto on a GPU backend composes to a full 1080p render target", () => {
    const scale = previewQualityScale("auto", 1920, 1080, "webgpu");
    const res = computePreviewResolution(
      1920,
      1080,
      PREVIEW_MAX_DIMENSION * scale,
    );
    expect(res.width).toBe(1920);
    expect(res.height).toBe(1080);
  });

});
