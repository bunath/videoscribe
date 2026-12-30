import "../../test/install-local-storage-mock";
import { cleanup, fireEvent, render } from "@testing-library/react";
import { firePointer } from "../../test/pointer-events";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { MediaItem } from "@openreel/core";
import { AssetsPanel } from "./AssetsPanel";
import { createEmptyProject } from "../../stores/project/project-helpers";
import { useProjectStore } from "../../stores/project-store";
import { useEditorWorkspaceStore } from "../../stores/editor-workspace-store";
import { useUIStore } from "../../stores/ui-store";
import {
  POINTER_MEDIA_DROP_EVENT,
  type PointerMediaDropDetail,
} from "./media-pointer-drag";

const metadata = { duration: 4, width: 1920, height: 1080, frameRate: 30, codec: "h264", sampleRate: 48000, channels: 2, fileSize: 10 };
const base = { fileHandle: null, thumbnailUrl: "data:image/png;base64,AAAA", waveformData: null, sourceFile: { name: "x", size: 1, lastModified: 0 }, metadata };
const items: MediaItem[] = [
  { ...base, id: "vid", name: "Clip.mp4", type: "video", blob: new Blob(["v"]) },
];

let drops: PointerMediaDropDetail[] = [];

function onDrop(event: Event): void {
  drops.push((event as CustomEvent<PointerMediaDropDetail>).detail);
}

beforeEach(() => {
  vi.useFakeTimers();
  drops = [];
  useUIStore.getState().endDrag();
  window.addEventListener(POINTER_MEDIA_DROP_EVENT, onDrop);
  useProjectStore.getState().loadProject({ ...createEmptyProject("Tiles"), mediaLibrary: { items } });
  useEditorWorkspaceStore.getState().setSection("media");
});
afterEach(() => {
  window.removeEventListener(POINTER_MEDIA_DROP_EVENT, onDrop);
  cleanup();
  vi.useRealTimers();
  vi.restoreAllMocks();
});

describe("media tile pointer drag (Import tab)", () => {
  it("the tile is not an HTML5 drag source: the pointer owns the drag", () => {
    const { container } = render(<AssetsPanel />);
    const tile = container.querySelector(".workspace-media-tile") as HTMLElement;
    expect(tile).toBeTruthy();
    expect(tile.getAttribute("draggable")).toBeNull();
    const img = container.querySelector(".workspace-media-thumbnail img") as HTMLElement;
    expect(img).toBeTruthy();
    expect(img.getAttribute("draggable")).toBe("false");
  });

  it("pointerdown then a move past the threshold starts the pointer drag", () => {
    const { container } = render(<AssetsPanel />);
    const thumbnail = container.querySelector(".workspace-media-thumbnail") as HTMLElement;
    firePointer(thumbnail, "pointerdown", { clientX: 10, clientY: 10, button: 0 });
    firePointer(window, "pointermove", { clientX: 40, clientY: 10 });
    expect(useUIStore.getState().pointerDrag).toEqual({
      mediaId: "vid",
      mediaType: "video",
      clientX: 40,
      clientY: 10,
    });
    expect(useUIStore.getState().dragData).toEqual({ mediaId: "vid", mediaType: "video" });
    firePointer(window, "pointerup", { clientX: 40, clientY: 10 });
    expect(drops).toEqual([{ mediaId: "vid", clientX: 40, clientY: 10 }]);
    expect(useUIStore.getState().pointerDrag).toBeNull();
  });

  it("pointercancel drops nothing and clears the drag state", () => {
    const { container } = render(<AssetsPanel />);
    const thumbnail = container.querySelector(".workspace-media-thumbnail") as HTMLElement;
    firePointer(thumbnail, "pointerdown", { clientX: 10, clientY: 10, button: 0 });
    firePointer(window, "pointermove", { clientX: 40, clientY: 10 });
    expect(useUIStore.getState().pointerDrag).not.toBeNull();
    firePointer(window, "pointercancel", { clientX: 40, clientY: 10 });
    expect(drops).toEqual([]);
    expect(useUIStore.getState().pointerDrag).toBeNull();
    expect(useUIStore.getState().dragData).toBeNull();
  });

  it("a click without movement selects the tile and starts no drag", () => {
    const { container } = render(<AssetsPanel />);
    const thumbnail = container.querySelector(".workspace-media-thumbnail") as HTMLElement;
    firePointer(thumbnail, "pointerdown", { clientX: 10, clientY: 10, button: 0 });
    firePointer(window, "pointerup", { clientX: 10, clientY: 10 });
    fireEvent.click(thumbnail);
    expect(drops).toEqual([]);
    expect(useUIStore.getState().pointerDrag).toBeNull();
    expect(useUIStore.getState().dragData).toBeNull();
    expect(useUIStore.getState().isSelected("vid")).toBe(true);
  });
});
