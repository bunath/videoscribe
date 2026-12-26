import "fake-indexeddb/auto";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { Blob as NodeBlob } from "node:buffer";
import type { MediaItem } from "@openreel/core";
import { loadMediaBlob, saveMediaBlob } from "./media-storage";
import {
  cacheScribeMediaBlob,
  cacheScribeMediaBlobs,
  dropScribeMediaBlob,
  restoreScribeMediaBlobs,
} from "./scribe-media-cache";

// Node Blob clones through fake-indexeddb; the jsdom one does not, so the
// suite runs with the Node Blob as the global (same trick as
// scribe-package.test.ts).
beforeEach(() => {
  vi.stubGlobal("Blob", NodeBlob);
});
afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

function mediaItem(id: string, fileSize: number, overrides: Partial<MediaItem> = {}): MediaItem {
  return {
    id,
    name: `${id}.mp4`,
    type: "video",
    fileHandle: null,
    blob: null,
    metadata: {
      duration: 10, width: 1920, height: 1080, frameRate: 30, codec: "h264",
      sampleRate: 0, channels: 0, fileSize, hasVideo: true, hasAudio: false,
    },
    thumbnailUrl: null,
    waveformData: null,
    isPlaceholder: true,
    scribeFile: `videos/${id}.mp4`,
    ...overrides,
  };
}

describe("restoreScribeMediaBlobs", () => {
  it("rattache le blob stocké quand la taille correspond", async () => {
    const item = mediaItem("media-hit", 11);
    await saveMediaBlob("project-hit", item.id, new Blob(["video-bytes"], { type: "video/mp4" }), item.metadata);
    const items = [item];
    const restored = await restoreScribeMediaBlobs("project-hit", items);
    expect(restored).not.toBe(items);
    expect(restored[0].blob?.size).toBe(11);
    expect(restored[0].blob?.type).toBe("video/mp4");
    expect(restored[0].isPlaceholder).toBe(false);
  });

  it("laisse les médias tels quels quand rien n'est stocké", async () => {
    const items = [mediaItem("media-missing", 11)];
    const restored = await restoreScribeMediaBlobs("project-empty", items);
    expect(restored).toBe(items);
    expect(restored[0].blob).toBeNull();
  });

  it("ignore un blob stocké dont la taille ne correspond plus au média", async () => {
    const item = mediaItem("media-stale", 11);
    await saveMediaBlob("project-stale", item.id, new Blob(["short"], { type: "video/mp4" }), item.metadata);
    const items = [item];
    const restored = await restoreScribeMediaBlobs("project-stale", items);
    expect(restored).toBe(items);
    expect(restored[0].blob).toBeNull();
    expect(restored[0].isPlaceholder).toBe(true);
  });

  it("ne remplace pas un blob déjà présent", async () => {
    const present = new Blob(["already-there"], { type: "video/mp4" });
    const item = mediaItem("media-present", 13, { blob: present, isPlaceholder: false });
    const items = [item];
    const restored = await restoreScribeMediaBlobs("project-present", items);
    expect(restored).toBe(items);
    expect(restored[0].blob).toBe(present);
  });

  it("ne restaure que les médias stockés", async () => {
    const stored = mediaItem("media-stored", 5);
    const missing = mediaItem("media-absent", 5);
    await saveMediaBlob("project-mixed", stored.id, new Blob(["aaaaa"], { type: "video/mp4" }), stored.metadata);
    const items = [stored, missing];
    const restored = await restoreScribeMediaBlobs("project-mixed", items);
    expect(restored[0].blob?.size).toBe(5);
    expect(restored[0].isPlaceholder).toBe(false);
    expect(restored[1].blob).toBeNull();
    expect(restored[1].isPlaceholder).toBe(true);
  });

  it("ignore un blob stocké pour un autre projet", async () => {
    const item = mediaItem("media-other", 5);
    await saveMediaBlob("project-other", item.id, new Blob(["aaaaa"], { type: "video/mp4" }), item.metadata);
    const items = [item];
    const restored = await restoreScribeMediaBlobs("project-elsewhere", items);
    expect(restored).toBe(items);
    expect(restored[0].blob).toBeNull();
  });
});

describe("cacheScribeMediaBlob", () => {
  it("enregistre le blob pour la prochaine réouverture", async () => {
    const item = mediaItem("media-cache", 6);
    const blob = new Blob(["cached"], { type: "video/mp4" });
    await expect(cacheScribeMediaBlob("project-cache", item, blob)).resolves.toBe(true);
    const stored = await loadMediaBlob(item.id);
    expect(stored?.size).toBe(6);
    expect(stored?.type).toBe("video/mp4");
  });

  it("signale l'échec sans lever quand le stockage refuse le blob", async () => {
    const item = mediaItem("media-refused", 3);
    const unclonable = { size: 3, type: "video/mp4", run: () => undefined } as unknown as Blob;
    await expect(cacheScribeMediaBlob("project-refused", item, unclonable)).resolves.toBe(false);
    expect(await loadMediaBlob(item.id)).toBeNull();
  });
});

describe("cacheScribeMediaBlobs", () => {
  it("enregistre tous les blobs du projet", async () => {
    const first = mediaItem("media-first", 3, { blob: new Blob(["one"], { type: "video/mp4" }), isPlaceholder: false });
    const second = mediaItem("media-second", 3, { blob: new Blob(["two"], { type: "video/mp4" }), isPlaceholder: false });
    const empty = mediaItem("media-empty", 3);
    await cacheScribeMediaBlobs("project-pack", [first, second, empty]);
    expect((await loadMediaBlob("media-first"))?.size).toBe(3);
    expect((await loadMediaBlob("media-second"))?.size).toBe(3);
    expect(await loadMediaBlob("media-empty")).toBeNull();
  });
});

describe("dropScribeMediaBlob", () => {
  it("retire le blob du stockage local", async () => {
    const item = mediaItem("media-drop", 4);
    await saveMediaBlob("project-drop", item.id, new Blob(["gone"], { type: "video/mp4" }), item.metadata);
    expect(await loadMediaBlob(item.id)).not.toBeNull();
    await dropScribeMediaBlob(item.id);
    expect(await loadMediaBlob(item.id)).toBeNull();
  });

  it("ne lève pas pour un média déjà absent", async () => {
    await expect(dropScribeMediaBlob("media-never-stored")).resolves.toBeUndefined();
  });
});

describe("quand le stockage local est indisponible", () => {
  it("la restauration laisse les médias tels quels et la mise en cache signale l'échec", async () => {
    vi.resetModules();
    vi.doMock("./media-storage", () => ({
      loadProjectMedia: vi.fn().mockRejectedValue(new Error("base indisponible")),
      saveMediaBlob: vi.fn().mockRejectedValue(new Error("base indisponible")),
      deleteMediaBlob: vi.fn().mockRejectedValue(new Error("base indisponible")),
    }));
    const unavailable = await import("./scribe-media-cache");
    const items = [mediaItem("media-down", 4)];
    await expect(unavailable.restoreScribeMediaBlobs("project-down", items)).resolves.toBe(items);
    await expect(
      unavailable.cacheScribeMediaBlob("project-down", items[0], new Blob(["data"], { type: "video/mp4" })),
    ).resolves.toBe(false);
    await expect(unavailable.dropScribeMediaBlob("media-down")).resolves.toBeUndefined();
  });
});
