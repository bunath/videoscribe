import { useUIStore } from "../../stores/ui-store";

/** Distance the pointer must travel before a tile drag starts (same as clip moves). */
export const MEDIA_POINTER_DRAG_THRESHOLD = 5;

/** Window event a tile pointer drag dispatches on release. Lanes listen for it. */
export const POINTER_MEDIA_DROP_EVENT = "openreel:pointer-media-drop";

export interface PointerMediaDropDetail {
  mediaId: string;
  clientX: number;
  clientY: number;
}

let suppressClickAfterDrag = false;

/** True once after a pointer drag released, so the tile ignores the click that follows it. */
export function consumeSuppressPointerDragClick(): boolean {
  if (!suppressClickAfterDrag) return false;
  suppressClickAfterDrag = false;
  return true;
}

/** Mark the next click as following a pointer drag, so the source ignores it. */
export function suppressNextPointerDragClick(): void {
  suppressClickAfterDrag = true;
}

/** Clear a pending click suppression, e.g. when the drag is cancelled. */
export function clearSuppressPointerDragClick(): void {
  suppressClickAfterDrag = false;
}

/**
 * Drag a media tile with the pointer instead of HTML5 drag and drop.
 * HTML5 dragover never fires inside the Scribe WebView2 frame, so the
 * timeline never learns about the drag; pointer events always reach it.
 * Returns a cleanup that removes the window listeners.
 */
export function beginMediaPointerDrag(
  item: { id: string; type: string },
  startX: number,
  startY: number,
  pointerId: number,
): () => void {
  let active = false;
  let ended = false;
  // A pointer event carries its id; a plain mouse event (or a jsdom
  // synthetic event) carries none, and then it belongs to this gesture.
  const matches = (event: PointerEvent): boolean =>
    !("pointerId" in event) || event.pointerId === pointerId;

  const onMove = (event: PointerEvent): void => {
    if (ended || !matches(event)) return;
    const dx = event.clientX - startX;
    const dy = event.clientY - startY;
    if (!active) {
      if (Math.hypot(dx, dy) < MEDIA_POINTER_DRAG_THRESHOLD) return;
      active = true;
      suppressClickAfterDrag = true;
      document.body.style.userSelect = "none";
      document.body.style.cursor = "grabbing";
      useUIStore.getState().startPointerDrag(item.id, item.type, event.clientX, event.clientY);
    } else {
      useUIStore.getState().updatePointerDrag(event.clientX, event.clientY);
    }
  };

  const stopListening = (): void => {
    window.removeEventListener("pointermove", onMove);
    window.removeEventListener("pointerup", onEnd);
    window.removeEventListener("pointercancel", onEnd);
  };

  const onEnd = (event: PointerEvent): void => {
    if (ended || !matches(event)) return;
    ended = true;
    if (event.type === "pointercancel") {
      suppressClickAfterDrag = false;
      if (active) useUIStore.getState().endPointerDrag();
    } else if (active) {
      window.dispatchEvent(
        new CustomEvent<PointerMediaDropDetail>(POINTER_MEDIA_DROP_EVENT, {
          detail: { mediaId: item.id, clientX: event.clientX, clientY: event.clientY },
        }),
      );
      useUIStore.getState().endPointerDrag();
    }
    document.body.style.userSelect = "";
    document.body.style.cursor = "";
    stopListening();
  };

  window.addEventListener("pointermove", onMove);
  window.addEventListener("pointerup", onEnd);
  window.addEventListener("pointercancel", onEnd);
  return stopListening;
}
