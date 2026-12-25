import {
  isSoftwareGpuAdapter,
  isWebGPUSupported,
  requestRenderAdapter,
  type RendererType,
} from "./renderer-factory";

/**
 * What the preview backend probe found on this machine. The probe runs once
 * per session and its result is cached: a missing adapter will not appear
 * later in the same session, and a hung GPU process must not stall every
 * renderer creation with its own adapter request.
 */
export type PreviewAccelerationReason =
  | "hardware"
  | "no-gpu-api"
  | "no-adapter"
  | "software-adapter";

export interface PreviewAcceleration {
  /** A hardware WebGPU adapter answered the probe. */
  webgpu: boolean;
  /** Hardware video decoding answered the probe for the common H.264 config. */
  hardwareDecode: boolean;
  reason: PreviewAccelerationReason;
}

async function probeHardwareDecode(): Promise<boolean> {
  const decoder = (
    globalThis as {
      VideoDecoder?: {
        isConfigSupported(config: {
          codec: string;
          codedWidth: number;
          codedHeight: number;
          hardwareAcceleration: string;
        }): Promise<{ supported?: boolean }>;
      };
    }
  ).VideoDecoder;
  if (!decoder?.isConfigSupported) return false;
  try {
    const support = await decoder.isConfigSupported({
      codec: "avc1.640028",
      codedWidth: 1920,
      codedHeight: 1080,
      hardwareAcceleration: "prefer-hardware",
    });
    return support?.supported === true;
  } catch {
    return false;
  }
}

async function probe(): Promise<PreviewAcceleration> {
  const [adapter, hardwareDecode] = await Promise.all([
    isWebGPUSupported() ? requestRenderAdapter() : Promise.resolve(null),
    probeHardwareDecode(),
  ]);
  if (!isWebGPUSupported()) {
    return { webgpu: false, hardwareDecode, reason: "no-gpu-api" };
  }
  if (!adapter) {
    return { webgpu: false, hardwareDecode, reason: "no-adapter" };
  }
  if (isSoftwareGpuAdapter(adapter)) {
    return { webgpu: false, hardwareDecode, reason: "software-adapter" };
  }
  return { webgpu: true, hardwareDecode, reason: "hardware" };
}

let cached: Promise<PreviewAcceleration> | null = null;

/** Runtime probe of the preview acceleration available on this machine. */
export function detectPreviewAcceleration(): Promise<PreviewAcceleration> {
  cached ??= probe();
  return cached;
}

/** Drops the cached probe result (tests only). */
export function resetPreviewAccelerationCache(): void {
  cached = null;
}

/**
 * Picks the preview backend from the user preference, the remembered GPU
 * state, and the probe result. A working WebGPU renderer is never
 * downgraded: the probe may have run while the GPU process was busy.
 */
export function resolvePreviewRenderer(options: {
  hardwareAcceleration: boolean;
  gpuUnavailable: boolean;
  probe: PreviewAcceleration | null;
  currentType?: string | null;
}): RendererType {
  if (!options.hardwareAcceleration) return "canvas2d";
  if (options.currentType === "webgpu") return "webgpu";
  if (options.gpuUnavailable) return "canvas2d";
  if (options.probe) return options.probe.webgpu ? "webgpu" : "canvas2d";
  return isWebGPUSupported() ? "webgpu" : "canvas2d";
}
