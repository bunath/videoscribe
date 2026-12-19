import { act, cleanup, fireEvent, render } from "@testing-library/react";
import { Profiler } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { MediaItem } from "@openreel/core";
import { AssetsPanel } from "./AssetsPanel";
import { createEmptyProject } from "../../stores/project/project-helpers";
import { useProjectStore } from "../../stores/project-store";
import { useTimelineStore } from "../../stores/timeline-store";
import { useUIStore } from "../../stores/ui-store";
import { useMediaCheckStore } from "../../stores/media-check-store";
import { useSourceMonitorStore } from "../../stores/source-monitor-store";

const media: MediaItem[] = ["First video", "Second video"].map((name, index) => ({
  id: `video-${index}`, name, type: "video", blob: null, fileHandle: null,
  thumbnailUrl: `blob:thumbnail-${index}`, waveformData: null,
  metadata: { duration: 5, width: 1920, height: 1080, frameRate: 30, codec: "vp9",
    sampleRate: 0, channels: 0, fileSize: 1024, hasVideo: true, hasAudio: false },
}));

describe("asset selection and insertion", () => {
  beforeEach(() => {
    const project = createEmptyProject("Media selection");
    useProjectStore.setState({ hasOpenProject: true, project: {
      ...project, settings: { ...project.settings, width: 1920, height: 1080 },
      mediaLibrary: { items: [...media] },
    } });
    useUIStore.getState().clearSelection();
    useTimelineStore.setState({ playheadPosition: 2 });
    useProjectStore.getState().actionExecutor.getHistory().clear();
  });
  afterEach(() => { cleanup(); vi.restoreAllMocks(); useUIStore.getState().clearSelection(); });

  it("refreshes the media list through actual media deletion and Undo", async () => {
    const view = render(<AssetsPanel />);
    // Façon Clipchamp : le pied du panneau affiche l'aide au glisser-déposer,
    // plus le total des médias (le total a disparu du footer).
    const footer = () => view.container.querySelector(".workspace-panel-footer");
    expect(footer()).toHaveTextContent("Drag and drop files here or click Import");
    expect(view.getByRole("button", { name: "Select media First video" })).toBeInTheDocument();
    expect(view.getByRole("button", { name: "Select media Second video" })).toBeInTheDocument();
    await act(async () => { await useProjectStore.getState().deleteMedia(media[1].id); });
    expect(view.queryByRole("button", { name: "Select media Second video" })).toBeNull();
    await act(async () => { await useProjectStore.getState().undo(); });
    expect(view.getByRole("button", { name: "Select media Second video" })).toBeInTheDocument();
  });

  it("keeps a populated media library idle during playback and inserts at the current time", async () => {
    const project = useProjectStore.getState().project;
    useProjectStore.setState({ project: { ...project, mediaLibrary: {
      items: Array.from({ length: 64 }, (_, index) => ({ ...media[0], id: `asset-${index}`, name: `Asset ${index}` })),
    } } });
    const insert = vi.spyOn(useProjectStore.getState(), "placeMediaClip").mockResolvedValue({ success: true });
    const commits = vi.fn();
    const view = render(<Profiler id="media-library" onRender={commits}><AssetsPanel /></Profiler>);
    commits.mockClear();
    for (let frame = 1; frame <= 60; frame++) {
      act(() => useTimelineStore.getState().setPlayheadPosition(2 + frame / 60));
    }
    act(() => useTimelineStore.getState().setPlayheadPosition(9.25));
    expect(commits).not.toHaveBeenCalled();
    // Single-click previews the media big in the Program preview (a
    // temporary media check); it does not touch the timeline and does not
    // open the Source monitor.
    fireEvent.click(view.getByRole("button", { name: "Select media Asset 0" }));
    expect(insert).not.toHaveBeenCalled();
    expect(useMediaCheckStore.getState().mediaId).toBe("asset-0");
    expect(useSourceMonitorStore.getState()).toMatchObject({ tab: "program", mediaId: null });
    // The actions menu places it at the current time.
    fireEvent.keyDown(view.getByRole("button", { name: "Media actions for Asset 0" }), { key: "ArrowDown" });
    fireEvent.click(await view.findByRole("menuitem", { name: "Add to timeline" }));
    expect(insert).toHaveBeenCalledWith("asset-0", undefined, 9.25);
    fireEvent.click(view.getByRole("button", { name: "Select media Asset 1" }));
    expect(commits).toHaveBeenCalled();
  });

  it("opens the preview on a plain click but not on a modifier-click", async () => {
    const view = render(<AssetsPanel />);
    fireEvent.click(view.getByRole("button", { name: "Select media First video" }));
    expect(useMediaCheckStore.getState().mediaId).toBe("video-0");
    // Ctrl-click only extends the selection: the preview stays on the first item.
    fireEvent.click(view.getByRole("button", { name: "Select media Second video" }), { ctrlKey: true });
    expect(useMediaCheckStore.getState().mediaId).toBe("video-0");
    expect(useUIStore.getState().getSelectedClipIds()).toEqual(
      expect.arrayContaining(["video-0", "video-1"]),
    );
  });
});
