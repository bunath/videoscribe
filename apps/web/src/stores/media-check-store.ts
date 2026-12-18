import { create } from "zustand";

/**
 * Temporary "check this media" preview.
 *
 * The Program preview normally shows only the timeline frame under the
 * playhead. Double-clicking a media tile in Mon média (or Enter / the
 * context menu) opens that media big in the preview so it can be checked
 * before adding it to the timeline. It is NOT a source monitor: there is no
 * separate monitor, no In/Out marks, no insert/overwrite — just the media,
 * shown big.
 *
 * The check is temporary by design: any playhead move (scrub, seek, ruler
 * click) or playback start clears it and the preview returns to the
 * timeline frame. The "+" (add to timeline) button never touches it.
 */
interface MediaCheckState {
  /** Media currently shown big in the preview, or null for the timeline. */
  mediaId: string | null;
  /** Bumped on every open so the view re-mounts even for the same media. */
  nonce: number;
  open: (mediaId: string) => void;
  clear: () => void;
}

export const useMediaCheckStore = create<MediaCheckState>((set, get) => ({
  mediaId: null,
  nonce: 0,
  open: (mediaId: string) =>
    set((state) => ({ mediaId, nonce: state.nonce + 1 })),
  clear: () => {
    if (get().mediaId !== null) set({ mediaId: null });
  },
}));
