import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { MediaItem } from "@openreel/core";
import { AssetsPanel } from "./AssetsPanel";
import { createEmptyProject } from "../../stores/project/project-helpers";
import { useProjectStore } from "../../stores/project-store";
import { useTimelineStore } from "../../stores/timeline-store";
import { useUIStore } from "../../stores/ui-store";

const media: MediaItem[] = ["First video", "Second video"].map((name, index) => ({
  id: `video-${index}`, name, type: "video", blob: null, fileHandle: null,
  thumbnailUrl: `blob:thumbnail-${index}`, waveformData: null,
  metadata: { duration: 5, width: 1920, height: 1080, frameRate: 30, codec: "vp9",
    sampleRate: 0, channels: 0, fileSize: 1024, hasVideo: true, hasAudio: false },
}));

function seedProject(withMedia: boolean) {
  const project = createEmptyProject("Clipchamp media QA");
  useProjectStore.setState({ hasOpenProject: true, project: {
    ...project, settings: { ...project.settings, width: 1920, height: 1080 },
    mediaLibrary: { items: withMedia ? [...media] : [] },
  } });
  useUIStore.getState().clearSelection();
  useTimelineStore.setState({ playheadPosition: 0 });
  useProjectStore.getState().actionExecutor.getHistory().clear();
}

describe("My media panel, Clipchamp mockup", () => {
  afterEach(() => { cleanup(); vi.restoreAllMocks(); useUIStore.getState().clearSelection(); });

  it("shows a Project media heading and one big Import button, no stock/recordings tabs", () => {
    seedProject(true);
    render(<AssetsPanel />);
    expect(screen.getByRole("heading", { name: "Project media" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Import" })).toHaveClass("workspace-import-big");
    expect(screen.queryByText("Stock")).toBeNull();
    expect(screen.queryByText("Recordings")).toBeNull();
    expect(screen.queryByRole("button", { name: "Record" })).toBeNull();
    expect(screen.getByText("Drag and drop files here or click Import to add videos, images and audio.")).toBeInTheDocument();
  });

  it("shows the drag-and-drop help and no other ways to start when empty", () => {
    seedProject(false);
    render(<AssetsPanel />);
    expect(screen.getByText("Drop video, audio or images")).toBeInTheDocument();
    expect(screen.queryByText("OTHER WAYS TO START")).toBeNull();
    expect(screen.queryByText("Record screen or camera")).toBeNull();
    expect(screen.queryByText("Browse stock footage")).toBeNull();
    expect(screen.getByText("Drag and drop files here or click Import to add videos, images and audio.")).toBeInTheDocument();
  });
});
