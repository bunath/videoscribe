import { beforeEach, describe, expect, it } from "vitest";
import { useTimelineStore } from "../stores/timeline-store";
import { syncPlaybackStateFromClock } from "./clock-playback-sync";

beforeEach(() => {
  useTimelineStore.setState({ playbackState: "stopped", playbackLockedReason: null });
});

describe("syncPlaybackStateFromClock", () => {
  it("pauses the store when the clock stops while the store says playing", () => {
    useTimelineStore.setState({ playbackState: "playing" });
    syncPlaybackStateFromClock("paused");
    expect(useTimelineStore.getState().playbackState).toBe("paused");
  });

  it("pauses the store when the clock reports stopped while the store says playing", () => {
    useTimelineStore.setState({ playbackState: "playing" });
    syncPlaybackStateFromClock("stopped");
    expect(useTimelineStore.getState().playbackState).toBe("paused");
  });

  it("plays the store when the clock starts while the store says paused", () => {
    useTimelineStore.setState({ playbackState: "paused" });
    syncPlaybackStateFromClock("playing");
    expect(useTimelineStore.getState().playbackState).toBe("playing");
  });

  it("leaves a paused store paused when the clock reports stopped", () => {
    useTimelineStore.setState({ playbackState: "paused" });
    syncPlaybackStateFromClock("stopped");
    expect(useTimelineStore.getState().playbackState).toBe("paused");
  });

  it("leaves a stopped store stopped when the clock reports paused", () => {
    useTimelineStore.setState({ playbackState: "stopped" });
    syncPlaybackStateFromClock("paused");
    expect(useTimelineStore.getState().playbackState).toBe("stopped");
  });

  it("does nothing when the store already matches the clock", () => {
    useTimelineStore.setState({ playbackState: "playing" });
    syncPlaybackStateFromClock("playing");
    expect(useTimelineStore.getState().playbackState).toBe("playing");
    useTimelineStore.setState({ playbackState: "stopped" });
    syncPlaybackStateFromClock("stopped");
    expect(useTimelineStore.getState().playbackState).toBe("stopped");
  });
});
