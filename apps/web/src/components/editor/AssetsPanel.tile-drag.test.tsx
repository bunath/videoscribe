import "../../test/install-local-storage-mock";
import { cleanup, fireEvent, render } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { MediaItem } from "@openreel/core";
import { AssetsPanel } from "./AssetsPanel";
import { createEmptyProject } from "../../stores/project/project-helpers";
import { useProjectStore } from "../../stores/project-store";
import { useEditorWorkspaceStore } from "../../stores/editor-workspace-store";
import { useUIStore } from "../../stores/ui-store";

const metadata = { duration: 4, width: 1920, height: 1080, frameRate: 30, codec: "h264", sampleRate: 48000, channels: 2, fileSize: 10 };
const base = { fileHandle: null, thumbnailUrl: "data:image/png;base64,AAAA", waveformData: null, sourceFile: { name: "x", size: 1, lastModified: 0 }, metadata };
const items: MediaItem[] = [
  { ...base, id: "vid", name: "Clip.mp4", type: "video", blob: new Blob(["v"]) },
];

beforeEach(() => {
  vi.useFakeTimers();
  useProjectStore.getState().loadProject({ ...createEmptyProject("Tiles"), mediaLibrary: { items } });
  useEditorWorkspaceStore.getState().setSection("media");
});
afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.restoreAllMocks();
});

class RecordingDataTransfer {
  store = new Map<string, string>();
  dropEffect = "none";
  effectAllowed = "uninitialized";
  files: File[] = [];
  get types(): string[] { return [...this.store.keys()]; }
  setData(type: string, value: string): void { this.store.set(type, value); }
  getData(type: string): string { return this.store.get(type) ?? ""; }
}

describe("media tile dragstart (Import tab)", () => {
  it("dragging the thumbnail writes the timeline payload", () => {
    const { container } = render(<AssetsPanel />);
    const thumbnail = container.querySelector(".workspace-media-thumbnail") as HTMLElement;
    expect(thumbnail).toBeTruthy();
    expect(thumbnail.closest(".workspace-media-tile")!.getAttribute("draggable")).toBe("true");
    const dt = new RecordingDataTransfer();
    fireEvent.dragStart(thumbnail, { dataTransfer: dt });
    expect(dt.store.get("application/json")).toBe(JSON.stringify({ mediaId: "vid" }));
    expect(dt.effectAllowed).toBe("copyMove");
    expect(useUIStore.getState().dragData).toEqual({ mediaId: "vid", mediaType: "video" });
  });

  it("dragging the thumbnail image writes the timeline payload", () => {
    const { container } = render(<AssetsPanel />);
    const img = container.querySelector(".workspace-media-thumbnail img") as HTMLElement;
    expect(img).toBeTruthy();
    // The image itself must not start a native image drag: the tile owns the drag.
    expect(img.getAttribute("draggable")).toBe("false");
    const dt = new RecordingDataTransfer();
    fireEvent.dragStart(img, { dataTransfer: dt });
    expect(dt.store.get("application/json")).toBe(JSON.stringify({ mediaId: "vid" }));
  });

  it("dragging the filename writes the timeline payload: the whole tile drags, not just the thumbnail", () => {
    const { container } = render(<AssetsPanel />);
    const filename = container.querySelector(".workspace-media-filename") as HTMLElement;
    expect(filename).toBeTruthy();
    expect(filename.closest(".workspace-media-tile")!.getAttribute("draggable")).toBe("true");
    const dt = new RecordingDataTransfer();
    fireEvent.dragStart(filename, { dataTransfer: dt });
    expect(dt.store.get("application/json")).toBe(JSON.stringify({ mediaId: "vid" }));
    expect(dt.effectAllowed).toBe("copyMove");
  });
});
