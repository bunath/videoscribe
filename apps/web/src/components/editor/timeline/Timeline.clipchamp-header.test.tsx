import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { Timeline } from "../Timeline";
import { useKeyboardShortcuts } from "../../../hooks/useKeyboardShortcuts";
import { keyboardShortcuts } from "../../../services/keyboard-shortcuts";
import { useEditorWorkspaceStore } from "../../../stores/editor-workspace-store";
import { useProjectStore } from "../../../stores/project-store";
import { useTimelineStore } from "../../../stores/timeline-store";
import { useUIStore } from "../../../stores/ui-store";
import { createEmptyProject } from "../../../stores/project/project-helpers";

function Harness() {
  useKeyboardShortcuts();
  return <Timeline />;
}

beforeEach(() => {
  useProjectStore.setState({
    project: createEmptyProject("Clipchamp timeline"),
    hasOpenProject: true,
  });
  useEditorWorkspaceStore.setState({ timelineTool: "select" });
  useTimelineStore.setState({
    playbackLockedReason: null,
    trackHeight: 62,
    trackHeights: {},
  });
  useUIStore.setState({
    selectedItems: [],
    exportState: { ...useUIStore.getState().exportState, isExporting: false },
  });
  keyboardShortcuts.resetAllShortcuts();
});
afterEach(() => {
  cleanup();
  keyboardShortcuts.stopListening();
  keyboardShortcuts.resetAllShortcuts();
});

// Façon Clipchamp (v6, vrai clone) : plus de colonne d'en-têtes de pistes,
// plus de barre « Chronologie » avec 15 boutons — une seule rangée fine
// (ciseaux + transport), le zoom en bas à droite, le temps en minutes:secondes.
describe("Timeline header, true Clipchamp clone", () => {
  it("shows one slim row: split scissors, transport with undo/redo and m:ss time", () => {
    const view = render(<Harness />);
    expect(screen.getByRole("button", { name: "Split (S)" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /Undo/ })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /Redo/ })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Go to start (Home)" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Play" })).toBeInTheDocument();
    expect(view.container.querySelector(".workspace-timeline-time")).toHaveTextContent("0:00 / 1:00");
    expect(view.container.querySelector(".workspace-timeline-title")).toBeNull();
    expect(screen.queryByRole("button", { name: "Search the timeline" })).toBeNull();
    expect(screen.queryByText("Chronology")).toBeNull();
    expect(view.container.querySelector(".workspace-timeline-summary")).toBeNull();
    expect(screen.queryByText(/Render/)).toBeNull();
  });

  it("has no track header column: lanes run full width", async () => {
    const view = render(<Harness />);
    expect(view.container.querySelector("[data-timeline-track-header]")).toBeNull();
    expect(view.container.querySelector("[data-testid='timeline-track-headers-scroll']")).toBeNull();
    // Un nouveau projet démarre avec zéro piste (v3) : on en ajoute une.
    fireEvent.click(screen.getByRole("button", { name: "Add track" }));
    await waitFor(() =>
      expect(view.container.querySelectorAll("[data-track-lane]").length).toBeGreaterThan(0),
    );
  });

  it("shows the ruler in minutes:seconds, not HH:MM:SS:FF", () => {
    const view = render(<Harness />);
    const ruler = view.container.querySelector("[data-timeline-ruler]")!;
    expect(ruler.textContent).toContain("0:00");
    expect(ruler.textContent).not.toMatch(/\d\d:\d\d:\d\d:\d\d/);
  });

  it("puts zoom controls at the bottom right, with fit and fullscreen", () => {
    render(<Harness />);
    expect(screen.getByRole("button", { name: "Zoom out" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Zoom in" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Fit timeline" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /Maximize timeline/ })).toBeInTheDocument();
    expect(screen.queryByRole("slider", { name: "Timeline zoom" })).toBeNull();
  });

  it("keeps a minimal + button to add a track at the bottom", async () => {
    render(<Harness />);
    const before = useProjectStore.getState().project.timeline.tracks.length;
    fireEvent.click(screen.getByRole("button", { name: "Add track" }));
    await waitFor(() =>
      expect(useProjectStore.getState().project.timeline.tracks.length).toBe(before + 1),
    );
  });

  it("keeps snap always on, with no visible toggle", () => {
    render(<Harness />);
    expect(useUIStore.getState().snapSettings.enabled).toBe(true);
    expect(screen.queryByRole("button", { name: /Snap/ })).toBeNull();
  });
});
