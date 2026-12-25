import { afterEach, describe, expect, it, vi } from "vitest";
import {
  detectPreviewAcceleration,
  resetPreviewAccelerationCache,
  resolvePreviewRenderer,
} from "./preview-acceleration";

afterEach(() => {
  vi.unstubAllGlobals();
  resetPreviewAccelerationCache();
});

describe("detectPreviewAcceleration", () => {
  it("reports no adapter when the WebGPU API is missing", async () => {
    vi.stubGlobal("navigator", {});
    const result = await detectPreviewAcceleration();
    expect(result.webgpu).toBe(false);
    expect(result.reason).toBe("no-gpu-api");
    expect(result.hardwareDecode).toBe(false);
  });

  it("reports no adapter when requestAdapter returns null", async () => {
    vi.stubGlobal("navigator", {
      gpu: { requestAdapter: async () => null },
    });
    const result = await detectPreviewAcceleration();
    expect(result.webgpu).toBe(false);
    expect(result.reason).toBe("no-adapter");
  });

  it("reports a software adapter and never uses it", async () => {
    vi.stubGlobal("navigator", {
      gpu: {
        requestAdapter: async () => ({
          info: { isFallbackAdapter: true },
        }),
      },
    });
    const result = await detectPreviewAcceleration();
    expect(result.webgpu).toBe(false);
    expect(result.reason).toBe("software-adapter");
  });

  it("reports a hardware adapter when one is returned", async () => {
    vi.stubGlobal("navigator", {
      gpu: { requestAdapter: async () => ({}) },
    });
    const result = await detectPreviewAcceleration();
    expect(result.webgpu).toBe(true);
    expect(result.reason).toBe("hardware");
  });

  it("reports hardware decode when the decoder probe passes", async () => {
    vi.stubGlobal("navigator", {
      gpu: { requestAdapter: async () => ({}) },
    });
    vi.stubGlobal("VideoDecoder", {
      isConfigSupported: async () => ({ supported: true }),
    });
    const result = await detectPreviewAcceleration();
    expect(result.hardwareDecode).toBe(true);
  });

  it("reports no hardware decode when the decoder probe fails", async () => {
    vi.stubGlobal("navigator", {
      gpu: { requestAdapter: async () => ({}) },
    });
    vi.stubGlobal("VideoDecoder", {
      isConfigSupported: async () => ({ supported: false }),
    });
    const result = await detectPreviewAcceleration();
    expect(result.hardwareDecode).toBe(false);
  });

  it("reports no hardware decode when the decoder probe throws", async () => {
    vi.stubGlobal("navigator", {
      gpu: { requestAdapter: async () => ({}) },
    });
    vi.stubGlobal("VideoDecoder", {
      isConfigSupported: async () => {
        throw new Error("no decoder");
      },
    });
    const result = await detectPreviewAcceleration();
    expect(result.hardwareDecode).toBe(false);
  });

  it("probes the adapter once per session and caches the result", async () => {
    const requestAdapter = vi.fn(async () => ({}));
    vi.stubGlobal("navigator", { gpu: { requestAdapter } });
    const first = await detectPreviewAcceleration();
    const second = await detectPreviewAcceleration();
    expect(first).toEqual(second);
    expect(requestAdapter).toHaveBeenCalledTimes(1);
  });

  it("probes again after the cache is reset", async () => {
    const requestAdapter = vi.fn(async () => ({}));
    vi.stubGlobal("navigator", { gpu: { requestAdapter } });
    await detectPreviewAcceleration();
    resetPreviewAccelerationCache();
    await detectPreviewAcceleration();
    expect(requestAdapter).toHaveBeenCalledTimes(2);
  });
});

describe("resolvePreviewRenderer", () => {
  const hardwareProbe = {
    webgpu: true,
    hardwareDecode: true,
    reason: "hardware" as const,
  };
  const softwareProbe = {
    webgpu: false,
    hardwareDecode: false,
    reason: "no-adapter" as const,
  };

  it("uses Canvas2D when hardware acceleration is off", () => {
    expect(
      resolvePreviewRenderer({
        hardwareAcceleration: false,
        gpuUnavailable: false,
        probe: hardwareProbe,
      }),
    ).toBe("canvas2d");
  });

  it("never downgrades a working WebGPU renderer", () => {
    expect(
      resolvePreviewRenderer({
        hardwareAcceleration: true,
        gpuUnavailable: false,
        probe: softwareProbe,
        currentType: "webgpu",
      }),
    ).toBe("webgpu");
  });

  it("uses Canvas2D when the GPU was marked unavailable", () => {
    expect(
      resolvePreviewRenderer({
        hardwareAcceleration: true,
        gpuUnavailable: true,
        probe: hardwareProbe,
      }),
    ).toBe("canvas2d");
  });

  it("uses the probe result when it is known", () => {
    expect(
      resolvePreviewRenderer({
        hardwareAcceleration: true,
        gpuUnavailable: false,
        probe: hardwareProbe,
      }),
    ).toBe("webgpu");
    expect(
      resolvePreviewRenderer({
        hardwareAcceleration: true,
        gpuUnavailable: false,
        probe: softwareProbe,
      }),
    ).toBe("canvas2d");
  });

  it("falls back to the API presence check while the probe is pending", () => {
    vi.stubGlobal("navigator", { gpu: {} });
    expect(
      resolvePreviewRenderer({
        hardwareAcceleration: true,
        gpuUnavailable: false,
        probe: null,
      }),
    ).toBe("webgpu");
    vi.stubGlobal("navigator", {});
    expect(
      resolvePreviewRenderer({
        hardwareAcceleration: true,
        gpuUnavailable: false,
        probe: null,
      }),
    ).toBe("canvas2d");
  });
});
