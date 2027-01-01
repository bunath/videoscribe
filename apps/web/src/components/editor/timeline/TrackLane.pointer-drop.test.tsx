import { act, cleanup, render } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { firePointer } from "../../../test/pointer-events";
import type { MediaItem, Track } from "@openreel/core";
import { TrackLane } from "./TrackLane";
import { useProjectStore } from "../../../stores/project-store";
import { useUIStore } from "../../../stores/ui-store";
import {
  beginMediaPointerDrag,
  POINTER_MEDIA_DROP_EVENT,
  type PointerMediaDropDetail,
} from "../media-pointer-drag";

afterEach(() => { cleanup(); vi.restoreAllMocks(); });

function makeTrack(type: Track["type"], name: string): Track {
  return { id: `${type}-track`, type, name, clips: [], transitions: [],
    muted: false, hidden: false, locked: false, solo: false };
}

function mediaItem(id: string, type: MediaItem["type"]): MediaItem {
  return {
    id, name: `${id}`, type, fileHandle: null, blob: null,
    metadata: { duration: 5, width: 1920, height: 1080, frameRate: 30, codec: "h264", sampleRate: 48000, channels: 2, fileSize: 1 },
    thumbnailUrl: null, waveformData: null,
  };
}

beforeEach(() => {
  useUIStore.getState().endDrag();
  const project = useProjectStore.getState().project;
  useProjectStore.setState({
    project: {
      ...project,
      mediaLibrary: { items: [mediaItem("vid", "video"), mediaItem("snd", "audio")] },
      timeline: {
        ...project.timeline,
        tracks: [makeTrack("video", "Main"), makeTrack("audio", "Music")],
      },
    },
  });
});

function renderLane(track: Track, onDropMedia: (trackId: string, mediaId: string, startTime: number) => void) {
  const noop = () => {};
  return render(<TrackLane track={track} allTracks={[track]} pixelsPerSecond={24}
    selectedClipIds={[]} textClips={[]} shapeClips={[]} trackHeights={new Map([[track.id, 68]])}
    timelineRef={{ current: null }} onSelectClip={noop} onDropMedia={onDropMedia} onMoveClip={noop}
    onMoveTextClip={noop} onSnapIndicator={noop} onTrimTextClip={noop} onTrimShapeClip={noop}
    scrollX={0} trackHeight={68} onResizeTrack={noop} onSelectTransition={noop} phone />);
}

/** The lane occupies the full width in the test, so a pointer at x is over it. */
function mockLaneRect(lane: Element): void {
  vi.spyOn(lane, "getBoundingClientRect").mockReturnValue({
    left: 0, top: 0, right: 1000, bottom: 68, width: 1000, height: 68, x: 0, y: 0,
    toJSON: () => ({}),
  } as DOMRect);
}

function dispatchPointerDrop(detail: PointerMediaDropDetail): void {
  act(() => {
    window.dispatchEvent(new CustomEvent<PointerMediaDropDetail>(POINTER_MEDIA_DROP_EVENT, { detail }));
  });
}

