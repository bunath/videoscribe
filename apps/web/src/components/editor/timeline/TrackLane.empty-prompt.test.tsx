import { cleanup, render } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { Track } from "@openreel/core";
import { TrackLane } from "./TrackLane";

afterEach(() => { cleanup(); vi.restoreAllMocks(); });

function makeTrack(type: Track["type"], name: string): Track {
  return { id: `${type}-track`, type, name, clips: [], transitions: [],
    muted: false, hidden: false, locked: false, solo: false };
}

function renderLane(track: Track) {
  const noop = () => {};
  return render(<TrackLane track={track} allTracks={[track]} pixelsPerSecond={24}
    selectedClipIds={[]} textClips={[]} shapeClips={[]} trackHeights={new Map([[track.id, 68]])}
    timelineRef={{ current: null }} onSelectClip={noop} onDropMedia={noop} onMoveClip={noop}
    onMoveTextClip={noop} onSnapIndicator={noop} onTrimTextClip={noop} onTrimShapeClip={noop}
    scrollX={0} trackHeight={68} onResizeTrack={noop} onSelectTransition={noop} phone />);
}

describe("empty timeline lane prompt (Clipchamp)", () => {
  it("shows “Add text” on an empty text track", () => {
    const view = renderLane(makeTrack("text", "Titles"));
    expect(view.getByText("Add text")).toBeTruthy();
  });

  it("shows “Add sound” on an empty audio track", () => {
    const view = renderLane(makeTrack("audio", "Music"));
    expect(view.getByText("Add sound")).toBeTruthy();
  });

  it("shows no prompt on an empty video track", () => {
    const view = renderLane(makeTrack("video", "Main"));
    expect(view.queryByText("Add text")).toBeNull();
    expect(view.queryByText("Add sound")).toBeNull();
  });
});
