import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import type { Project } from "@openreel/core";
import { createEmptyProject } from "../../../stores/project/project-helpers";
import { useProjectStore } from "../../../stores/project-store";
import { useColorMonitorStore } from "../../../stores/color-monitor-store";
import { VideoEffectsSection } from "./VideoEffectsSection";
import { useUIStore } from "../../../stores/ui-store";
import { useTimelineStore } from "../../../stores/timeline-store";

const clipId = "clip-chroma";

const createProjectWithChromaKey = (): Project => {
  const project = createEmptyProject("Chroma Key");
  return {
    ...project,
    timeline: {
      ...project.timeline,
      duration: 5,
      tracks: [
        {
          id: "track-video",
          type: "video",
          name: "V1",
          clips: [
            {
              id: clipId,
              mediaId: "media-1",
              trackId: "track-video",
              startTime: 0,
              duration: 5,
              inPoint: 0,
              outPoint: 5,
              effects: [
                {
                  id: "effect-chroma-1",
                  type: "chromaKey",
                  enabled: true,
                  params: { keyColor: { r: 0, g: 1, b: 0 }, tolerance: 0.3, edgeSoftness: 0.1, spillSuppression: 0 },
                },
              ],
              audioEffects: [],
              transform: {
                position: { x: 0, y: 0 },
                scale: { x: 1, y: 1 },
                rotation: 0,
                anchor: { x: 0.5, y: 0.5 },
                opacity: 1,
              },
              volume: 1,
              keyframes: [],
            },
          ],
          transitions: [],
          locked: false,
          hidden: false,
          muted: false,
          solo: false,
        },
      ],
    },
  } as unknown as Project;
};

describe("VideoEffectsSection chroma key effect", () => {
  beforeEach(() => {
    useProjectStore.setState({ project: createProjectWithChromaKey() });
    useProjectStore.getState().actionHistory.clear();
    useColorMonitorStore.getState().setKeyPicker(null);
  });

  afterEach(() => {
    cleanup();
    useTimelineStore.getState().unlockPlayback();
    useUIStore.setState(state => ({ exportState: { ...state.exportState, isExporting: false }, effectApplicationClipId: null }));
    useColorMonitorStore.getState().setKeyPicker(null);
    vi.restoreAllMocks();
  });

  it("shows the key colour, the eyedropper and the matte sliders", () => {
    render(<VideoEffectsSection clipId={clipId} />);
    expect(screen.getByRole("button", { name: "Key color" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Pick color from preview" })).toBeInTheDocument();
    expect(screen.getByRole("slider", { name: "Tolerance" })).toHaveAttribute("aria-valuenow", "0.3");
    expect(screen.getByRole("slider", { name: "Edge softness" })).toHaveAttribute("aria-valuenow", "0.1");
    expect(screen.getByRole("slider", { name: "Spill suppression" })).toHaveAttribute("aria-valuenow", "0");
  });

  it("writes slider moves back to the effect params", async () => {
    render(<VideoEffectsSection clipId={clipId} />);
    const slider = screen.getByRole("slider", { name: "Tolerance" });
    fireEvent.keyDown(slider, { key: "ArrowRight" });
    await waitFor(() => expect(
      Number(useProjectStore.getState().getVideoEffect(clipId, "effect-chroma-1")?.params.tolerance),
    ).toBeCloseTo(0.31, 2));
  });

  it("arms the Program monitor eyedropper and disarms it on a second click", () => {
    render(<VideoEffectsSection clipId={clipId} />);
    fireEvent.click(screen.getByRole("button", { name: "Pick color from preview" }));
    expect(useColorMonitorStore.getState().keyPicker).toEqual({ clipId, effectId: "effect-chroma-1" });
    fireEvent.click(screen.getByRole("button", { name: "Cancel color pick" }));
    expect(useColorMonitorStore.getState().keyPicker).toBeNull();
  });
});
