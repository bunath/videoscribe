import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { Blob as NodeBlob } from "node:buffer";
import type { MediaItem } from "@openreel/core";
import { createEmptyProject } from "../stores/project/project-helpers";
import {
  createScribePackage,
  importScribePackage,
  resolveScribePackageMedia,
  stripScribeMediaLinks,
} from "./scribe-package";

beforeEach(() => {
  vi.stubGlobal("Blob", NodeBlob);
});
afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

function fixture() {
  const project = createEmptyProject("Projet Scribe");
  const item: MediaItem = {
    id: "media",
    name: "source.mp4",
    type: "video",
    fileHandle: null,
    blob: new Blob([new Uint8Array([1, 2, 3, 4])], { type: "video/mp4" }),
    thumbnailUrl: null,
    waveformData: null,
    originalUrl: "https://scribe.example/file?ticket=abc",
    scribeFile: "media-source.mp4",
    scribeReference: { scope: "me", path: "source.mp4" },
    metadata: {
      duration: 2,
      width: 640,
      height: 360,
      frameRate: 24,
      codec: "h264",
      sampleRate: 48000,
      channels: 2,
      fileSize: 4,
    },
  };
  return { ...project, mediaLibrary: { items: [item] } };
}

describe("scribe-package", () => {
  it("stripScribeMediaLinks retire les liens Scribe et l'URL temporaire, garde le reste", () => {
    const stripped = stripScribeMediaLinks(fixture());
    const item = stripped.mediaLibrary.items[0];
    expect(item.scribeFile).toBeUndefined();
    expect(item.scribeReference).toBeUndefined();
    expect(item.originalUrl).toBeUndefined();
    expect(item.id).toBe("media");
    expect(item.name).toBe("source.mp4");
    expect(item.blob).toBeInstanceOf(Blob);
  });

  it("resolveScribePackageMedia : blob local d'abord, sinon URL Scribe, sinon null", async () => {
    const withBlob = fixture().mediaLibrary.items[0];
    expect(await resolveScribePackageMedia(withBlob)).toBe(withBlob.blob);

    const fetched = new Blob(["fetched"]);
    const fetchMock = vi.fn(async () => ({ ok: true, blob: async () => fetched }));
    vi.stubGlobal("fetch", fetchMock);
    const linked = { ...withBlob, blob: null };
    expect(await resolveScribePackageMedia(linked)).toBe(fetched);
    expect(fetchMock).toHaveBeenCalledWith("https://scribe.example/file?ticket=abc");

    fetchMock.mockResolvedValueOnce({ ok: false, blob: async () => fetched });
    expect(await resolveScribePackageMedia(linked)).toBeNull();
    expect(await resolveScribePackageMedia({ ...linked, originalUrl: undefined })).toBeNull();
  });

  it("export puis import : copie indépendante, octets conservés, sans lien Scribe", async () => {
    const project = fixture();
    const archive = await createScribePackage(project);
    const imported = await importScribePackage(archive);
    expect(imported.id).not.toBe(project.id);
    const item = imported.mediaLibrary.items[0];
    expect(item.id).not.toBe("media");
    expect(item.scribeFile).toBeUndefined();
    expect(item.scribeReference).toBeUndefined();
    expect([...new Uint8Array(await item.blob!.arrayBuffer())]).toEqual([1, 2, 3, 4]);
  });

  it("importScribePackage refuse un fichier qui n'est pas un paquet", async () => {
    await expect(importScribePackage(new Blob(["pas un paquet"]))).rejects.toThrow(
      "not an OpenReel project backup",
    );
  });
});
