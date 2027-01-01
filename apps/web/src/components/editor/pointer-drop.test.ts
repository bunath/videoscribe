import "../../test/install-local-storage-mock";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { firePointer } from "../../test/pointer-events";
import { useUIStore } from "../../stores/ui-store";
import {
  POINTER_DROP_EVENT,
  beginPointerDrop,
  type PointerDropDetail,
  type PointerDropPayload,
} from "./pointer-drop";

const payload: PointerDropPayload = {
  kind: "text",
  text: "Title",
  style: { fontSize: 64 },
};

let cleanups: Array<() => void> = [];
let drops: PointerDropDetail[] = [];

function onDrop(event: Event): void {
  drops.push((event as CustomEvent<PointerDropDetail>).detail);
}

beforeEach(() => {
  cleanups = [];
  drops = [];
  useUIStore.getState().endDrag();
  window.addEventListener(POINTER_DROP_EVENT, onDrop);
});

afterEach(() => {
  window.removeEventListener(POINTER_DROP_EVENT, onDrop);
  for (const cleanup of cleanups) cleanup();
  useUIStore.getState().endDrag();
});

function begin(): void {
  cleanups.push(beginPointerDrop(payload, 10, 10, 1));
}

function pointerMove(clientX: number, clientY: number): void {
  firePointer(window, "pointermove", { clientX, clientY });
}

function pointerUp(clientX: number, clientY: number): void {
  firePointer(window, "pointerup", { clientX, clientY });
}

describe("pointer drop", () => {
  it("stays idle below the threshold, then starts the drag past it", () => {
    begin();
    pointerMove(14, 10);
    expect(useUIStore.getState().pointerDrop).toBeNull();
    pointerMove(25, 10);
    expect(useUIStore.getState().pointerDrop).toEqual({
      payload,
      clientX: 25,
      clientY: 10,
    });
  });

  it("updates the pointer position while dragging", () => {
    begin();
    pointerMove(25, 10);
    pointerMove(50, 40);
    expect(useUIStore.getState().pointerDrop).toMatchObject({ clientX: 50, clientY: 40 });
  });

  it("dispatches the drop with the payload on release and clears the store", () => {
    begin();
    pointerMove(25, 10);
    pointerUp(60, 30);
    expect(drops).toEqual([{ payload, clientX: 60, clientY: 30 }]);
    expect(useUIStore.getState().pointerDrop).toBeNull();
  });

  it("dispatches nothing when released below the threshold", () => {
    begin();
    pointerUp(12, 10);
    expect(drops).toEqual([]);
    expect(useUIStore.getState().pointerDrop).toBeNull();
  });

  it("clears the store on cancel without dispatching a drop", () => {
    begin();
    pointerMove(25, 10);
    firePointer(window, "pointercancel", { clientX: 30, clientY: 10 });
    expect(drops).toEqual([]);
    expect(useUIStore.getState().pointerDrop).toBeNull();
  });
});
