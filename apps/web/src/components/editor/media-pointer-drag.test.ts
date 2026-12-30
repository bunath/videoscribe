import "../../test/install-local-storage-mock";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { firePointer } from "../../test/pointer-events";
import { useUIStore } from "../../stores/ui-store";
import {
  MEDIA_POINTER_DRAG_THRESHOLD,
  POINTER_MEDIA_DROP_EVENT,
  beginMediaPointerDrag,
  consumeSuppressPointerDragClick,
  type PointerMediaDropDetail,
} from "./media-pointer-drag";

const item = { id: "vid", type: "video" };

let cleanups: Array<() => void> = [];
let drops: PointerMediaDropDetail[] = [];

function onDrop(event: Event): void {
  drops.push((event as CustomEvent<PointerMediaDropDetail>).detail);
}

beforeEach(() => {
  cleanups = [];
  drops = [];
  useUIStore.getState().endDrag();
  window.addEventListener(POINTER_MEDIA_DROP_EVENT, onDrop);
});

afterEach(() => {
  window.removeEventListener(POINTER_MEDIA_DROP_EVENT, onDrop);
  for (const cleanup of cleanups) cleanup();
  useUIStore.getState().endDrag();
});

function begin(): void {
  cleanups.push(beginMediaPointerDrag(item, 10, 10, 1));
}

function pointerMove(clientX: number, clientY: number): void {
  firePointer(window, "pointermove", { clientX, clientY });
}

function pointerUp(clientX: number, clientY: number): void {
  firePointer(window, "pointerup", { clientX, clientY });
}

describe("media tile pointer drag", () => {
  it("stays idle below the threshold, then starts the drag past it", () => {
    begin();
    pointerMove(10 + MEDIA_POINTER_DRAG_THRESHOLD - 1, 10);
    expect(useUIStore.getState().pointerDrag).toBeNull();
    expect(useUIStore.getState().dragData).toBeNull();
    pointerMove(10 + MEDIA_POINTER_DRAG_THRESHOLD + 10, 10);
    expect(useUIStore.getState().pointerDrag).toEqual({
      mediaId: "vid",
      mediaType: "video",
      clientX: 10 + MEDIA_POINTER_DRAG_THRESHOLD + 10,
      clientY: 10,
    });
    expect(useUIStore.getState().dragData).toEqual({ mediaId: "vid", mediaType: "video" });
  });

  it("follows the pointer while dragging and drops on release", () => {
    begin();
    pointerMove(40, 30);
    pointerMove(50, 40);
    expect(useUIStore.getState().pointerDrag).toMatchObject({ clientX: 50, clientY: 40 });
    pointerUp(50, 40);
    expect(drops).toEqual([{ mediaId: "vid", clientX: 50, clientY: 40 }]);
    expect(useUIStore.getState().pointerDrag).toBeNull();
    expect(useUIStore.getState().dragData).toBeNull();
    expect(consumeSuppressPointerDragClick()).toBe(true);
  });

  it("pointerup without movement starts no drag and drops nothing", () => {
    begin();
    pointerUp(10, 10);
    expect(drops).toEqual([]);
    expect(useUIStore.getState().pointerDrag).toBeNull();
    expect(useUIStore.getState().dragData).toBeNull();
    expect(consumeSuppressPointerDragClick()).toBe(false);
  });

  it("pointercancel drops nothing and clears the drag state", () => {
    begin();
    pointerMove(40, 30);
    expect(useUIStore.getState().pointerDrag).not.toBeNull();
    firePointer(window, "pointercancel", { clientX: 40, clientY: 30 });
    expect(drops).toEqual([]);
    expect(useUIStore.getState().pointerDrag).toBeNull();
    expect(useUIStore.getState().dragData).toBeNull();
    expect(consumeSuppressPointerDragClick()).toBe(false);
  });
});
