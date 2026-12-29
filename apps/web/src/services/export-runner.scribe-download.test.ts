import { describe, it, expect, vi, beforeEach, afterEach, type MockInstance } from "vitest";
import { renderHook, act } from "@testing-library/react";
import type { Project, ExportResult } from "@openreel/core";

const { mockEngine, getExportEngineMock } = vi.hoisted(() => {
  const engine = {
    initialize: vi.fn().mockResolvedValue(undefined),
    exportVideo: vi.fn(),
    exportAudio: vi.fn(),
    cancel: vi.fn(),
  };
  return { mockEngine: engine, getExportEngineMock: vi.fn(() => engine) };
});

vi.mock("@openreel/core", () => ({
  getExportEngine: getExportEngineMock,
}));

type RunnerModule = typeof import("./export-runner");

function fakeProject(): Project {
  return {
    name: "My Movie",
    settings: { width: 1920, height: 1080, frameRate: 30 },
    timeline: { duration: 10 },
  } as unknown as Project;
}

type PostedExport = { type?: string; requestId?: string; name?: string; size?: number; blob?: Blob };

interface OpfsFake {
  opfsWritable: {
    seek: ReturnType<typeof vi.fn>;
    write: ReturnType<typeof vi.fn>;
    truncate: ReturnType<typeof vi.fn>;
    close: ReturnType<typeof vi.fn>;
    abort: ReturnType<typeof vi.fn>;
  };
  fileHandle: {
    createWritable: ReturnType<typeof vi.fn>;
    getFile: ReturnType<typeof vi.fn>;
  };
  getFileHandle: ReturnType<typeof vi.fn>;
  removeEntry: ReturnType<typeof vi.fn>;
  getDirectory: ReturnType<typeof vi.fn>;
}

