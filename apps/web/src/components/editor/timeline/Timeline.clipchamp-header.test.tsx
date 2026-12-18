import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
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
    project: createEmptyProject("Chronology header"),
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

// En-tête de la timeline façon mockup Clipchamp : « Chronologie » avec
// ciseaux, recherche, curseur de zoom, annuler/rétablir, aimant, ciseaux.
// Plus de « Séquence 1 », plus de « Calculer le rendu », plus de résumé
// « N pistes · vide ».
describe("Timeline header, Clipchamp mockup", () => {
  it("shows the Chronology title, search and undo/redo, without sequence tabs or render controls", () => {
    const view = render(<Harness />);
    expect(view.container.querySelector(".workspace-timeline-title")).toHaveTextContent("Chronology");
    expect(screen.getByRole("button", { name: "Search the timeline" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /Undo/ })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /Redo/ })).toBeInTheDocument();
    expect(view.container.querySelector(".workspace-timeline-summary")).toBeNull();
    expect(screen.queryByText(/Render/)).toBeNull();
    expect(screen.queryByText("Sequence 1")).toBeNull();
  });

  it("opens the global search from the timeline search button", () => {
    render(<Harness />);
    const openModal = vi.spyOn(useUIStore.getState(), "openModal");
    fireEvent.click(screen.getByRole("button", { name: "Search the timeline" }));
    expect(openModal).toHaveBeenCalledWith("search");
    openModal.mockRestore();
  });

  it("offers French track names in the Add track menu", async () => {
    const view = render(<Harness />);
    // Le menu Radix s'ouvre au clavier (ArrowDown) ; pointerdown ne
    // l'ouvre pas dans jsdom (PointerEvent incomplet).
    fireEvent.keyDown(screen.getByRole("button", { name: "Track" }), { key: "ArrowDown" });
    for (const label of ["Video", "Voice", "Music", "Text"]) {
      expect(await screen.findByRole("menuitem", { name: label })).toBeInTheDocument();
    }
    expect(view.container.textContent).not.toContain("Dialogue");
    expect(view.container.textContent).not.toContain("Captions");
  });
});
