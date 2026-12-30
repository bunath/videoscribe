import { fireEvent } from "@testing-library/react";

/**
 * jsdom PointerEvent carries no clientX/clientY/pointerId, so pointer
 * gestures are fired as MouseEvents with the pointer type instead.
 * Production code listens to real pointer events; these carry the same
 * coordinates and no pointerId, which the drag accepts.
 */
export function firePointer(
  target: Element | Document | Window,
  type: "pointerdown" | "pointermove" | "pointerup" | "pointercancel",
  init: { clientX: number; clientY: number; button?: number },
): void {
  fireEvent(
    target as Element,
    new MouseEvent(type, { bubbles: true, cancelable: true, button: 0, ...init }),
  );
}
