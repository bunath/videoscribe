import { act, cleanup, render } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { MediaItem, Track } from "@openreel/core";
import { TrackLane } from "./TrackLane";
import { useProjectStore } from "../../../stores/project-store";
import { useUIStore } from "../../../stores/ui-store";
import type { PointerDropPayload } from "../pointer-drop";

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

function renderLane(track: Track) {
  const noop = () => {};
  return render(<TrackLane track={track} allTracks={[track]} pixelsPerSecond={24}
    selectedClipIds={[]} textClips={[]} shapeClips={[]} trackHeights={new Map([[track.id, 68]])}
    timelineRef={{ current: null }} onSelectClip={noop} onDropMedia={noop} onMoveClip={noop}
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

function startDrop(payload: PointerDropPayload, clientX = 120, clientY = 30): void {
  act(() => { useUIStore.getState().startPointerDrop(payload, clientX, clientY); });
}

function endDrop(): void {
  act(() => { useUIStore.getState().endPointerDrop(); });
}

function ghost(view: ReturnType<typeof render>): HTMLElement | null {
  return view.container.querySelector("[data-drop-ghost]") as HTMLElement | null;
}

const textPayload: PointerDropPayload = { kind: "text", text: "Title", style: { fontSize: 64 } };
const musicPayload: PointerDropPayload = { kind: "music", soundId: "s1", duration: 12 };
const stickerPayload: PointerDropPayload = {
  kind: "sticker",
  sticker: { id: "st1", name: "Star", category: "shapes", imageUrl: null } as never,
};
const sourcePayload: PointerDropPayload = { kind: "source", mediaId: "vid", component: "both" };
const stockPayload: PointerDropPayload = {
  kind: "stock",
  stock: { source: "footage", item: { id: "f1", title: "Clip", duration: 8 } } as never,
};
const sequencePayload: PointerDropPayload = { kind: "sequence", sequenceId: "seq-1" };
const effectPayload: PointerDropPayload = { kind: "effect", effectType: "blur" };

describe("pointer drop ghost per element kind", () => {
  it("shows a 5 s text ghost at the pointer time on a video track", () => {
    const view = renderLane(makeTrack("video", "Main"));
    mockLaneRect(view.container.querySelector('[data-track-lane="video-track"]')!);
    startDrop(textPayload);
    const el = ghost(view);
    expect(el).toBeTruthy();
    expect(el!.style.left).toBe("120px");
    expect(el!.style.width).toBe("120px");
    endDrop();
    expect(ghost(view)).toBeNull();
  });

  it("rejects text on an audio track with a red ghost", () => {
    const view = renderLane(makeTrack("audio", "Music"));
    mockLaneRect(view.container.querySelector('[data-track-lane="audio-track"]')!);
    startDrop(textPayload);
    expect(view.getByText("Audio tracks only accept sound.")).toBeTruthy();
    const el = ghost(view);
    expect(el).toBeTruthy();
    expect(el!.className).toContain("rejected");
    endDrop();
    expect(ghost(view)).toBeNull();
  });

  it("shows a music ghost sized to the sound duration on an audio track", () => {
    const view = renderLane(makeTrack("audio", "Music"));
    mockLaneRect(view.container.querySelector('[data-track-lane="audio-track"]')!);
    startDrop(musicPayload);
    const el = ghost(view);
    expect(el).toBeTruthy();
    expect(el!.style.left).toBe("120px");
    // 12 s sound at 24 px/s.
    expect(el!.style.width).toBe("288px");
    endDrop();
    expect(ghost(view)).toBeNull();
  });

  it("accepts music on a video track", () => {
    const view = renderLane(makeTrack("video", "Main"));
    mockLaneRect(view.container.querySelector('[data-track-lane="video-track"]')!);
    startDrop(musicPayload);
    expect(ghost(view)).toBeTruthy();
    expect(view.queryByText("Audio tracks only accept sound.")).toBeNull();
    endDrop();
  });

  it("shows a 5 s sticker ghost on a video track and rejects it on audio", () => {
    const video = renderLane(makeTrack("video", "Main"));
    mockLaneRect(video.container.querySelector('[data-track-lane="video-track"]')!);
    startDrop(stickerPayload);
    expect(ghost(video)?.style.width).toBe("120px");
    endDrop();
    cleanup();
    const audio = renderLane(makeTrack("audio", "Music"));
    mockLaneRect(audio.container.querySelector('[data-track-lane="audio-track"]')!);
    startDrop(stickerPayload);
    expect(audio.getByText("Audio tracks only accept sound.")).toBeTruthy();
    endDrop();
  });

  it("shows a source ghost sized to the media on a video track", () => {
    const view = renderLane(makeTrack("video", "Main"));
    mockLaneRect(view.container.querySelector('[data-track-lane="video-track"]')!);
    startDrop(sourcePayload);
    const el = ghost(view);
    expect(el).toBeTruthy();
    // 5 s media at 24 px/s.
    expect(el!.style.width).toBe("120px");
    endDrop();
    expect(ghost(view)).toBeNull();
  });

  it("shows a stock ghost sized to the footage duration", () => {
    const view = renderLane(makeTrack("video", "Main"));
    mockLaneRect(view.container.querySelector('[data-track-lane="video-track"]')!);
    startDrop(stockPayload);
    const el = ghost(view);
    expect(el).toBeTruthy();
    // 8 s footage at 24 px/s.
    expect(el!.style.width).toBe("192px");
    endDrop();
    expect(ghost(view)).toBeNull();
  });

  it("shows a sequence ghost and hides it on release", () => {
    const view = renderLane(makeTrack("video", "Main"));
    mockLaneRect(view.container.querySelector('[data-track-lane="video-track"]')!);
    startDrop(sequencePayload);
    expect(ghost(view)).toBeTruthy();
    endDrop();
    expect(ghost(view)).toBeNull();
  });

  it("shows no lane ghost for an effect drop (it targets a clip)", () => {
    const view = renderLane(makeTrack("video", "Main"));
    mockLaneRect(view.container.querySelector('[data-track-lane="video-track"]')!);
    startDrop(effectPayload);
    expect(ghost(view)).toBeNull();
    expect(view.queryByText("Drop to add clip")).toBeNull();
    endDrop();
  });

  it("hides the ghost when the pointer leaves the lane", () => {
    const view = renderLane(makeTrack("video", "Main"));
    mockLaneRect(view.container.querySelector('[data-track-lane="video-track"]')!);
    startDrop(textPayload);
    expect(ghost(view)).toBeTruthy();
    act(() => { useUIStore.getState().updatePointerDrop(2000, 30); });
    expect(ghost(view)).toBeNull();
    endDrop();
  });
});
