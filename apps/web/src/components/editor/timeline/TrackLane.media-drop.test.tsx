import { cleanup, render } from "@testing-library/react";
import { fireDrag } from "../../../test/drag-events";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { MediaItem, Track } from "@openreel/core";
import { TrackLane } from "./TrackLane";
import { useProjectStore } from "../../../stores/project-store";
import { useUIStore } from "../../../stores/ui-store";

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

/**
 * DataTransfer as a real browser (Chromium/WebView2) exposes it: during
 * dragover the payload is unreadable (protected mode, getData returns ""),
 * the type list stays visible, and the stored payload only becomes readable
 * at drop time. jsdom tests that stub getData to always return the payload
 * hide every bug that depends on this.
 */
class ChromiumDataTransfer {
  private store = new Map<string, string>();
  phase: "dragstart" | "dragover" | "drop" = "dragstart";
  dropEffect = "none";
  effectAllowed = "uninitialized";
  files: File[] = [];
  get types(): string[] { return [...this.store.keys()]; }
  setData(type: string, value: string): void { this.store.set(type, value); }
  getData(type: string): string {
    if (this.phase === "dragover") return "";
    return this.store.get(type) ?? "";
  }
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

/** What the media tile's dragstart writes, copied from the panel handler. */
function tileDragStart(dt: ChromiumDataTransfer, mediaId: string): void {
  dt.setData("application/json", JSON.stringify({ mediaId }));
  dt.setData("application/x-openreel-media-ids", JSON.stringify([mediaId]));
  dt.effectAllowed = "copyMove";
  useUIStore.getState().startDrag("media", { mediaId, mediaType: "video" });
}

describe("media drag from the Import tab onto a video track", () => {
  it("accepts the drop: copy cursor on hover, onDropMedia on release", () => {
    const onDropMedia = vi.fn();
    const view = renderLane(makeTrack("video", "Main"), onDropMedia);
    const lane = view.container.querySelector('[data-track-lane="video-track"]')!;
    const dt = new ChromiumDataTransfer();
    tileDragStart(dt, "vid");

    dt.phase = "dragover";
    fireDrag(lane, "dragover", { clientX: 100, dataTransfer: dt });
    expect(dt.dropEffect).toBe("copy");
    expect(view.getByText("Drop to add clip")).toBeTruthy();
    const ghost = view.container.querySelector("[data-drop-ghost]") as HTMLElement;
    expect(ghost).toBeTruthy();
    // 100 px is 4.17 s, snapped to the 4 s grid point; 5 s media at 24 px/s.
    expect(ghost.style.left).toBe("96px");
    expect(ghost.style.width).toBe("120px");

    dt.phase = "drop";
    fireDrag(lane, "drop", { clientX: 100, dataTransfer: dt });
    expect(view.container.querySelector("[data-drop-ghost]")).toBeNull();
    expect(onDropMedia).toHaveBeenCalledTimes(1);
    expect(onDropMedia.mock.calls[0][0]).toBe("video-track");
    expect(onDropMedia.mock.calls[0][1]).toBe("vid");
    expect(onDropMedia.mock.calls[0][2]).toBe(4);
  });

  it("drops the media from the drag store when the DataTransfer payload is lost", () => {
    const onDropMedia = vi.fn();
    const view = renderLane(makeTrack("video", "Main"), onDropMedia);
    const lane = view.container.querySelector('[data-track-lane="video-track"]')!;
    // The native drag session lost the payload before the drop: the drag
    // store is the only remaining source of the dragged media.
    useUIStore.getState().startDrag("media", { mediaId: "vid", mediaType: "video" });
    const dt = new ChromiumDataTransfer();
    dt.phase = "drop";
    fireDrag(lane, "drop", { clientX: 100, dataTransfer: dt });
    expect(onDropMedia).toHaveBeenCalledTimes(1);
    expect(onDropMedia.mock.calls[0][0]).toBe("video-track");
    expect(onDropMedia.mock.calls[0][1]).toBe("vid");
    expect(onDropMedia.mock.calls[0][2]).toBe(4);
  });
});
