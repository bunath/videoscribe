import { stickerLibrary } from "@openreel/core";
import { useEngineStore } from "../../stores/engine-store";
import { useProjectStore } from "../../stores/project-store";
import { useUIStore } from "../../stores/ui-store";
import { insertTimelineOverlay } from "../../stores/project/insert-timeline-overlay";
import { toast } from "../../stores/notification-store";
import { dropSourceRange } from "../../services/source-monitor-commands";
import { placeSequenceOnTimeline } from "../../services/sequence-commands";
import { mediaIdForTimelineDrop } from "./timeline-drop";
import { rasterizeTwemoji } from "./inspector/twemoji";
import type { PointerDropPayload } from "./pointer-drop";
import { translateNow } from "@openreel/i18n/translate";

/**
 * Perform a lane pointer drop: create the element on the lane at the drop
 * time. Each kind reuses the same creation path as its panel's add button,
 * with the drop lane and time instead of the playhead.
 */
export async function applyPointerDrop(
  payload: PointerDropPayload,
  trackId: string,
  time: number,
): Promise<void> {
  switch (payload.kind) {
    case "source": {
      const outcome = dropSourceRange(payload.mediaId, trackId, time, payload.component);
      if (!outcome.success) toast.warning(translateNow("Source drop"), outcome.message);
      return;
    }
    case "stock":
    case "browser": {
      try {
        const mediaId = await mediaIdForTimelineDrop(
          payload.kind === "stock" ? { stock: payload.stock } : { browserEntry: payload.entry },
        );
        if (!mediaId) return;
        const placed = await useProjectStore.getState().placeMediaClip(mediaId, trackId, time);
        if (placed.success) {
          const name = payload.kind === "stock" ? payload.stock.item.title : payload.entry.name;
          const track = useProjectStore.getState().project.timeline.tracks.find((t) => t.id === trackId);
          toast.success(translateNow("Added to {name}", { name: track?.name ?? "" }), name);
        } else if (placed.error?.code === "INCOMPATIBLE_TYPE") {
          toast.error(translateNow(placed.error.message), translateNow("Audio tracks only accept sound."));
        }
      } catch (err) {
        console.error("[pointer-drop] Stock or browser drop failed:", err);
      }
      return;
    }
    case "sequence": {
      void placeSequenceOnTimeline(payload.sequenceId, trackId, time);
      return;
    }
    case "text": {
      const created = await insertTimelineOverlay(
        time,
        5,
        (targetTrackId) =>
          useProjectStore.getState().createTextClip(targetTrackId, time, payload.text, 5, payload.style),
        trackId,
      );
      if (created) {
        if (payload.animation) useProjectStore.getState().updateTextAnimation(created.id, payload.animation);
        useUIStore.getState().select({ type: "text-clip", id: created.id, trackId: created.trackId });
      }
      return;
    }
    case "music": {
      const mediaId = await musicMediaId(payload.soundId);
      if (!mediaId) return;
      const placed = await useProjectStore.getState().placeMediaClip(mediaId, trackId, time);
      if (!placed.success) toast.error(translateNow("Could not add sound"), placed.error?.message);
      return;
    }
    case "sticker": {
      const created = await insertTimelineOverlay(
        time,
        5,
        (targetTrackId) =>
          useProjectStore.getState().createStickerClip(
            stickerLibrary.createStickerClip(payload.sticker, targetTrackId, time, 5),
          ),
        trackId,
      );
      if (created) {
        useUIStore.getState().select({ type: "shape-clip", id: created.id, trackId: created.trackId }, false);
      }
      return;
    }
    case "emoji": {
      const artwork = await rasterizeTwemoji(payload.emoji.emoji);
      const created = await insertTimelineOverlay(
        time,
        5,
        (targetTrackId) => {
          const clip = stickerLibrary.createEmojiClip(payload.emoji, targetTrackId, time, 5);
          return useProjectStore.getState().createStickerClip(artwork ? { ...clip, imageUrl: artwork } : clip);
        },
        trackId,
      );
      if (created) {
        useUIStore.getState().select({ type: "shape-clip", id: created.id, trackId: created.trackId }, false);
      }
      return;
    }
    case "effect":
    case "transition":
      // Clip drops are applied by the clip under the release point, not by a lane.
      return;
  }
}

/** Library id of a sound, importing its blob first when it is not there yet. */
async function musicMediaId(soundId: string): Promise<string | null> {
  const store = useProjectStore.getState();
  const existing = store.project.mediaLibrary.items.find(
    (media) => media.metadata.soundLibraryId === soundId && !media.isPlaceholder && (media.blob || media.fileHandle),
  );
  if (existing) return existing.id;
  try {
    const engine = await useEngineStore.getState().getSoundLibraryEngine();
    const blob = engine.getSoundBlob(soundId);
    if (!blob) {
      toast.error(translateNow("Sound unavailable"), translateNow("Choose another sound or reopen the audio browser."));
      return null;
    }
    const sound = engine.getSound(soundId);
    const file = new File([blob], `${sound?.name ?? soundId}.wav`, { type: "audio/wav" });
    const imported = await store.importMedia(file, undefined, { soundLibraryId: soundId });
    if (!imported.success || !imported.actionId) return null;
    return imported.actionId;
  } catch (error) {
    toast.error(
      translateNow("Could not add sound"),
      error instanceof Error ? error.message : translateNow("Try again."),
    );
    return null;
  }
}