describe("Scribe export download (retained MP4)", () => {
  const win = window as unknown as Record<string, unknown>;
  const urlApi = URL as unknown as { createObjectURL?: unknown; revokeObjectURL?: unknown };
  const originalCreate = urlApi.createObjectURL;
  const originalRevoke = urlApi.revokeObjectURL;
  const originalStorage = Object.getOwnPropertyDescriptor(navigator, "storage");

  let runner: RunnerModule;
  let createObjectURL: ReturnType<typeof vi.fn>;
  let click: MockInstance;
  let opfs: OpfsFake;

  const setOpfs = (value: unknown) => {
    Object.defineProperty(navigator, "storage", { configurable: true, value });
  };

  function installOpfs(bytes: number[] = [9, 9, 9]): OpfsFake {
    const opfsWritable = {
      seek: vi.fn().mockResolvedValue(undefined),
      write: vi.fn().mockResolvedValue(undefined),
      truncate: vi.fn().mockResolvedValue(undefined),
      close: vi.fn().mockResolvedValue(undefined),
      abort: vi.fn().mockResolvedValue(undefined),
    };
    const fileHandle = {
      createWritable: vi.fn().mockResolvedValue(opfsWritable),
      getFile: vi.fn().mockResolvedValue(new Blob([new Uint8Array(bytes)])),
    };
    const getFileHandle = vi.fn().mockResolvedValue(fileHandle);
    const removeEntry = vi.fn().mockResolvedValue(undefined);
    async function* noKeys(): AsyncGenerator<string> {}
    const getDirectory = vi.fn().mockResolvedValue({ getFileHandle, removeEntry, keys: noKeys });
    setOpfs({ getDirectory });
    return { opfsWritable, fileHandle, getFileHandle, removeEntry, getDirectory };
  }

  function installParent(autoReply: "saved" | "error") {
    const posted: PostedExport[] = [];
    const fake = {
      postMessage: vi.fn((message: PostedExport) => {
        posted.push(message);
        queueMicrotask(() => {
          const reply =
            autoReply === "saved"
              ? { type: "SCRIBE_EXPORT_SAVED", requestId: message.requestId }
              : { type: "SCRIBE_EXPORT_ERROR", requestId: message.requestId, message: "Scribe n'a pas pu enregistrer l'export." };
          window.dispatchEvent(
            new MessageEvent("message", {
              data: reply,
              origin: window.location.origin,
              source: fake as unknown as MessageEvent["source"],
            }),
          );
        });
      }),
    };
    Object.defineProperty(window, "parent", { configurable: true, value: fake });
    return { posted };
  }

  function tempName(): string {
    return opfs.getFileHandle.mock.calls[0][0] as string;
  }

  async function flushMicrotasks(): Promise<void> {
    await act(async () => {
      await Promise.resolve();
      await Promise.resolve();
      await Promise.resolve();
    });
  }

  beforeEach(async () => {
    vi.clearAllMocks();
    mockEngine.initialize.mockResolvedValue(undefined);
    vi.stubEnv("VITE_SCRIBE_EMBEDDED", "1");
    vi.resetModules();
    runner = (await import("./export-runner")) as RunnerModule;
    createObjectURL = vi.fn().mockReturnValue("blob:fake");
    urlApi.createObjectURL = createObjectURL;
    urlApi.revokeObjectURL = vi.fn();
    click = vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(() => {});
    opfs = installOpfs();
    installParent("saved");
  });

  afterEach(() => {
    window.dispatchEvent(new Event("pagehide"));
    runner.discardRetainedScribeExport();
    vi.restoreAllMocks();
    urlApi.createObjectURL = originalCreate;
    urlApi.revokeObjectURL = originalRevoke;
    if (originalStorage) {
      Object.defineProperty(navigator, "storage", originalStorage);
    } else {
      delete (navigator as unknown as Record<string, unknown>).storage;
    }
    delete win.parent;
    delete win.openreel;
    delete win.__openreelExportPath;
    vi.unstubAllEnvs();
  });

  it("keeps the finished MP4 in OPFS after Scribe confirms the save", async () => {
    const writable = await runner.createDownloadWritable("Clip.mp4", "video/mp4");
    await writable.write(new Uint8Array([1, 2, 3]));
    await writable.close();

    expect(opfs.removeEntry).not.toHaveBeenCalled();
    expect(runner.getRetainedScribeExport()).toEqual({ filename: "Clip.mp4", size: 3 });
  });

  it("deletes the OPFS temp and offers no download when Scribe reports an error", async () => {
    installParent("error");
    const writable = await runner.createDownloadWritable("Clip.mp4", "video/mp4");
    await writable.write(new Uint8Array([1, 2, 3]));

    await expect(writable.close()).rejects.toThrow("Scribe n'a pas pu enregistrer l'export.");
    await flushMicrotasks();
    expect(opfs.removeEntry).toHaveBeenCalledWith(tempName());
    expect(runner.getRetainedScribeExport()).toBeNull();
  });

  it("downloads the retained MP4 with an anchor click and removes the OPFS temp", async () => {
    const writable = await runner.createDownloadWritable("Clip.mp4", "video/mp4");
    await writable.write(new Uint8Array([1, 2, 3]));
    await writable.close();

    const downloaded = await runner.downloadRetainedScribeExport();

    expect(downloaded).toEqual({ filename: "Clip.mp4", size: 3 });
    expect(createObjectURL).toHaveBeenCalledTimes(1);
    const file = createObjectURL.mock.calls[0][0] as File;
    expect(file).toBeInstanceOf(File);
    expect(file.name).toBe("Clip.mp4");
    expect(file.size).toBe(3);
    expect(click).toHaveBeenCalledTimes(1);
    expect(runner.getRetainedScribeExport()).toBeNull();

    window.dispatchEvent(new Event("pagehide"));
    await flushMicrotasks();
    expect(opfs.removeEntry).toHaveBeenCalledWith(tempName());
  });

  it("rejects a download when no export is retained", async () => {
    await expect(runner.downloadRetainedScribeExport()).rejects.toThrow("Aucun export");
    expect(createObjectURL).not.toHaveBeenCalled();
    expect(click).not.toHaveBeenCalled();
  });

  it("clears a retained export whose file can no longer be read, without touching the Scribe save", async () => {
    const writable = await runner.createDownloadWritable("Clip.mp4", "video/mp4");
    await writable.write(new Uint8Array([1, 2, 3]));
    await writable.close();
    expect(runner.getRetainedScribeExport()).toEqual({ filename: "Clip.mp4", size: 3 });

    opfs.getFileHandle.mockRejectedValue(new Error("OPFS gone"));

    await expect(runner.downloadRetainedScribeExport()).rejects.toThrow();
    expect(runner.getRetainedScribeExport()).toBeNull();
    expect(createObjectURL).not.toHaveBeenCalled();
    expect(click).not.toHaveBeenCalled();
  });

  it("retains the in-memory fallback MP4 when OPFS is unavailable", async () => {
    setOpfs(undefined);
    const writable = await runner.createDownloadWritable("Clip.mp4", "video/mp4");
    await writable.write(new Uint8Array([1, 2, 3, 4, 5]));
    await writable.close();

    expect(runner.getRetainedScribeExport()).toEqual({ filename: "Clip.mp4", size: 5 });

    const downloaded = await runner.downloadRetainedScribeExport();
    expect(downloaded).toEqual({ filename: "Clip.mp4", size: 5 });
    expect(createObjectURL).toHaveBeenCalledTimes(1);
    expect(click).toHaveBeenCalledTimes(1);
  });

  it("marks a Scribe export complete with a downloadable file, then downloads it", async () => {
    mockEngine.exportVideo.mockImplementation(async function* () {
      yield { phase: "rendering", progress: 0.5 };
      return { success: true } as ExportResult;
    });
    const { result } = renderHook(() => runner.useExportRunner({ project: fakeProject() }));
    const writable = await result.current.showSavePicker("Clip.mp4", "mp4", { delivery: "download" });

    mockEngine.exportVideo.mockImplementation(async function* () {
      yield { phase: "rendering", progress: 0.5 };
      await writable.close();
      yield { phase: "complete", progress: 1 };
      return { success: true } as ExportResult;
    });

    await act(async () => {
      result.current.beginExport(writable);
    });
    await act(async () => {
      await result.current.runExport({ format: "mp4" }, "mp4", writable);
    });

    expect(result.current.state.complete).toBe(true);
    expect(result.current.state.phase).toBe("Saved!");
    expect(result.current.state.downloadable).toEqual({ filename: "Clip.mp4", size: 3 });
    expect(result.current.state.downloadError).toBeNull();

    await act(async () => {
      await result.current.downloadExport();
    });

    expect(result.current.state.downloadable).toBeNull();
    expect(result.current.state.downloadedFilename).toBe("Clip.mp4");
    expect(result.current.state.complete).toBe(true);
    expect(createObjectURL).toHaveBeenCalledTimes(1);
    expect(click).toHaveBeenCalledTimes(1);
  });

  it("keeps the Scribe save complete when the download fails", async () => {
    mockEngine.exportVideo.mockImplementation(async function* () {
      yield { phase: "rendering", progress: 0.5 };
      return { success: true } as ExportResult;
    });
    const { result } = renderHook(() => runner.useExportRunner({ project: fakeProject() }));
    const writable = await result.current.showSavePicker("Clip.mp4", "mp4", { delivery: "download" });

    mockEngine.exportVideo.mockImplementation(async function* () {
      yield { phase: "rendering", progress: 0.5 };
      await writable.close();
      yield { phase: "complete", progress: 1 };
      return { success: true } as ExportResult;
    });

    await act(async () => {
      result.current.beginExport(writable);
    });
    await act(async () => {
      await result.current.runExport({ format: "mp4" }, "mp4", writable);
    });
    expect(result.current.state.complete).toBe(true);
    expect(result.current.state.downloadable).toEqual({ filename: "Clip.mp4", size: 3 });

    opfs.getFileHandle.mockRejectedValue(new Error("OPFS gone"));

    await act(async () => {
      await result.current.downloadExport();
    });

    expect(result.current.state.complete).toBe(true);
    expect(result.current.state.downloadable).toBeNull();
    expect(result.current.state.downloadError).toBeTruthy();
    expect(createObjectURL).not.toHaveBeenCalled();
    expect(click).not.toHaveBeenCalled();
  });

  it("discards the previous download when a new export begins", async () => {
    const writable = await runner.createDownloadWritable("Clip.mp4", "video/mp4");
    await writable.write(new Uint8Array([1, 2, 3]));
    await writable.close();
    expect(runner.getRetainedScribeExport()).toEqual({ filename: "Clip.mp4", size: 3 });

    const { result } = renderHook(() => runner.useExportRunner({ project: fakeProject() }));
    await act(async () => {
      result.current.beginExport();
    });

    expect(runner.getRetainedScribeExport()).toBeNull();
    await vi.waitFor(() => expect(opfs.removeEntry).toHaveBeenCalledWith(tempName()));
  });

  it("drops the retained download when the export state resets", async () => {
    vi.useFakeTimers();
    try {
      const writable = await runner.createDownloadWritable("Clip.mp4", "video/mp4");
      await writable.write(new Uint8Array([1, 2, 3]));
      await writable.close();
      expect(runner.getRetainedScribeExport()).toEqual({ filename: "Clip.mp4", size: 3 });

      const { result } = renderHook(() => runner.useExportRunner({ project: fakeProject() }));
      act(() => {
        result.current.finishExportSoon();
      });
      expect(runner.getRetainedScribeExport()).toEqual({ filename: "Clip.mp4", size: 3 });
      await act(async () => {
        vi.advanceTimersByTime(2000);
      });
      expect(runner.getRetainedScribeExport()).toBeNull();
      expect(result.current.state.complete).toBe(false);
    } finally {
      vi.useRealTimers();
    }
  });

  it("resetExport clears the state and discards the retained file", async () => {
    const { result } = renderHook(() => runner.useExportRunner({ project: fakeProject() }));
    const writable = await result.current.showSavePicker("Clip.mp4", "mp4", { delivery: "download" });
    mockEngine.exportVideo.mockImplementation(async function* () {
      yield { phase: "rendering", progress: 0.5 };
      await writable.close();
      yield { phase: "complete", progress: 1 };
      return { success: true } as ExportResult;
    });
    await act(async () => {
      result.current.beginExport(writable);
    });
    await act(async () => {
      await result.current.runExport({ format: "mp4" }, "mp4", writable);
    });
    expect(result.current.state.complete).toBe(true);
    expect(result.current.state.downloadable).toEqual({ filename: "Clip.mp4", size: 3 });

    act(() => {
      result.current.resetExport();
    });

    expect(result.current.state.complete).toBe(false);
    expect(result.current.state.progress).toBe(0);
    expect(result.current.state.downloadable).toBeNull();
    expect(runner.getRetainedScribeExport()).toBeNull();
    await vi.waitFor(() => expect(opfs.removeEntry).toHaveBeenCalledWith(tempName()));
  });
});
