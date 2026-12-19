import "../../../test/install-local-storage-mock";
import { act, cleanup, fireEvent, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { Clip, MediaItem, Track } from "@openreel/core";
import { openContextMenu } from "../../../test/open-context-menu";
import { useProjectStore } from "../../../stores/project-store";
import { useTimelineStore } from "../../../stores/timeline-store";
import { useUIStore } from "../../../stores/ui-store";
import { ClipContextMenu } from "./ClipContextMenu";
import { extractAudioTracks } from "../../../services/separate-audio";

vi.mock("../../../services/separate-audio", () => ({ extractAudioTracks: vi.fn() }));
vi.mock("../../../services/media-storage", async (importOriginal) => {
  const actual = await importOriginal<typeof import("../../../services/media-storage")>();
  return {
    ...actual,
    saveMediaBlob: vi.fn().mockResolvedValue(undefined),
    deleteMediaBlob: vi.fn().mockResolvedValue(undefined),
  };
});

const state = () => useProjectStore.getState();
const makeClip = (id: string): Clip => ({
  id, trackId: "main", mediaId: "source", startTime: 0, duration: 8, inPoint: 0, outPoint: 8,
  effects: [], audioEffects: [], keyframes: [], volume: 1,
  transform: { position: { x: 0, y: 0 }, scale: { x: 1, y: 1 }, rotation: 0, opacity: 1, anchor: { x: .5, y: .5 } },
});
const mediaItem: MediaItem = {
  id: "source", name: "Source.mp4", type: "video", blob: null, fileHandle: null, thumbnailUrl: null, waveformData: null,
  metadata: { duration: 20, width: 640, height: 360, frameRate: 25, sampleRate: 48000, channels: 2, codec: "h264", fileSize: 1, audioTrackCount: 1 },
};
const tracks = (): Track[] => [{ id: "main", type: "video", clips: [makeClip("a")], name: "main", transitions: [], locked: false, hidden: false, muted: false, solo: false }];

beforeEach(() => {
  vi.mocked(extractAudioTracks).mockReset().mockImplementation(async (media) => [
    {
      ...media,
      id: "extracted-audio-0",
      name: "Audio 1.wav",
      type: "audio" as const,
      blob: new Blob(["stream-0"], { type: "audio/wav" }),
      metadata: { ...media.metadata, hasVideo: false, hasAudio: true, audioTrackCount: 1 },
      waveformData: new Float32Array([0.5]),
    },
  ]);
  state().createNewProject("Detach audio menu");
  const project = state().project;
  useProjectStore.setState({ project: { ...project, timeline: { ...project.timeline, duration: 8, tracks: tracks() },
    mediaLibrary: { items: [mediaItem] } } });
  useTimelineStore.setState({ playbackLockedReason: null });
  useUIStore.setState({ exportState: { ...useUIStore.getState().exportState, isExporting: false } });
  state().actionHistory.clear();
  state().actionHistory.setAutoGroupWindow(0);
});
afterEach(() => { cleanup(); useUIStore.getState().clearSelection(); });

describe("clip context menu: Detach audio", () => {
  it("detaches the video's audio onto its own track and mutes the video", async () => {
    const clip = state().getClip("a")!;
    openContextMenu(<ClipContextMenu clip={clip} track={state().project.timeline.tracks[0]} />);
    const item = await screen.findByRole("menuitem", { name: "Detach audio" });
    await act(async () => { fireEvent.click(item); });
    await waitFor(() => expect(state().getClip("a")?.volume).toBe(0));
    const separated = state().project.timeline.tracks
      .flatMap((track) => track.clips)
      .filter((c) => c.metadata?.separatedFromClipId === "a");
    expect(separated).toHaveLength(1);
    expect(separated[0].mediaId).toBe("extracted-audio-0");
  });

  it("is disabled once the audio is already separated and absent for audio clips", async () => {
    const audioClip = {
      ...makeClip("audio"),
      trackId: "dialogue",
      mediaId: "extracted-audio-0",
      metadata: { separatedFromClipId: "a" },
    };
    const project = state().project;
    useProjectStore.setState({ project: { ...project, timeline: { ...project.timeline, tracks: [
      ...project.timeline.tracks,
      { id: "dialogue", type: "audio", name: "Audio", clips: [audioClip], transitions: [], locked: false, hidden: false, muted: false, solo: false },
    ] } } });
    const clip = state().getClip("a")!;
    openContextMenu(<ClipContextMenu clip={clip} track={state().project.timeline.tracks[0]} />);
    const item = await screen.findByRole("menuitem", { name: "Detach audio" });
    expect(item).toHaveAttribute("aria-disabled", "true");
    cleanup();
    const audio = state().getClip("audio")!;
    openContextMenu(<ClipContextMenu clip={audio} track={state().project.timeline.tracks[1]} />);
    expect(screen.queryByRole("menuitem", { name: "Detach audio" })).toBeNull();
  });
});
