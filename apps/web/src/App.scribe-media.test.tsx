import "./test/install-local-storage-mock";
import { act, cleanup, render, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import App from "./App";
import { useProjectStore } from "./stores/project-store";
import { useUIStore } from "./stores/ui-store";
import { useTimelineStore } from "./stores/timeline-store";
import { createEmptyProject } from "./stores/project/project-helpers";
import type { MediaItem, Project } from "@openreel/core";
import type { AutoSaveMetadata } from "./services/auto-save";

const recovery = vi.hoisted(() => ({
  isChecking: false, showDialog: false, availableSaves: [] as AutoSaveMetadata[],
  recover: vi.fn(async (_saveId: string) => false), dismiss: vi.fn(), clearAll: vi.fn(),
}));

vi.mock("./hooks/useProjectRecovery", () => ({
  useProjectRecovery: () => recovery,
}));
vi.mock("./hooks/useKieAIPoller", () => ({ useKieAIPoller: () => undefined }));
vi.mock("./components/MobileBlocker", () => ({ MobileBlocker: () => null }));
vi.mock("./components/Toast", () => ({ ToastContainer: () => null }));
vi.mock("./components/editor/EditorInterface", () => ({ EditorInterface: () => <p>Editor</p> }));
vi.mock("./components/welcome", () => ({ WelcomeScreen: () => <p>Welcome</p> }));
vi.mock("./pages/SharePage", () => ({ SharePage: () => <p>Shared video</p> }));
vi.mock("./components/welcome/RecoveryDialog", () => ({ RecoveryDialog: ({ saves, onRecover, onDismiss }: {
  saves: AutoSaveMetadata[]; onRecover: (id: string) => void; onDismiss: () => void;
}) => <div role="dialog"><button onClick={() => onRecover(saves[0].id)}>Recover Project</button><button onClick={onDismiss}>Start Fresh</button></div> }));
// The Scribe bridge (message listener + SCRIBE_MEDIA_URL handler) only runs
// when embedded, and only when window.parent is a real host window.
vi.mock("./scribe-embed", () => ({ isScribeEmbedded: () => true }));
// The local media cache (IndexedDB) is replaced by controllable fakes: the
// jsdom Blob does not survive fake-indexeddb, so the real store is covered
// by scribe-media-cache.test.ts and this file covers the wiring.
const scribeMediaCache = vi.hoisted(() => ({
  restoreScribeMediaBlobs: vi.fn(async (_projectId: string, items: MediaItem[]) => items),
  cacheScribeMediaBlob: vi.fn(async () => true),
  cacheScribeMediaBlobs: vi.fn(async () => undefined),
  dropScribeMediaBlob: vi.fn(async () => undefined),
}));
vi.mock("./services/scribe-media-cache", () => scribeMediaCache);

const fakeParent = { postMessage: vi.fn() };

function placeholderMedia(overrides: Partial<MediaItem> = {}): MediaItem {
  return {
    id: "media-brag",
    name: "brag.mp4",
    type: "video",
    fileHandle: null,
    blob: null,
    metadata: {
      duration: 10, width: 1920, height: 1080, frameRate: 30, codec: "h264",
      sampleRate: 0, channels: 0, fileSize: 1234, hasVideo: true, hasAudio: false,
    },
    thumbnailUrl: null,
    waveformData: null,
    isPlaceholder: true,
    scribeFile: "videos/brag.mp4",
    ...overrides,
  };
}

function projectWithMedia(item: MediaItem): Project {
  const project = createEmptyProject("Scribe reopen");
  return { ...project, mediaLibrary: { ...project.mediaLibrary, items: [item] } };
}

function mediaInStore(id: string): MediaItem | undefined {
  return useProjectStore.getState().project.mediaLibrary.items.find((item) => item.id === id);
}

function postedOfType(type: string): Record<string, unknown>[] {
  return fakeParent.postMessage.mock.calls
    .map((call) => call[0] as Record<string, unknown>)
    .filter((message) => message?.type === type);
}

function localMedia(overrides: Partial<MediaItem> = {}): MediaItem {
  return {
    id: "media-local",
    name: "longue SFX.mp4",
    type: "video",
    fileHandle: null,
    blob: new Blob(["local-bytes"], { type: "video/mp4" }),
    metadata: {
      duration: 60, width: 1920, height: 1080, frameRate: 30, codec: "h264",
      sampleRate: 0, channels: 0, fileSize: 6730000000, hasVideo: true, hasAudio: false,
    },
    thumbnailUrl: null,
    waveformData: null,
    isPlaceholder: false,
    ...overrides,
  };
}

function addLocalMediaToStore(item: MediaItem) {
  const current = useProjectStore.getState().project;
  useProjectStore.setState({
    project: { ...current, mediaLibrary: { ...current.mediaLibrary, items: [...current.mediaLibrary.items, item] }, modifiedAt: Date.now() },
  });
}

function touchProject() {
  const current = useProjectStore.getState().project;
  useProjectStore.setState({
    project: { ...current, name: `${current.name} !`, modifiedAt: Date.now() },
  });
}

async function loadEmptyProject(view: ReturnType<typeof render>) {
  await view.findByText("Editor");
  dispatchScribeMessage({ type: "SCRIBE_LOAD", project: createEmptyProject("Local edit") });
  await waitFor(() => expect(postedOfType("SCRIBE_DIRTY").length).toBeGreaterThan(0), { timeout: 3000 });
}

function dispatchScribeMessage(data: Record<string, unknown>) {
  window.dispatchEvent(new MessageEvent("message", {
    data,
    origin: window.location.origin,
    source: fakeParent as unknown as Window,
  }));
}

describe("Scribe media bridge (SCRIBE_MEDIA_URL)", () => {
  const fetchMock = vi.fn();

  beforeEach(() => {
    vi.clearAllMocks();
    recovery.isChecking = false; recovery.showDialog = false; recovery.availableSaves = [];
    recovery.recover.mockResolvedValue(false);
    recovery.dismiss.mockImplementation(() => { recovery.showDialog = false; });
    useProjectStore.setState({ hasOpenProject: false, project: createEmptyProject("Unopened placeholder") });
    vi.spyOn(useProjectStore.getState(), "forceSave").mockResolvedValue();
    useUIStore.setState({ skipWelcomeScreen: false, activeModal: null });
    useUIStore.setState({ exportState: { ...useUIStore.getState().exportState, isExporting: false } });
    useTimelineStore.setState({ playbackLockedReason: null });
    Object.defineProperty(window, "parent", { value: fakeParent, configurable: true });
    vi.stubGlobal("fetch", fetchMock);
    fetchMock.mockReset();
    window.location.hash = "#/editor";
  });

  afterEach(() => {
    cleanup();
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
    delete (window as unknown as Record<string, unknown>).parent;
    window.location.hash = "";
  });

  it("attaches the blob when Scribe answers with a media URL", async () => {
    const bytes = new Blob(["video-bytes"], { type: "video/mp4" });
    fetchMock.mockResolvedValue(new Response(bytes, { status: 200 }));
    useProjectStore.setState({ hasOpenProject: true, project: projectWithMedia(placeholderMedia()) });
    const view = render(<App />);
    await view.findByText("Editor");
    dispatchScribeMessage({ type: "SCRIBE_MEDIA_URL", mediaId: "media-brag", url: "https://scribe.example/files/brag.mp4" });
    await waitFor(() => expect(mediaInStore("media-brag")?.blob).toBeInstanceOf(Blob));
    const item = mediaInStore("media-brag");
    expect(item?.originalUrl).toBe("https://scribe.example/files/brag.mp4");
    expect(item?.isPlaceholder).toBe(false);
    expect(fetchMock).toHaveBeenCalledWith("https://scribe.example/files/brag.mp4");
    await waitFor(() => expect(scribeMediaCache.cacheScribeMediaBlob).toHaveBeenCalled());
    expect(scribeMediaCache.cacheScribeMediaBlob).toHaveBeenCalledWith(
      expect.any(String),
      expect.objectContaining({ id: "media-brag" }),
      expect.any(Blob),
    );
  });

  it("restores the blob from the local store on SCRIBE_LOAD without downloading", async () => {
    const cached = new Blob(["cached-bytes"], { type: "video/mp4" });
    scribeMediaCache.restoreScribeMediaBlobs.mockImplementation(async (_projectId: string, items: MediaItem[]) =>
      items.map((item) => (item.id === "media-brag" ? { ...item, blob: cached, isPlaceholder: false } : item)),
    );
    fetchMock.mockResolvedValue(new Response(new Blob(["cloud-bytes"], { type: "video/mp4" }), { status: 200 }));
    const view = render(<App />);
    await view.findByText("Editor");
    const project = projectWithMedia(placeholderMedia());
    dispatchScribeMessage({ type: "SCRIBE_LOAD", project });
    await waitFor(() => expect(mediaInStore("media-brag")?.blob).toBe(cached));
    expect(scribeMediaCache.restoreScribeMediaBlobs).toHaveBeenCalledWith(project.id, expect.any(Array));
    dispatchScribeMessage({ type: "SCRIBE_MEDIA_URL", mediaId: "media-brag", url: "https://scribe.example/files/brag.mp4" });
    await act(async () => { await new Promise((resolve) => setTimeout(resolve, 50)); });
    expect(fetchMock).not.toHaveBeenCalled();
    expect(mediaInStore("media-brag")?.blob).toBe(cached);
  });

  it("does not request from Scribe a media restored from the local cache, even when the restore is slow", async () => {
    const cached = new Blob(["cached-bytes"], { type: "video/mp4" });
    // La restauration réelle lit IndexedDB : elle est plus lente que
    // l'aller-retour vers l'hôte. Sans l'attente, la demande cloud partait
    // avant la restauration et le média était retéléchargé à chaque ouverture.
    scribeMediaCache.restoreScribeMediaBlobs.mockImplementation(async (_projectId: string, items: MediaItem[]) => {
      await new Promise((resolve) => setTimeout(resolve, 30));
      return items.map((item) => (item.id === "media-brag" ? { ...item, blob: cached, isPlaceholder: false } : item));
    });
    fetchMock.mockResolvedValue(new Response(new Blob(["cloud-bytes"], { type: "video/mp4" }), { status: 200 }));
    const view = render(<App />);
    await view.findByText("Editor");
    const project = projectWithMedia(placeholderMedia());
    dispatchScribeMessage({ type: "SCRIBE_LOAD", project });
    await waitFor(() => expect(mediaInStore("media-brag")?.blob).toBe(cached));
    await act(async () => { await new Promise((resolve) => setTimeout(resolve, 50)); });
    expect(postedOfType("SCRIBE_MEDIA_REQUEST").filter((message) => message.mediaId === "media-brag")).toHaveLength(0);
    expect(fetchMock).not.toHaveBeenCalled();
    expect(mediaInStore("media-brag")?.blob).toBe(cached);
  });

  it("requests from Scribe a media the local cache does not know", async () => {
    scribeMediaCache.restoreScribeMediaBlobs.mockImplementation(async (_projectId: string, items: MediaItem[]) => items);
    const view = render(<App />);
    await view.findByText("Editor");
    const project = projectWithMedia(placeholderMedia());
    dispatchScribeMessage({ type: "SCRIBE_LOAD", project });
    await waitFor(
      () => expect(postedOfType("SCRIBE_MEDIA_REQUEST").filter((message) => message.mediaId === "media-brag")).toHaveLength(1),
      { timeout: 3000 },
    );
  });

  it("drops the cached blob when a media is removed from the library", async () => {
    const view = render(<App />);
    await loadEmptyProject(view);
    addLocalMediaToStore(localMedia());
    await waitFor(() => expect(postedOfType("SCRIBE_MEDIA").length).toBe(1), { timeout: 3000 });
    const current = useProjectStore.getState().project;
    useProjectStore.setState({
      project: { ...current, mediaLibrary: { ...current.mediaLibrary, items: [] }, modifiedAt: Date.now() },
    });
    await waitFor(() => expect(scribeMediaCache.dropScribeMediaBlob).toHaveBeenCalledWith("media-local"), { timeout: 3000 });
  });

  it("does not re-download when the blob is already present", async () => {
    const existing = new Blob(["already-there"], { type: "video/mp4" });
    useProjectStore.setState({
      hasOpenProject: true,
      project: projectWithMedia(placeholderMedia({ blob: existing, isPlaceholder: false })),
    });
    const view = render(<App />);
    await view.findByText("Editor");
    dispatchScribeMessage({ type: "SCRIBE_MEDIA_URL", mediaId: "media-brag", url: "https://scribe.example/files/brag.mp4" });
    await act(async () => { await new Promise((resolve) => setTimeout(resolve, 50)); });
    expect(fetchMock).not.toHaveBeenCalled();
    expect(mediaInStore("media-brag")?.blob).toBe(existing);
  });

  it("keeps the placeholder when the Scribe file cannot be downloaded", async () => {
    // Created here (not in beforeEach): afterEach restores all spies, so a
    // shared spy would stop intercepting after the first test.
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    fetchMock.mockResolvedValue(new Response("missing", { status: 404 }));
    useProjectStore.setState({ hasOpenProject: true, project: projectWithMedia(placeholderMedia()) });
    const view = render(<App />);
    await view.findByText("Editor");
    dispatchScribeMessage({ type: "SCRIBE_MEDIA_URL", mediaId: "media-brag", url: "https://scribe.example/files/brag.mp4" });
    await waitFor(() => expect(mediaInStore("media-brag")?.originalUrl).toBe("https://scribe.example/files/brag.mp4"));
    await act(async () => { await new Promise((resolve) => setTimeout(resolve, 50)); });
    const item = mediaInStore("media-brag");
    expect(item?.blob).toBeNull();
    expect(item?.isPlaceholder).toBe(true);
    expect(warn).toHaveBeenCalledWith(expect.stringContaining("brag.mp4"));
  });

  describe("montage local : upload Scribe en arrière-plan", () => {
    it("a local media stays usable while its Scribe upload is still pending", async () => {
      const view = render(<App />);
      await loadEmptyProject(view);
      const item = localMedia();
      addLocalMediaToStore(item);
      expect(mediaInStore("media-local")?.blob).toBeInstanceOf(Blob);
      expect(mediaInStore("media-local")?.isPlaceholder).toBe(false);
      await waitFor(() => expect(postedOfType("SCRIBE_MEDIA").length).toBe(1), { timeout: 3000 });
      expect(mediaInStore("media-local")?.blob).toBeInstanceOf(Blob);
      expect(mediaInStore("media-local")?.isPlaceholder).toBe(false);
    });

    it("sends the timeline snapshot while a media upload is still pending", async () => {
      const view = render(<App />);
      await loadEmptyProject(view);
      addLocalMediaToStore(localMedia());
      await waitFor(() => expect(postedOfType("SCRIBE_MEDIA").length).toBe(1), { timeout: 3000 });
      await waitFor(() => expect(postedOfType("SCRIBE_DIRTY").length).toBeGreaterThan(1), { timeout: 3000 });
      const dirtyCount = postedOfType("SCRIBE_DIRTY").length;
      touchProject();
      await waitFor(() => expect(postedOfType("SCRIBE_DIRTY").length).toBeGreaterThan(dirtyCount), { timeout: 3000 });
    });

    it("answers SCRIBE_SAVE at once while a media upload is pending, without re-sending it", async () => {
      const view = render(<App />);
      await loadEmptyProject(view);
      addLocalMediaToStore(localMedia());
      await waitFor(() => expect(postedOfType("SCRIBE_MEDIA").length).toBe(1), { timeout: 3000 });
      dispatchScribeMessage({ type: "SCRIBE_MEDIA_ERROR", mediaId: "media-local" });
      const mediaCount = postedOfType("SCRIBE_MEDIA").length;
      const dirtyCount = postedOfType("SCRIBE_DIRTY").length;
      dispatchScribeMessage({ type: "SCRIBE_SAVE" });
      await waitFor(() => expect(postedOfType("SCRIBE_SAVED").length).toBe(1), { timeout: 3000 });
      expect(postedOfType("SCRIBE_DIRTY").length).toBeGreaterThan(dirtyCount);
      expect(postedOfType("SCRIBE_MEDIA").length).toBe(mediaCount);
    });

    it("does not re-send a failed upload on the next change; the timeline still saves", async () => {
      const view = render(<App />);
      await loadEmptyProject(view);
      addLocalMediaToStore(localMedia());
      await waitFor(() => expect(postedOfType("SCRIBE_MEDIA").length).toBe(1), { timeout: 3000 });
      dispatchScribeMessage({ type: "SCRIBE_MEDIA_ERROR", mediaId: "media-local" });
      const mediaCount = postedOfType("SCRIBE_MEDIA").length;
      const dirtyCount = postedOfType("SCRIBE_DIRTY").length;
      touchProject();
      await waitFor(() => expect(postedOfType("SCRIBE_DIRTY").length).toBeGreaterThan(dirtyCount), { timeout: 3000 });
      expect(postedOfType("SCRIBE_MEDIA").length).toBe(mediaCount);
    });
  });
});
