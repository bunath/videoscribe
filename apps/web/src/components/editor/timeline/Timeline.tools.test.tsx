import { cleanup, fireEvent, render } from "@testing-library/react";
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
  return (
    <>
      <input aria-label="Project notes" />
      <Timeline />
    </>
  );
}
beforeEach(() => {
  useProjectStore.setState({
    project: createEmptyProject("Toolbar tools"),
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
describe("trim tool shortcuts and toolbar", () => {
  it("selects roll, slide and rate stretch by keyboard, snap stays on (no N toggle)", () => {
    const view = render(<Harness />);
    fireEvent.keyDown(window, { key: "N", shiftKey: true });
    expect(useEditorWorkspaceStore.getState().timelineTool).toBe("roll");
    fireEvent.keyDown(window, { key: "u" });
    expect(useEditorWorkspaceStore.getState().timelineTool).toBe("slide");
    fireEvent.keyDown(window, { key: "R", shiftKey: true });
    expect(useEditorWorkspaceStore.getState().timelineTool).toBe("stretch");
    fireEvent.keyDown(window, { key: "r" });
    expect(useEditorWorkspaceStore.getState().timelineTool).toBe("ripple");
    // Façon Clipchamp : l'aimant est toujours activé, N ne le coupe plus.
    expect(useUIStore.getState().snapSettings.enabled).toBe(true);
    fireEvent.keyDown(window, { key: "n" });
    expect(useUIStore.getState().snapSettings.enabled).toBe(true);
    expect(useEditorWorkspaceStore.getState().timelineTool).toBe("ripple");
    // Les outils avancés n'ont plus de boutons visibles : le clavier reste
    // le seul moyen de les choisir.
    expect(view.queryByRole("button", { name: "Rolling edit (Shift+N)" })).toBeNull();
    expect(view.queryByRole("button", { name: "Slide (U)" })).toBeNull();
    expect(view.queryByRole("button", { name: "Rate stretch (Shift+R)" })).toBeNull();
  });
});
describe("authored timeline toolbar tools", () => {
  it("switches modes with R/Y while preserving text input and remapped shortcuts", () => {
    const view = render(<Harness />);
    fireEvent.keyDown(window, { key: "r" });
    expect(useEditorWorkspaceStore.getState().timelineTool).toBe("ripple");
    fireEvent.keyDown(window, { key: "y" });
    expect(useEditorWorkspaceStore.getState().timelineTool).toBe("slip");
    fireEvent.keyDown(view.getByRole("textbox", { name: "Project notes" }), {
      key: "r",
    });
    expect(useEditorWorkspaceStore.getState().timelineTool).toBe("slip");
    keyboardShortcuts.setShortcut("timeline.rippleTool", "alt+r");
    fireEvent.keyDown(window, { key: "r" });
    expect(useEditorWorkspaceStore.getState().timelineTool).toBe("slip");
    fireEvent.keyDown(window, { key: "r", altKey: true });
    expect(useEditorWorkspaceStore.getState().timelineTool).toBe("ripple");
  });
});