describe("media tile pointer drag onto a video track", () => {
  it("shows the drop indicator while the pointer drag hovers the lane", () => {
    const view = renderLane(makeTrack("video", "Main"), vi.fn());
    const lane = view.container.querySelector('[data-track-lane="video-track"]')!;
    mockLaneRect(lane);
    act(() => { useUIStore.getState().startPointerDrag("vid", "video", 120, 30); });
    expect(view.getByText("Drop to add clip")).toBeTruthy();
    act(() => { useUIStore.getState().endPointerDrag(); });
    expect(view.queryByText("Drop to add clip")).toBeNull();
  });

  it("drops the clip on the hovered track at the pointer time on release", () => {
    const onDropMedia = vi.fn();
    const view = renderLane(makeTrack("video", "Main"), onDropMedia);
    const lane = view.container.querySelector('[data-track-lane="video-track"]')!;
    mockLaneRect(lane);
    // x=120 at 24 px/s is 5 s, on the 1 s snap grid.
    dispatchPointerDrop({ mediaId: "vid", clientX: 120, clientY: 30 });
    expect(onDropMedia).toHaveBeenCalledTimes(1);
    expect(onDropMedia.mock.calls[0][0]).toBe("video-track");
    expect(onDropMedia.mock.calls[0][1]).toBe("vid");
    expect(onDropMedia.mock.calls[0][2]).toBe(5);
  });

  it("drops nothing when the pointer is released outside the lane", () => {
    const onDropMedia = vi.fn();
    const view = renderLane(makeTrack("video", "Main"), onDropMedia);
    const lane = view.container.querySelector('[data-track-lane="video-track"]')!;
    mockLaneRect(lane);
    dispatchPointerDrop({ mediaId: "vid", clientX: 2000, clientY: 30 });
    expect(onDropMedia).not.toHaveBeenCalled();
  });

  it("rejects a video on an audio track during a pointer drag", () => {
    const view = renderLane(makeTrack("audio", "Music"), vi.fn());
    const lane = view.container.querySelector('[data-track-lane="audio-track"]')!;
    mockLaneRect(lane);
    act(() => { useUIStore.getState().startPointerDrag("vid", "video", 120, 30); });
    expect(view.getByText("Cannot drop a video on an audio track")).toBeTruthy();
  });

  it("shows a drop ghost sized to the media at the pointer time", () => {
    const view = renderLane(makeTrack("video", "Main"), vi.fn());
    const lane = view.container.querySelector('[data-track-lane="video-track"]')!;
    mockLaneRect(lane);
    act(() => { useUIStore.getState().startPointerDrag("vid", "video", 120, 30); });
    const ghost = view.container.querySelector("[data-drop-ghost]") as HTMLElement;
    expect(ghost).toBeTruthy();
    // 5 s media at 24 px/s, dropped at 5 s.
    expect(ghost.style.left).toBe("120px");
    expect(ghost.style.width).toBe("120px");
    act(() => { useUIStore.getState().endPointerDrag(); });
    expect(view.container.querySelector("[data-drop-ghost]")).toBeNull();
  });

  it("moves the drop ghost with the pointer", () => {
    const view = renderLane(makeTrack("video", "Main"), vi.fn());
    const lane = view.container.querySelector('[data-track-lane="video-track"]')!;
    mockLaneRect(lane);
    act(() => { useUIStore.getState().startPointerDrag("vid", "video", 120, 30); });
    act(() => { useUIStore.getState().updatePointerDrag(240, 30); });
    const ghost = view.container.querySelector("[data-drop-ghost]") as HTMLElement;
    expect(ghost).toBeTruthy();
    expect(ghost.style.left).toBe("240px");
    expect(ghost.style.width).toBe("120px");
    act(() => { useUIStore.getState().endPointerDrag(); });
  });

  it("hides the drop ghost when the pointer leaves the lane", () => {
    const view = renderLane(makeTrack("video", "Main"), vi.fn());
    const lane = view.container.querySelector('[data-track-lane="video-track"]')!;
    mockLaneRect(lane);
    act(() => { useUIStore.getState().startPointerDrag("vid", "video", 120, 30); });
    expect(view.container.querySelector("[data-drop-ghost]")).toBeTruthy();
    act(() => { useUIStore.getState().updatePointerDrag(2000, 30); });
    expect(view.container.querySelector("[data-drop-ghost]")).toBeNull();
    act(() => { useUIStore.getState().endPointerDrag(); });
  });

  it("shows a rejected drop ghost for a video on an audio track", () => {
    const view = renderLane(makeTrack("audio", "Music"), vi.fn());
    const lane = view.container.querySelector('[data-track-lane="audio-track"]')!;
    mockLaneRect(lane);
    act(() => { useUIStore.getState().startPointerDrag("vid", "video", 120, 30); });
    const ghost = view.container.querySelector("[data-drop-ghost]") as HTMLElement;
    expect(ghost).toBeTruthy();
    expect(ghost.classList.contains("rejected")).toBe(true);
    act(() => { useUIStore.getState().endPointerDrag(); });
  });
});

describe("drop ghost through a full pointer gesture", () => {
  it("shows the ghost during the drag and hides it on pointerup", () => {
    const onDropMedia = vi.fn();
    const view = renderLane(makeTrack("video", "Main"), onDropMedia);
    const lane = view.container.querySelector('[data-track-lane="video-track"]')!;
    mockLaneRect(lane);
    const stop = beginMediaPointerDrag({ id: "vid", type: "video" }, 120, 30, 1);
    firePointer(window, "pointermove", { clientX: 200, clientY: 30 });
    const ghost = view.container.querySelector("[data-drop-ghost]") as HTMLElement;
    expect(ghost).toBeTruthy();
    // 200 px is 8.33 s, snapped to the 8 s grid point.
    expect(ghost.style.left).toBe("192px");
    firePointer(window, "pointerup", { clientX: 200, clientY: 30 });
    expect(view.container.querySelector("[data-drop-ghost]")).toBeNull();
    expect(onDropMedia).toHaveBeenCalledTimes(1);
    expect(onDropMedia.mock.calls[0][2]).toBe(8);
    stop();
  });

  it("hides the ghost on pointercancel without dropping", () => {
    const onDropMedia = vi.fn();
    const view = renderLane(makeTrack("video", "Main"), onDropMedia);
    const lane = view.container.querySelector('[data-track-lane="video-track"]')!;
    mockLaneRect(lane);
    const stop = beginMediaPointerDrag({ id: "vid", type: "video" }, 120, 30, 1);
    firePointer(window, "pointermove", { clientX: 200, clientY: 30 });
    expect(view.container.querySelector("[data-drop-ghost]")).toBeTruthy();
    firePointer(window, "pointercancel", { clientX: 200, clientY: 30 });
    expect(view.container.querySelector("[data-drop-ghost]")).toBeNull();
    expect(onDropMedia).not.toHaveBeenCalled();
    stop();
  });
});
