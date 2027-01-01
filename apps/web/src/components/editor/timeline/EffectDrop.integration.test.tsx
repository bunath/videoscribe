import "../../../test/install-local-storage-mock";
import {
  act,
  cleanup,
  render,
  screen,
  waitFor,
} from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { Clip, Track, MediaItem } from "@openreel/core";
import { EffectsPanel } from "../panels/EffectsTransitionsPanel";
import { Timeline } from "../Timeline";
import { useProjectStore } from "../../../stores/project-store";
import { useUIStore } from "../../../stores/ui-store";
import { useInspectorNavigationStore } from "../../../stores/inspector-navigation-store";
import { useNotificationStore } from "../../../stores/notification-store";
import { firePointer } from "../../../test/pointer-events";

afterEach(() => { cleanup(); vi.restoreAllMocks(); });
describe("effect tile to real timeline clip", () => {
  it.each([
    { tile: "LUT · Warm" },
    { tile: "Stabilize" },
  ])("carries $tile to the clip through the pointer drag", async ({ tile }) => {
    useProjectStore.getState().createNewProject("Effect drop QA");
    useUIStore.getState().clearSelection();
    useInspectorNavigationStore.getState().clearRequest();
    useNotificationStore.getState().clearAll();
    const project = useProjectStore.getState().project;
    const clip: Clip = {
      id: "clip",
      mediaId: "media",
      trackId: "main",
      startTime: 0,
      duration: 5,
      inPoint: 0,
      outPoint: 5,
      volume: 1,
      keyframes: [],
      effects: [],
      audioEffects: [],
      transform: {
        position: { x: 0, y: 0 },
        scale: { x: 1, y: 1 },
        anchor: { x: 0.5, y: 0.5 },
        rotation: 0,
        opacity: 1,
      },
    };
    const track: Track = {
      id: "main",
      name: "Main",
      type: "video",
      clips: [clip],
      transitions: [],
      locked: false,
      muted: false,
      hidden: false,
      solo: false,
    };
    const media: MediaItem = {
      id: "media",
      name: "Source.mp4",
      type: "video",
      fileHandle: null,
      blob: null,
      thumbnailUrl: null,
      waveformData: null,
      metadata: {
        duration: 5,
        width: 640,
        height: 360,
        frameRate: 30,
        codec: "h264",
        sampleRate: 48000,
        channels: 2,
        fileSize: 0,
      },
    };
    useProjectStore.setState({
      project: {
        ...project,
        mediaLibrary: { items: [media] },
        timeline: { ...project.timeline, duration: 5, tracks: [track] },
      },
    });
    render(
      <>
        <EffectsPanel />
        <Timeline />
      </>,
    );
    const tileButton = screen.getByRole("button", { name: new RegExp(`^${tile}\\.`) });
    const target = screen.getByRole("button", {
      name: "Select clip Source.mp4",
    });
    // The clip spans the left of the timeline in the test: the drop point lands on it.
    vi.spyOn(target, "getBoundingClientRect").mockReturnValue({
      left: 0, top: 0, right: 500, bottom: 68, width: 500, height: 68, x: 0, y: 0,
      toJSON: () => ({}),
    } as DOMRect);
    const beforeDrop = useProjectStore.getState().project;
    await act(async () => {
      firePointer(tileButton, "pointerdown", { clientX: 10, clientY: 10, button: 0 });
      firePointer(window, "pointermove", { clientX: 60, clientY: 30 });
      firePointer(window, "pointerup", { clientX: 60, clientY: 30 });
    });
    if (tile === "Stabilize") {
      expect(useInspectorNavigationStore.getState().request).toMatchObject({ clipId: clip.id, sectionId: "stabilization" });
      expect(useUIStore.getState().getSelectedClipIds()).toEqual([clip.id]);
      expect(useProjectStore.getState().project).toBe(beforeDrop);
      expect(useProjectStore.getState().canUndo()).toBe(false);
      expect(useNotificationStore.getState().notifications).toEqual([]);
      expect(screen.queryByRole("img", { name: "Video effects configured" })).toBeNull();
      return;
    }
    await waitFor(() =>
      expect(
        useProjectStore.getState().getClip(clip.id)?.colorGrading?.lut?.size,
      ).toBe(17),
    );
    expect(useUIStore.getState().getSelectedClipIds()).toEqual([clip.id]);
    expect(screen.getByRole("img", { name: "Video effects configured" })).toHaveTextContent("fx");
    await act(async () => { await useProjectStore.getState().undo(); });
    expect(
      useProjectStore.getState().getClip(clip.id)?.colorGrading,
    ).toBeUndefined();
    expect(screen.queryByRole("img", { name: "Video effects configured" })).toBeNull();
  });
});
