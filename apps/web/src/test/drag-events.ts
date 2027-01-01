import { fireEvent } from "@testing-library/react";

/**
 * jsdom DragEvent drops clientX, so drags are fired as MouseEvents with the
 * dataTransfer attached: the lane reads the pointer position from them, and
 * the drop lands at a real time instead of NaN.
 */
export function fireDrag(
  target: Element,
  type: "dragover" | "drop",
  init: { clientX: number; dataTransfer: unknown },
): void {
  const event = new MouseEvent(type, { bubbles: true, cancelable: true, clientX: init.clientX });
  Object.defineProperty(event, "dataTransfer", { value: init.dataTransfer });
  fireEvent(target, event);
}
