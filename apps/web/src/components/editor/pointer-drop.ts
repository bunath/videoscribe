import {
  getSequence,
  mediaDisplayDuration,
  sequenceContentDuration,
  type EmojiItem,
  type PlacementMediaType,
  type StickerItem,
  type TextAnimation,
  type TextStyle,
  type TransitionType,
} from "@openreel/core";
import type { EditorEffectDropPayload } from "./timeline/effect-drop";
import { useProjectStore } from "../../stores/project-store";
import { useSourceMonitorStore } from "../../stores/source-monitor-store";
import { useUIStore } from "../../stores/ui-store";
import {
  MEDIA_POINTER_DRAG_THRESHOLD,
  clearSuppressPointerDragClick,
  suppressNextPointerDragClick,
} from "./media-pointer-drag";
import type { StockDropItem } from "./timeline-drop";
import type { OpenReelBrowserEntry } from "../../types/global";

/** Window event a pointer drop dispatches on release. Lanes and clips listen for it. */
export const POINTER_DROP_EVENT = "openreel:pointer-drop";

/**
 * What a pointer drag carries to the timeline. Media tiles keep their own
 * mechanism; every other element that lands on the timeline uses one of
 * these kinds. Lane kinds create a clip; effect and transition kinds apply
 * to the clip under the release point.
 */
export type PointerDropPayload =
  | { kind: "source"; mediaId: string; component: "video" | "audio" | "both" }
  | { kind: "stock"; stock: StockDropItem }
  | { kind: "browser"; entry: OpenReelBrowserEntry }
  | { kind: "sequence"; sequenceId: string }
  | { kind: "text"; text: string; style: Partial<TextStyle>; animation?: TextAnimation }
  | { kind: "music"; soundId: string; duration: number }
  | { kind: "sticker"; sticker: StickerItem }
  | { kind: "emoji"; emoji: EmojiItem }
  | { kind: "effect"; effectType: EditorEffectDropPayload["effectType"]; effectParams?: Record<string, unknown> }
  | { kind: "transition"; transitionType: TransitionType; transitionParams?: Record<string, unknown>; transitionDuration?: number };

export interface PointerDropDetail {
  payload: PointerDropPayload;
  clientX: number;
  clientY: number;
}

/** True for payloads that land on a lane and create a clip. */
export function isLanePointerDrop(payload: PointerDropPayload): boolean {
  return payload.kind !== "effect" && payload.kind !== "transition";
}

/**
 * Drag an element to the timeline with the pointer instead of HTML5 drag
 * and drop. HTML5 dragover never fires inside the Scribe WebView2 frame, so
 * the timeline never learns about the drag; pointer events always reach it.
 * Returns a cleanup that removes the window listeners.
 */
export function beginPointerDrop(
  payload: PointerDropPayload,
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
      suppressNextPointerDragClick();
      document.body.style.userSelect = "none";
      document.body.style.cursor = "grabbing";
      useUIStore.getState().startPointerDrop(payload, event.clientX, event.clientY);
    } else {
      useUIStore.getState().updatePointerDrop(event.clientX, event.clientY);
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
      clearSuppressPointerDragClick();
      if (active) useUIStore.getState().endPointerDrop();
    } else if (active) {
      window.dispatchEvent(
        new CustomEvent<PointerDropDetail>(POINTER_DROP_EVENT, {
          detail: { payload, clientX: event.clientX, clientY: event.clientY },
        }),
      );
      useUIStore.getState().endPointerDrop();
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

/**
 * Ghost size for a lane drop: duration in seconds and the media kind for
 * track compatibility. Null for clip drops (effect, transition), which
 * highlight a clip instead of a lane.
 */
export function pointerDropPreview(
  payload: PointerDropPayload,
): { duration: number; mediaType: PlacementMediaType | undefined } | null {
  switch (payload.kind) {
    case "effect":
    case "transition":
      return null;
    case "text":
    case "sticker":
    case "emoji":
      return { duration: 5, mediaType: "video" };
    case "music":
      return { duration: payload.duration > 0 ? payload.duration : 5, mediaType: "audio" };
    case "browser":
      return { duration: 5, mediaType: payload.entry.mediaType ?? "video" };
    case "sequence": {
      const project = useProjectStore.getState().project;
      const sequence = getSequence(project, payload.sequenceId);
      const duration = sequence ? sequenceContentDuration(sequence.timeline) : 0;
      return { duration: duration > 0 ? duration : 5, mediaType: undefined };
    }
    case "stock": {
      if (payload.stock.source === "footage") {
        const duration = payload.stock.item.duration;
        return { duration: duration > 0 ? duration : 5, mediaType: "video" };
      }
      const item = payload.stock.item;
      return {
        duration: item.duration > 0 ? item.duration : 5,
        mediaType: item.kind === "audio" ? "audio" : "image",
      };
    }
    case "source": {
      const project = useProjectStore.getState().project;
      const media = project.mediaLibrary.items.find((item) => item.id === payload.mediaId);
      if (!media) return { duration: 5, mediaType: "video" };
      const full = mediaDisplayDuration(media);
      const marks = useSourceMonitorStore.getState().getMarks(payload.mediaId);
      const start = marks.in ?? 0;
      const end = marks.out ?? full;
      const range = end - start > 0 ? end - start : full;
      return {
        duration: range > 0 ? range : 5,
        mediaType: payload.component === "audio" ? "audio" : media.type,
      };
    }
  }
}
