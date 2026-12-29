import { useCallback, useEffect, useRef, useState } from "react";
import { prepareObjectRemovalForExport } from "./export-object-removal";
import { ensureProjectFonts } from "./project-fonts";
import { toast } from "../stores/notification-store";
import { reportExportLoudness } from "./export-loudness-report";
import { createExportFrameSource, getUseExportPreviews } from "./export-queue/export-queue-activity";
import {
  describeExportSource,
  getExportEngine,
  type VideoExportSettings,
  type AudioExportSettings,
  type ExportResult,
  type Project,
} from "@openreel/core";
import { translateNow } from "@openreel/i18n/translate";
import { isScribeEmbedded } from "../scribe-embed";

export interface ExportRunnerState {
  isExporting: boolean;
  progress: number;
  phase: string;
  error: string | null;
  complete: boolean;
  downloadable: RetainedScribeExport | null;
  downloadError: string | null;
  downloadedFilename: string | null;
}

type ExportContainer = "mp4" | "webm" | "mov" | "mxf" | "mkv" | "wav" | "ac3" | "ec3";
export type ExportDeliveryMode = "download" | "file";

const MIME_BY_EXT: Record<string, string> = {
  mp4: "video/mp4",
  webm: "video/webm",
  mov: "video/quicktime",
  mxf: "application/mxf",
  mkv: "video/x-matroska",
  wav: "audio/wav",
  ac3: "audio/ac3",
  ec3: "audio/eac3",
};
const SCRIBE_EMBEDDED = isScribeEmbedded();

export function mimeForExt(ext: string): string {
  return MIME_BY_EXT[ext] ?? "application/octet-stream";
}

export function extForFormat(format: string, codec?: string): ExportContainer {
  if (format === "mxf") return "mxf";
  if (codec === "prores") return "mov";
  if (format === "mov") return "mov";
  if (format === "webm") return "webm";
  if (format === "wav") return "wav";
  if (format === "mkv") return "mkv";
  if (format === "ac3") return "ac3";
  if (format === "eac3") return "ec3";
  return "mp4";
}

