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

function renderLane(track: Track) {
  const noop = () => {};
  return render(<TrackLane track={track} allTracks={[track]} pixelsPerSecond={24}
    selectedClipIds={[]} textClips={[]} shapeClips={[]} trackHeights={new Map([[track.id, 68]])}
    timelineRef={{ current: null }} onSelectClip={noop} onDropMedia={noop} onMoveClip={noop}
    onMoveTextClip={noop} onSnapIndicator={noop} onTrimTextClip={noop} onTrimShapeClip={noop}
    scrollX={0} trackHeight={68} onResizeTrack={noop} onSelectTransition={noop} phone />);
}

function dragOverLane(view: ReturnType<typeof render>, trackId: string, mediaId: string) {
  const lane = view.container.querySelector(`[data-track-lane="${trackId}"]`)!;
  fireDrag(lane, "dragover", {
    clientX: 100,
    dataTransfer: {
      getData: () => JSON.stringify({ mediaId }),
      setData: () => {},
      dropEffect: "copy",
      effectAllowed: "copy",
    },
  });
  return lane;
}

describe("drop rejection on audio tracks (Clipchamp)", () => {
  beforeEach(() => {
    const project = useProjectStore.getState().project;
    useProjectStore.setState({
      project: {
        ...project,
        mediaLibrary: { items: [mediaItem("vid", "video"), mediaItem("pic", "image"), mediaItem("snd", "audio")] },
        // The lane's track must exist in the store's project, as in the real timeline.
        timeline: {
          ...project.timeline,
          tracks: [makeTrack("audio", "Music"), makeTrack("video", "Main")],
        },
      },
    });
  });

  it("shows the refusal hint and a none drop effect for a video over an audio track", () => {
    useUIStore.setState({ dragData: { mediaId: "vid", mediaType: "video" } });
    const view = renderLane(makeTrack("audio", "Music"));
    const dataTransfer = {
      getData: () => JSON.stringify({ mediaId: "vid" }),
      setData: () => {},
      dropEffect: "copy",
      effectAllowed: "copy",
    };
    const lane = view.container.querySelector('[data-track-lane="audio-track"]')!;
    fireDrag(lane, "dragover", { clientX: 100, dataTransfer });
    expect(dataTransfer.dropEffect).toBe("none");
    expect(view.getByText("Cannot drop a video on an audio track")).toBeTruthy();
  });

  it("shows the refusal hint for an image over an audio track", () => {
    useUIStore.setState({ dragData: { mediaId: "pic", mediaType: "image" } });
    const view = renderLane(makeTrack("audio", "Music"));
    dragOverLane(view, "audio-track", "pic");
    expect(view.getByText("Cannot drop an image on an audio track")).toBeTruthy();
  });

  it("accepts audio over an audio track and video over a video track", () => {
    useUIStore.setState({ dragData: { mediaId: "snd", mediaType: "audio" } });
    const audioView = renderLane(makeTrack("audio", "Music"));
    dragOverLane(audioView, "audio-track", "snd");
    expect(audioView.getByText("Drop to add clip")).toBeTruthy();
    expect(audioView.queryByText("Cannot drop a video on an audio track")).toBeNull();
    cleanup();

    useUIStore.setState({ dragData: { mediaId: "vid", mediaType: "video" } });
    const videoView = renderLane(makeTrack("video", "Main"));
    dragOverLane(videoView, "video-track", "vid");
    expect(videoView.getByText("Drop to add clip")).toBeTruthy();
    expect(videoView.queryByText("Cannot drop a video on an audio track")).toBeNull();
  });
});
