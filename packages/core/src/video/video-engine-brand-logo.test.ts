import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import type { Project } from "../types/project";

function projectWithLogo(overrides: Record<string, unknown> = {}): Project {
  return {
    id: "brand-logo-project",
    name: "Brand logo",
    createdAt: 1,
    modifiedAt: 1,
    settings: { width: 1920, height: 1080, frameRate: 30, sampleRate: 48000, channels: 2 },
    mediaLibrary: {
      items: [
        {
          id: "logo",
          name: "logo.png",
          type: "image",
          blob: new Blob(["logo"]),
          fileHandle: null,
          thumbnailUrl: null,
          waveformData: null,
          metadata: { duration: 0, width: 400, height: 200, frameRate: 0, codec: "png", sampleRate: 0, channels: 0, fileSize: 4 },
        },
      ],
    },
    timeline: { tracks: [], subtitles: [], markers: [], duration: 0 },
    brandKit: {
      name: "Acme",
      colors: ["#112233"],
      titleFont: "Inter",
      logo: { mediaId: "logo", position: "bottom-right", size: 10, enabled: true },
      ...overrides,
    },
  };
}

describe("VideoEngine brand logo overlay", () => {
  // The engine module graph is large: importing it once here keeps the
  // per-test timeout for the assertions themselves. Each test still gets a
  // fresh engine, so the still cache never leaks between tests.
  let VideoEngineCtor: new () => {
    renderBrandLogo(
      context: OffscreenCanvasRenderingContext2D,
      project: Project,
      width: number,
      height: number,
    ): Promise<void>;
  };
  beforeAll(async () => {
    vi.stubGlobal("self", {
      onmessage: null,
      postMessage: vi.fn(),
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
    });
    const { VideoEngine } = await import("./video-engine");
    VideoEngineCtor = VideoEngine as unknown as typeof VideoEngineCtor;
  }, 30000);

  afterEach(() => {
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  });

  function engine() {
    return new VideoEngineCtor();
  }

  it("draws the logo once at the kit corner and size, then reuses the decode", async () => {
    const bitmap = { width: 400, height: 200 } as ImageBitmap;
    const createImageBitmap = vi.fn(async () => bitmap);
    vi.stubGlobal("createImageBitmap", createImageBitmap);
    const videoEngine = engine();
    const ctx = { drawImage: vi.fn() } as unknown as OffscreenCanvasRenderingContext2D;
    const project = projectWithLogo();

    await videoEngine.renderBrandLogo(ctx, project, 1920, 1080);
    await videoEngine.renderBrandLogo(ctx, project, 1920, 1080);

    expect(createImageBitmap).toHaveBeenCalledTimes(1);
    expect(ctx.drawImage).toHaveBeenCalledTimes(2);
    expect(ctx.drawImage).toHaveBeenCalledWith(bitmap, 1920 - 38.4 - 192, 1080 - 38.4 - 96, 192, 96);
  });

  it("draws nothing without a kit, with a disabled logo or with a missing logo media item", async () => {
    const createImageBitmap = vi.fn(async () => ({ width: 400, height: 200 }) as ImageBitmap);
    vi.stubGlobal("createImageBitmap", createImageBitmap);
    const videoEngine = engine();
    const ctx = { drawImage: vi.fn() } as unknown as OffscreenCanvasRenderingContext2D;

    const { brandKit: _brandKit, ...noKitProject } = projectWithLogo();
    await videoEngine.renderBrandLogo(ctx, noKitProject, 1920, 1080);
    await videoEngine.renderBrandLogo(ctx, projectWithLogo({ logo: { mediaId: "logo", position: "top-left", size: 10, enabled: false } }), 1920, 1080);
    await videoEngine.renderBrandLogo(ctx, projectWithLogo({ logo: { mediaId: "gone", position: "top-left", size: 10, enabled: true } }), 1920, 1080);

    expect(ctx.drawImage).not.toHaveBeenCalled();
    expect(createImageBitmap).not.toHaveBeenCalled();
  });

  it("skips a logo that cannot be decoded instead of failing the frame", async () => {
    vi.stubGlobal("createImageBitmap", vi.fn(async () => { throw new Error("decode failed"); }));
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    const videoEngine = engine();
    const ctx = { drawImage: vi.fn() } as unknown as OffscreenCanvasRenderingContext2D;

    await expect(videoEngine.renderBrandLogo(ctx, projectWithLogo(), 1920, 1080)).resolves.toBeUndefined();
    expect(ctx.drawImage).not.toHaveBeenCalled();
    expect(warn).toHaveBeenCalled();
  });
});