const ILLEGAL_FILENAME_CHARS = /[<>:"/\\|?*]/g;

function sanitizeFilenameBase(name: string): string {
  const withoutControls = Array.from(name, (ch) =>
    ch.charCodeAt(0) < 0x20 ? " " : ch,
  ).join("");
  return withoutControls
    .replace(ILLEGAL_FILENAME_CHARS, " ")
    .replace(/\s+/g, " ")
    .trim()
    .replace(/^[.\s]+|[.\s]+$/g, "")
    .slice(0, 200)
    .trim();
}

export function exportFilename(projectName: string | undefined, ext: string): string {
  const cleaned = projectName ? sanitizeFilenameBase(projectName) : "";
  const base = cleaned.length > 0 ? cleaned : "export";
  return `${base}.${ext}`;
}

export async function writeBlobToWritable(
  blob: Blob,
  writable: FileSystemWritableFileStream,
): Promise<void> {
  const reader = blob.stream().getReader();
  try {
    for (;;) {
      const { value, done } = await reader.read();
      if (done) break;
      if (value) await writable.write(value);
    }
    await writable.close();
  } catch (error) {
    try {
      await writable.abort();
    } catch {
      void 0;
    }
    throw error;
  } finally {
    reader.releaseLock();
  }
}

/** Drain audio exports with the same cancellation and generator cleanup as video. */
export async function runAudioExportToWritable(
  project: Project,
  settings: Partial<AudioExportSettings>,
  writable: FileSystemWritableFileStream,
  options: { assertNotCancelled: () => void; reportProgress: (progress: number, phase: string) => void },
): Promise<void> {
  const engine = getExportEngine();
  let generator: ReturnType<typeof engine.exportAudio> | undefined;
  try {
    await engine.initialize();
    options.assertNotCancelled();
    generator = engine.exportAudio(project, settings);
    for (;;) {
      const { value, done } = await generator.next();
      options.assertNotCancelled();
      if (done) {
        if (!value.success || !value.blob) {
          if (value.error?.code === "CANCELLED") throw new DOMException("Export cancelled", "AbortError");
          throw new Error(value.error?.message || "Audio export failed");
        }
        await writeBlobToWritable(value.blob, writable);
        options.assertNotCancelled();
        reportExportLoudness(value.stats?.loudness);
        return;
      }
      options.reportProgress(value.progress, value.phase);
    }
  } catch (error) {
    await writable.abort().catch(() => undefined);
    throw error;
  } finally {
    try { await generator?.return({ success: false }); } catch { /* Preserve the original failure. */ }
  }
}

function progressPhaseLabel(phase: string): string {
  if (phase === "complete") return "Complete!";
  // The destination close hands the finished file to the host: inside Scribe
  // that transfer is the slow step, so it gets its own label.
  if (phase === "sending") return SCRIBE_EMBEDDED ? "Envoi vers Scribe…" : "Sending…";
  return `${phase}...`;
}

function triggerAnchorDownload(data: Blob, filename: string, onRelease?: () => void): void {
  const url = URL.createObjectURL(data);
  const anchor = document.createElement("a");
  let released = false;
  const release = () => {
    if (released) return;
    released = true;
    clearTimeout(timer);
    window.removeEventListener("pagehide", release);
    URL.revokeObjectURL(url);
    onRelease?.();
  };
  // Give the browser time to retain large downloads before releasing the file.
  const timer = setTimeout(release, 60_000);
  try {
    anchor.href = url;
    anchor.download = filename;
    document.body.appendChild(anchor);
    anchor.click();
    window.addEventListener("pagehide", release, { once: true });
  } catch (error) {
    release();
    throw error;
  } finally {
    anchor.remove();
  }
}

const OPFS_TMP_PREFIX = ".openreel-export-";
const OPFS_TMP_TTL_MS = 60 * 60 * 1000;

type OpfsWriteHandle = FileSystemFileHandle & {
  createWritable?: (opts?: { keepExistingData?: boolean }) => Promise<FileSystemWritableFileStream>;
};

type OpfsDirHandle = FileSystemDirectoryHandle & {
  keys?: () => AsyncIterableIterator<string>;
};

async function getOpfsRoot(): Promise<OpfsDirHandle | null> {
  try {
    const storage = navigator.storage as StorageManager & {
      getDirectory?: () => Promise<OpfsDirHandle>;
    };
    if (!storage || typeof storage.getDirectory !== "function") return null;
    return await storage.getDirectory();
  } catch {
    return null;
  }
}

async function sweepStaleOpfsTemps(root: OpfsDirHandle, now: number): Promise<void> {
  if (typeof root.keys !== "function") return;
  try {
    const stale: string[] = [];
    for await (const name of root.keys()) {
      if (!name.startsWith(OPFS_TMP_PREFIX)) continue;
      const stamp = Number(name.slice(OPFS_TMP_PREFIX.length).split("-")[0]);
      if (Number.isFinite(stamp) && now - stamp > OPFS_TMP_TTL_MS) stale.push(name);
    }
    for (const name of stale) {
      await root.removeEntry(name).catch(() => undefined);
    }
  } catch {
    void 0;
  }
}

async function createOpfsDownloadWritable(
  filename: string,
): Promise<FileSystemWritableFileStream | null> {
  const root = await getOpfsRoot();
  if (!root) return null;

  const now = Date.now();
  await sweepStaleOpfsTemps(root, now);

  const tmpName = `${OPFS_TMP_PREFIX}${now}-${Math.random().toString(36).slice(2)}.tmp`;
  let fileHandle: OpfsWriteHandle;
  let writable: FileSystemWritableFileStream;
  try {
    fileHandle = (await root.getFileHandle(tmpName, { create: true })) as OpfsWriteHandle;
    if (typeof fileHandle.createWritable !== "function") {
      await root.removeEntry(tmpName).catch(() => undefined);
      return null;
    }
    writable = await fileHandle.createWritable({ keepExistingData: false });
  } catch (error) {
    await root.removeEntry(tmpName).catch(() => undefined);
    console.warn("[export-runner] OPFS streaming unavailable; using in-memory fallback", error);
    return null;
  }

  return {
    async seek(position: number) {
      await writable.seek(position);
    },
    async write(data: unknown) {
      await writable.write(data as Parameters<typeof writable.write>[0]);
    },
    async truncate(size: number) {
      await writable.truncate(size);
    },
    async close() {
      await writable.close();
      const file = await fileHandle.getFile();
      if (file.size === 0) {
        await root.removeEntry(tmpName).catch(() => undefined);
        throw new Error("Export produced an empty file");
      }
      triggerAnchorDownload(file, filename, () => {
        root.removeEntry(tmpName).catch(() => undefined);
      });
    },
    async abort() {
      try {
        await writable.abort();
      } catch {
        void 0;
      }
      await root.removeEntry(tmpName).catch(() => undefined);
    },
  } as unknown as FileSystemWritableFileStream;
}

/** Stream an embedded Scribe export to OPFS, then let the host upload it in chunks. */
async function createScribeOpfsExportWritable(
  filename: string,
  mime: string,
): Promise<FileSystemWritableFileStream | null> {
  if (!SCRIBE_EMBEDDED || window.parent === window) return null;
  const root = await getOpfsRoot();
  if (!root) return null;
  const now = Date.now();
  await sweepStaleOpfsTemps(root, now);
  const tmpName = `${OPFS_TMP_PREFIX}${now}-scribe-${Math.random().toString(36).slice(2)}.tmp`;
  let fileHandle: OpfsWriteHandle;
  let writable: FileSystemWritableFileStream;
  try {
    fileHandle = (await root.getFileHandle(tmpName, { create: true })) as OpfsWriteHandle;
    if (typeof fileHandle.createWritable !== "function") {
      await root.removeEntry(tmpName).catch(() => undefined);
      return null;
    }
    writable = await fileHandle.createWritable({ keepExistingData: false });
  } catch (error) {
    await root.removeEntry(tmpName).catch(() => undefined);
    console.warn("[scribe-export] OPFS unavailable; using a bounded memory fallback", error);
    return null;
  }

  return {
    async seek(position: number) { await writable.seek(position); },
    async write(data: unknown) { await writable.write(data as Parameters<typeof writable.write>[0]); },
    async truncate(size: number) { await writable.truncate(size); },
    async close() {
      await writable.close();
      // A sent file is kept for the PC download offered after the export:
      // only a failed send deletes the temp file, so no download is ever
      // offered for a file Scribe did not save.
      let sent = false;
      try {
        const file = await fileHandle.getFile();
        if (!file.size) throw new Error("L’export a produit un fichier vide.");
        await sendScribeExport(new File([file], filename, { type: mime, lastModified: Date.now() }));
        sent = true;
        try {
          retainScribeExport({ filename, size: file.size, opfsName: tmpName, blob: null });
        } catch (error) {
          console.warn("[scribe-export] finished file kept on disk but not offered for download", error);
        }
      } finally {
        if (!sent) await root.removeEntry(tmpName).catch(() => undefined);
      }
    },
    async abort() {
      await writable.abort().catch(() => undefined);
      await root.removeEntry(tmpName).catch(() => undefined);
    },
  } as unknown as FileSystemWritableFileStream;
}

function sendScribeExport(file: File): Promise<void> {
  if (!SCRIBE_EMBEDDED || window.parent === window) return Promise.reject(new Error("Le pont d’export Scribe est indisponible."));
  const requestId = `export-${Date.now()}-${Math.random().toString(36).slice(2)}`;
  return new Promise((resolve, reject) => {
    const cleanup = () => {
      window.clearTimeout(timeout);
      window.removeEventListener("message", onMessage);
    };
    const timeout = window.setTimeout(() => { cleanup(); reject(new Error("Le transfert vers Scribe n’a pas répondu.")); }, 6 * 60 * 60 * 1000);
    const onMessage = (event: MessageEvent<{ type?: string; requestId?: string; message?: string }>) => {
      if (event.source !== window.parent || event.origin !== window.location.origin || event.data?.requestId !== requestId) return;
      if (event.data.type === "SCRIBE_EXPORT_SAVED") { cleanup(); resolve(); }
      if (event.data.type === "SCRIBE_EXPORT_ERROR") { cleanup(); reject(new Error(event.data.message || "Scribe n’a pas pu enregistrer l’export.")); }
    };
    window.addEventListener("message", onMessage);
    window.parent.postMessage({ type: "SCRIBE_EXPORT", requestId, name: file.name, size: file.size, blob: file }, window.location.origin);
  });
}

/** A finished Scribe export kept for the PC download offered afterwards. */
export interface RetainedScribeExport {
  filename: string;
  size: number;
}

interface RetainedScribeExportEntry extends RetainedScribeExport {
  opfsName: string | null;
  blob: Blob | null;
}

let retainedScribeExport: RetainedScribeExportEntry | null = null;

export function getRetainedScribeExport(): RetainedScribeExport | null {
  return retainedScribeExport
    ? { filename: retainedScribeExport.filename, size: retainedScribeExport.size }
    : null;
}

function removeRetainedOpfsEntry(entry: RetainedScribeExportEntry): void {
  if (!entry.opfsName) return;
  const opfsName = entry.opfsName;
  void getOpfsRoot()
    .then((root) => root?.removeEntry(opfsName).catch(() => undefined))
    .catch(() => undefined);
}

export function discardRetainedScribeExport(): void {
  const entry = retainedScribeExport;
  retainedScribeExport = null;
  if (entry) removeRetainedOpfsEntry(entry);
}

function retainScribeExport(entry: RetainedScribeExportEntry): void {
  const previous = retainedScribeExport;
  retainedScribeExport = entry;
  if (previous) removeRetainedOpfsEntry(previous);
}

async function readRetainedOpfsFile(entry: RetainedScribeExportEntry): Promise<File> {
  const root = await getOpfsRoot();
  if (!root || !entry.opfsName) throw new Error("Le fichier exporté n'est plus disponible.");
  const handle = (await root.getFileHandle(entry.opfsName)) as OpfsWriteHandle;
  const file = await handle.getFile();
  return new File([file], entry.filename, { type: file.type, lastModified: Date.now() });
}

/**
 * Downloads the retained Scribe export to the PC. The Scribe save already
 * succeeded, so a download failure only clears the offer, never the save.
 */
export async function downloadRetainedScribeExport(): Promise<RetainedScribeExport> {
  const entry = retainedScribeExport;
  if (!entry) throw new Error("Aucun export à télécharger.");
  let file: File;
  try {
    file = entry.blob
      ? new File([entry.blob], entry.filename, { type: entry.blob.type, lastModified: Date.now() })
      : await readRetainedOpfsFile(entry);
  } catch (error) {
    discardRetainedScribeExport();
    throw error;
  }
  triggerAnchorDownload(file, entry.filename, () => removeRetainedOpfsEntry(entry));
  retainedScribeExport = null;
  return { filename: entry.filename, size: entry.size };
}

function createBufferedDownloadWritable(
  filename: string,
  mime: string,
  scribeDelivery = false,
): FileSystemWritableFileStream {
  let buffer = new Uint8Array(1024 * 1024);
  let length = 0;
  let cursor = 0;
  let finished = false;
  const checkOpen = () => { if (finished) throw new Error("Export destination is closed"); };
  const validPosition = (value: number) => {
    if (!Number.isSafeInteger(value) || value < 0) throw new Error("Invalid export file position");
  };
  const grow = (needed: number) => {
    if (needed > 128 * 1024 * 1024) throw new Error("This export is too large for an in-memory download. Choose a file location or enable browser storage and try again.");
    if (needed <= buffer.length) return;
    const next = new Uint8Array(Math.max(needed, buffer.length * 2));
    next.set(buffer.subarray(0, length));
    buffer = next;
  };
  const sink = {
    async seek(position: number) { checkOpen(); validPosition(position); cursor = position; },
    async write(data: unknown) {
      checkOpen();
      if (data && typeof data === "object" && "type" in data && !(data instanceof Blob)) {
        const command = data as { type: string; data?: unknown; position?: number; size?: number };
        if (command.type === "seek") return sink.seek(command.position!);
        if (command.type === "truncate") return sink.truncate(command.size!);
        if (command.type !== "write") throw new Error("Unsupported export write command");
        if (command.position !== undefined) await sink.seek(command.position);
        data = command.data;
      }
      const bytes = typeof data === "string" ? new TextEncoder().encode(data) : data instanceof Blob ? new Uint8Array(await data.arrayBuffer()) : data instanceof ArrayBuffer ? new Uint8Array(data) : ArrayBuffer.isView(data) ? new Uint8Array(data.buffer, data.byteOffset, data.byteLength) : null;
      if (!bytes) throw new Error("Unsupported export write data");
      const end = cursor + bytes.byteLength;
      validPosition(end);
      grow(end);
      buffer.set(bytes, cursor);
      length = Math.max(length, end);
      cursor = end;
    },
    async close() {
      checkOpen();
      if (!length) throw new Error("Export produced an empty file");
      const output = new Blob([buffer.subarray(0, length)], { type: mime });
      if (scribeDelivery) {
        await sendScribeExport(new File([output], filename, { type: mime, lastModified: Date.now() }));
        try {
          retainScribeExport({ filename, size: output.size, opfsName: null, blob: output });
        } catch (error) {
          console.warn("[scribe-export] finished file kept in memory but not offered for download", error);
        }
      } else triggerAnchorDownload(output, filename);
      finished = true;
      buffer = new Uint8Array(0);
    },
    async abort() { finished = true; buffer = new Uint8Array(0); length = 0; cursor = 0; },
    async truncate(size: number) {
      checkOpen(); validPosition(size); grow(size);
      buffer.fill(0, Math.min(length, size), Math.max(length, size));
      length = size;
      cursor = Math.min(cursor, size);
    },
  };
  return sink as unknown as FileSystemWritableFileStream;
}

async function createFallbackWritable(
  filename: string,
  mime: string,
): Promise<FileSystemWritableFileStream> {
  return (await createOpfsDownloadWritable(filename)) ?? createBufferedDownloadWritable(filename, mime);
}

export async function createDownloadWritable(
  filename: string,
  mime: string,
  options?: { delivery?: ExportDeliveryMode },
): Promise<FileSystemWritableFileStream> {
  const ext = filename.split(".").pop() || "mp4";
  if (SCRIBE_EMBEDDED && window.parent !== window && ext === "mp4") {
    return (await createScribeOpfsExportWritable(filename, mime)) ?? createBufferedDownloadWritable(filename, mime, true);
  }
  if (options?.delivery === "download") return createFallbackWritable(filename, mime);

  if (typeof window.openreel?.fs?.showSaveDialog === "function") {
    const chosen = await window.openreel.fs.showSaveDialog({
      defaultPath: filename,
      filters: [{ name: "Media file", extensions: [ext] }],
    });
    if (!chosen) {
      throw new DOMException("User cancelled", "AbortError");
    }
    (window as { __openreelExportPath?: string }).__openreelExportPath = chosen;
    const handleId = await window.openreel.fs.openWrite(chosen);
    let cursor = 0;
    return {
      async seek(position: number) {
        cursor = position;
      },
      async write(data: unknown) {
        let bytes: ArrayBuffer | Uint8Array;
        if (data instanceof ArrayBuffer) {
          bytes = data;
        } else if (data instanceof Uint8Array) {
          bytes = data;
        } else if (ArrayBuffer.isView(data)) {
          bytes = new Uint8Array(
            data.buffer as ArrayBuffer,
            data.byteOffset,
            data.byteLength,
          );
        } else {
          return;
        }
        await window.openreel!.fs.writeChunk(handleId, bytes, cursor);
        cursor += bytes.byteLength;
      },
      async close() {
        await window.openreel!.fs.closeWrite(handleId);
      },
      async abort() {
        await window.openreel!.fs.abortWrite(handleId);
      },
      async truncate() {},
    } as unknown as FileSystemWritableFileStream;
  }

  if ("showSaveFilePicker" in window) {
    let destinationChosen = false;
    try {
      const handle = await (
        window as unknown as {
          showSaveFilePicker: (opts: unknown) => Promise<FileSystemFileHandle>;
        }
      ).showSaveFilePicker({
        suggestedName: filename,
        types: [
          {
            description: "Media file",
            accept: { [mime]: [`.${ext}`] },
          },
        ],
      });
      destinationChosen = true;
      // A chosen destination that fails to open must be reported, not changed.
      return await handle.createWritable();
    } catch (error) {
      if (destinationChosen) throw error;
      const name = error && typeof error === "object" && "name" in error ? String(error.name) : "";
      if (name === "AbortError") {
        throw error;
      }
      if (!["SecurityError", "NotSupportedError"].includes(name)) throw error;
      console.warn(
        "[export-runner] showSaveFilePicker unavailable; streaming to a downloaded file instead",
        error,
      );
    }
  }

  return createFallbackWritable(filename, mime);
}

const INITIAL_STATE: ExportRunnerState = {
  isExporting: false,
  progress: 0,
  phase: "",
  error: null,
  complete: false,
  downloadable: null,
  downloadError: null,
  downloadedFilename: null,
};

interface ExportRunnerOptions {
  project: Project;
  onExported?: (settings: Partial<VideoExportSettings>) => void;
}

interface UseExportRunner {
  state: ExportRunnerState;
  runExport: (
    videoSettings: Partial<VideoExportSettings>,
    ext: string,
    writableStream: FileSystemWritableFileStream,
  ) => Promise<void>;
  runAudioExport: (settings: Partial<AudioExportSettings>, writable: FileSystemWritableFileStream) => Promise<void>;
  showSavePicker: (filename: string, ext: string, opts?: { streamToFile?: boolean; delivery?: ExportDeliveryMode }) => Promise<FileSystemWritableFileStream>;
  reportProgress: (progress01: number, phase: string) => void;
  markComplete: () => void;
  beginExport: (writable?: FileSystemWritableFileStream) => () => void;
  assertNotCancelled: () => void;
  finishExportSoon: () => void;
  failExport: (error: unknown) => void;
  cancel: () => void;
  resetError: () => void;
  downloadExport: () => Promise<void>;
  resetExport: () => void;
}

export function useExportRunner(options: ExportRunnerOptions): UseExportRunner {
  const { project, onExported } = options;
  const [state, setState] = useState<ExportRunnerState>(INITIAL_STATE);
  const epoch = useRef(0);
  const running = useRef(false);
  const cancelled = useRef(false);
  const activeWritable = useRef<FileSystemWritableFileStream | null>(null);
  const resetTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  const assertNotCancelled = useCallback(() => {
    if (cancelled.current) throw new DOMException("Export cancelled", "AbortError");
  }, []);

  const beginExport = useCallback((writable?: FileSystemWritableFileStream) => {
    if (running.current) {
      void writable?.abort().catch(() => undefined);
      throw new Error("The previous export is still finishing. Please retry in a moment.");
    }
    if (resetTimer.current) clearTimeout(resetTimer.current);
    epoch.current += 1;
    cancelled.current = false;
    activeWritable.current = writable ?? null;
    // A new export supersedes the previous PC download offer.
    discardRetainedScribeExport();
    setState({
      isExporting: true,
      progress: 0,
      phase: "Initializing...",
      error: null,
      complete: false,
      downloadable: null,
      downloadError: null,
      downloadedFilename: null,
    });
    const startedEpoch = epoch.current;
    return () => {
      if (cancelled.current || epoch.current !== startedEpoch) throw new DOMException("Export cancelled", "AbortError");
    };
  }, []);

  const reportProgress = useCallback((progress01: number, phase: string) => {
    if (cancelled.current) return;
    setState((prev) => ({
      ...prev,
      progress: progress01 * 100,
      phase: progressPhaseLabel(phase),
    }));
  }, []);

  const markComplete = useCallback(() => {
    assertNotCancelled();
    activeWritable.current = null;
    setState((prev) => ({ ...prev, isExporting: false, progress: 100, complete: true, phase: "Saved!" }));
  }, [assertNotCancelled]);

  const finishExportSoon = useCallback(() => {
    const completedEpoch = epoch.current;
    resetTimer.current = setTimeout(() => {
      if (epoch.current === completedEpoch) {
        // The timed reset also drops the PC download offer: no UI offers it
        // once the state resets, and a newer export already dropped its own.
        discardRetainedScribeExport();
        setState(INITIAL_STATE);
      }
    }, 2000);
  }, []);

  const failExport = useCallback((error: unknown) => {
    void activeWritable.current?.abort().catch(() => undefined);
    activeWritable.current = null;
    if (cancelled.current || (error && typeof error === "object" && "name" in error && error.name === "AbortError")) {
      setState(INITIAL_STATE);
      return;
    }
    setState((prev) => ({
      ...prev,
      isExporting: false,
      error: error instanceof Error ? error.message : "Export failed",
    }));
  }, []);

  const resetError = useCallback(() => {
    setState((prev) => ({ ...prev, error: null }));
  }, []);

  const runExport = useCallback(
    async (
      videoSettings: Partial<VideoExportSettings>,
      _ext: string,
      writableStream: FileSystemWritableFileStream,
    ): Promise<void> => {
      if (running.current) {
        await writableStream.abort().catch(() => undefined);
        throw new Error("An export is already running");
      }
      const runEpoch = epoch.current;
      running.current = true;
      activeWritable.current = writableStream;
      const checkCurrent = () => {
        if (epoch.current !== runEpoch || cancelled.current) throw new DOMException("Export cancelled", "AbortError");
      };
      const engine = getExportEngine();
      let generator: ReturnType<typeof engine.exportVideo> | undefined;
      try {
        await engine.initialize();
        checkCurrent();
        await ensureProjectFonts(project);
        checkCurrent();
        // A cleared Remove Object cache is re-analysed here, with progress, rather than failing the export.
        await prepareObjectRemovalForExport(project, {
          isCancelled: () => epoch.current !== runEpoch || cancelled.current,
          onProgress: (fraction, label) => setState((prev) => ({ ...prev, progress: fraction * 100, phase: label })),
        });
        checkCurrent();
        // "Use previews": frames already in the render cache replace re-rendering.
        const cachedFrames = getUseExportPreviews()
          ? createExportFrameSource(project, {
              width: videoSettings.width ?? 1920,
              height: videoSettings.height ?? 1080,
              frameRate: videoSettings.frameRate ?? 30,
              upscaling: videoSettings.upscaling,
            })
          : null;
        generator = engine.exportVideo(project, videoSettings, writableStream, cachedFrames ? { cachedFrames } : {});
        let finalResult: ExportResult | undefined;

        while (true) {
          const { value, done } = await generator.next();
          checkCurrent();
          if (done) {
            finalResult = value;
            break;
          }
          setState((prev) => ({
            ...prev,
            progress: value.progress * 100,
            phase: progressPhaseLabel(value.phase),
          }));
        }

        if (finalResult?.success) {
          const smartRender = finalResult.stats?.smartRender;
          const sourceMedia = finalResult.stats?.sourceMedia;
          const lightLevel = finalResult.stats?.hdrLightLevel;
          const lightNote = lightLevel ? `Measured from the rendered frames: MaxCLL ${lightLevel.maxCll} nits, MaxFALL ${lightLevel.maxFall} nits.` : "";
          const note = [smartRender?.summary, sourceMedia ? describeExportSource(sourceMedia, window.openreel?.platform === "desktop") : "", lightNote].filter(Boolean).join(" ");
          if (note) toast.info(translateNow("Export finished"), note);
          reportExportLoudness(finalResult.stats?.loudness);
          activeWritable.current = null;
          setState((prev) => ({ ...prev, isExporting: false, progress: 100, complete: true, phase: "Saved!", downloadable: getRetainedScribeExport(), downloadError: null }));
          onExported?.(videoSettings);
        } else {
          if (finalResult?.error?.code === "CANCELLED") throw new DOMException("Export cancelled", "AbortError");
          throw new Error(finalResult?.error?.message || "Export failed");
        }
      } catch (error) {
        await writableStream.abort().catch(() => undefined);
        throw error;
      } finally {
        // Closing a generator runs cleanup if cancellation lands at a yield.
        try { await generator?.return({ success: false }); } catch { /* Preserve the original failure. */ }
        running.current = false;
        if (activeWritable.current === writableStream) activeWritable.current = null;
      }
    },
    [project, onExported],
  );

  const runAudioExport = useCallback(async (
    settings: Partial<AudioExportSettings>,
    writable: FileSystemWritableFileStream,
  ) => {
    if (running.current) {
      await writable.abort().catch(() => undefined);
      throw new Error("An export is already running");
    }
    const startedEpoch = epoch.current;
    running.current = true;
    activeWritable.current = writable;
    try {
      await runAudioExportToWritable(project, settings, writable, {
        assertNotCancelled: () => {
          if (cancelled.current || epoch.current !== startedEpoch) throw new DOMException("Export cancelled", "AbortError");
        },
        reportProgress,
      });
    } finally {
      running.current = false;
      if (activeWritable.current === writable) activeWritable.current = null;
    }
  }, [project, reportProgress]);

  const showSavePicker = useCallback(
    async (
      filename: string,
      ext: string,
      opts?: { streamToFile?: boolean; delivery?: ExportDeliveryMode },
    ): Promise<FileSystemWritableFileStream> => {
      const mime = mimeForExt(ext);

      if (typeof window.openreel?.fs?.showSaveDialog === "function") {
        const chosen = await window.openreel.fs.showSaveDialog({
          defaultPath: filename,
          filters: [{ name: "Media file", extensions: [ext] }],
        });
        if (!chosen) {
          throw new DOMException("User cancelled", "AbortError");
        }
        (window as { __openreelExportPath?: string }).__openreelExportPath = chosen;

        // The WAV path and any WebCodecs export (streamToFile) mux directly to
        // disk through the fs bridge. The native ffmpeg video path writes the
        // file itself via __openreelExportPath, so it gets the no-op stub below.
        if (ext === "wav" || ext === "ac3" || ext === "ec3" || opts?.streamToFile === true) {
          const handleId = await window.openreel.fs.openWrite(chosen);
          let cursor = 0;
          return {
            async seek(position: number) {
              cursor = position;
            },
            async write(data: unknown) {
              let bytes: ArrayBuffer | Uint8Array;
              if (data instanceof ArrayBuffer) {
                bytes = data;
              } else if (data instanceof Uint8Array) {
                bytes = data;
              } else if (ArrayBuffer.isView(data)) {
                bytes = new Uint8Array(data.buffer as ArrayBuffer, data.byteOffset, data.byteLength);
              } else {
                return;
              }
              await window.openreel!.fs.writeChunk(handleId, bytes, cursor);
              cursor += bytes.byteLength;
            },
            async close() {
              await window.openreel!.fs.closeWrite(handleId);
            },
            async abort() {
              await window.openreel!.fs.abortWrite(handleId);
            },
            async truncate() {},
          } as unknown as FileSystemWritableFileStream;
        }

        return {
          async seek() {},
          async write() {},
          async close() {},
          async abort() {},
          async truncate() {},
        } as unknown as FileSystemWritableFileStream;
      }

      return createDownloadWritable(filename, mime, { delivery: opts?.delivery });
    },
    [],
  );

  const cancel = useCallback(() => {
    epoch.current += 1;
    cancelled.current = true;
    void activeWritable.current?.abort().catch(() => undefined);
    discardRetainedScribeExport();
    const engine = getExportEngine();
    engine.cancel();
    setState(INITIAL_STATE);
  }, []);

  const downloadExport = useCallback(async () => {
    try {
      const downloaded = await downloadRetainedScribeExport();
      setState((prev) => ({ ...prev, downloadable: null, downloadError: null, downloadedFilename: downloaded.filename }));
    } catch (error) {
      // The Scribe save already succeeded: only the download offer changes.
      setState((prev) => ({ ...prev, downloadable: getRetainedScribeExport(), downloadError: error instanceof Error ? error.message : "Téléchargement impossible" }));
    }
  }, []);

  const resetExport = useCallback(() => {
    discardRetainedScribeExport();
    setState(INITIAL_STATE);
  }, []);

  useEffect(() => () => {
    if (resetTimer.current) clearTimeout(resetTimer.current);
    if (running.current || activeWritable.current) cancel();
  }, [cancel]);

  return {
    state,
    runExport,
    runAudioExport,
    showSavePicker,
    reportProgress,
    markComplete,
    beginExport,
    assertNotCancelled,
    finishExportSoon,
    failExport,
    cancel,
    resetError,
    downloadExport,
    resetExport,
  };
}
