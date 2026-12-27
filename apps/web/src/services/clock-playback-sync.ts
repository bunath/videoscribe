import { useTimelineStore } from "../stores/timeline-store";

/** Clock states the preview clock reports. */
export type ClockPlaybackState = "stopped" | "playing" | "paused";

/**
 * Mirror the master clock into the timeline store. The clock is the part that
 * actually advances time and sound, so the store (and the play button reading
 * it) must track it: when the clock runs, the store says playing; when it
 * stops, a store that says playing falls back to paused. Paused and stopped
 * stay distinct in the store.
 */
export function syncPlaybackStateFromClock(clockState: ClockPlaybackState): void {
  const store = useTimelineStore.getState();
  if (clockState === "playing") {
    if (store.playbackState !== "playing") store.play();
  } else if (store.playbackState === "playing") {
    store.pause();
  }
}
