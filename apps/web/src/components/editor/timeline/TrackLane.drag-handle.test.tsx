import { cleanup, fireEvent, render } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { Track } from "@openreel/core";
import { TrackLane } from "./TrackLane";

afterEach(() => { cleanup(); vi.restoreAllMocks(); });

function makeTrack(type: Track["type"], name: string): Track {
  return { id: `${type}-track`, type, name, clips: [], transitions: [],
    muted: false, hidden: false, locked: false, solo: false };
}

function renderLane(track: Track, dragProps: Record<string, unknown> = {}) {
  const noop = () => {};
  return render(<TrackLane track={track} allTracks={[track]} pixelsPerSecond={24}
    selectedClipIds={[]} textClips={[]} shapeClips={[]} trackHeights={new Map([[track.id, 68]])}
    timelineRef={{ current: null }} onSelectClip={noop} onDropMedia={noop} onMoveClip={noop}
    onMoveTextClip={noop} onSnapIndicator={noop} onTrimTextClip={noop} onTrimShapeClip={noop}
    scrollX={0} trackHeight={68} onResizeTrack={noop} onSelectTransition={noop} {...dragProps} />);
}

describe("track drag handle (Clipchamp: no track headers)", () => {
  it("renders a drag grip on the left edge of the lane", () => {
    const view = renderLane(makeTrack("video", "Main"), { onTrackDragStart: () => {} });
    expect(view.container.querySelector('[data-track-drag-handle="video-track"]')).toBeTruthy();
  });

  it("renders no grip on phones or without drag handlers", () => {
    const view = renderLane(makeTrack("video", "Main"));
    expect(view.container.querySelector("[data-track-drag-handle]")).toBeNull();
    cleanup();
    const phoneView = renderLane(makeTrack("video", "Main"), { onTrackDragStart: () => {}, phone: true });
    expect(phoneView.container.querySelector("[data-track-drag-handle]")).toBeNull();
  });

  it("starts a track drag from the grip and drops it on a lane", () => {
    const onTrackDragStart = vi.fn();
    const onTrackDrop = vi.fn();
    const view = renderLane(makeTrack("video", "Main"), {
      draggedTrackId: "video-track", onTrackDragStart, onTrackDrop,
    });
    const grip = view.container.querySelector('[data-track-drag-handle="video-track"]')!;
    fireEvent.dragStart(grip, { dataTransfer: { setData: vi.fn(), effectAllowed: "move" } });
    expect(onTrackDragStart).toHaveBeenCalledTimes(1);
    const lane = view.container.querySelector('[data-track-lane="video-track"]')!;
    fireEvent.drop(lane, { dataTransfer: { getData: () => "video-track", files: [] } });
    expect(onTrackDrop).toHaveBeenCalledTimes(1);
  });

  it("shows an insertion line when another track is dragged over the lane", () => {
    const view = renderLane(makeTrack("video", "Main"), {
      draggedTrackId: "audio-track", onTrackDragOver: () => {},
    });
    const lane = view.container.querySelector('[data-track-lane="video-track"]')!;
    fireEvent.dragOver(lane, { dataTransfer: { dropEffect: "move" } });
    expect(lane.querySelector("div[aria-hidden='true'].bg-accent")).toBeTruthy();
  });
});
