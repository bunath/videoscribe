import { beforeEach, describe, expect, it } from "vitest";
import { useMediaCheckStore } from "./media-check-store";
import { useTimelineStore } from "./timeline-store";

/**
 * The preview shows the timeline frame under the playhead. A media check
 * (double-click a media tile) is temporary: any playhead move returns the
 * preview to the timeline.
 */
describe("timeline playhead moves clear a media check", () => {
  beforeEach(() => {
    useMediaCheckStore.setState({ mediaId: null, nonce: 0 });
    useTimelineStore.setState({
      playheadPosition: 0,
      isScrubbing: false,
      scrubPosition: null,
    });
  });

  it("setPlayheadPosition clears the check", () => {
    useMediaCheckStore.getState().open("media-a");
    useTimelineStore.getState().setPlayheadPosition(2.5);
    expect(useMediaCheckStore.getState().mediaId).toBeNull();
    expect(useTimelineStore.getState().playheadPosition).toBe(2.5);
  });

  it("seekTo / seekRelative / seekToStart / seekToEnd clear the check", () => {
    const timeline = useTimelineStore.getState();
    useMediaCheckStore.getState().open("media-a");
    timeline.seekTo(1);
    expect(useMediaCheckStore.getState().mediaId).toBeNull();

    useMediaCheckStore.getState().open("media-a");
    timeline.seekRelative(1);
    expect(useMediaCheckStore.getState().mediaId).toBeNull();

    useMediaCheckStore.getState().open("media-a");
    timeline.seekToStart();
    expect(useMediaCheckStore.getState().mediaId).toBeNull();
    expect(useTimelineStore.getState().playheadPosition).toBe(0);

    useMediaCheckStore.getState().open("media-a");
    timeline.seekToEnd(10);
    expect(useMediaCheckStore.getState().mediaId).toBeNull();
    expect(useTimelineStore.getState().playheadPosition).toBe(10);
  });

  it("scrubbing clears the check at the start, on move and at the end", () => {
    const timeline = useTimelineStore.getState();
    useMediaCheckStore.getState().open("media-a");
    timeline.startScrubbing(3);
    expect(useMediaCheckStore.getState().mediaId).toBeNull();

    useMediaCheckStore.getState().open("media-a");
    timeline.updateScrubPosition(4);
    expect(useMediaCheckStore.getState().mediaId).toBeNull();

    useMediaCheckStore.getState().open("media-a");
    timeline.endScrubbing();
    expect(useMediaCheckStore.getState().mediaId).toBeNull();
  });

  it("opening a media check does not move the playhead", () => {
    useTimelineStore.getState().setPlayheadPosition(5);
    useMediaCheckStore.getState().open("media-a");
    expect(useTimelineStore.getState().playheadPosition).toBe(5);
    expect(useMediaCheckStore.getState().mediaId).toBe("media-a");
  });
});
