import "../../test/install-local-storage-mock";
import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { createEmptyProject } from "../../stores/project/project-helpers";
import { useProjectStore } from "../../stores/project-store";
import { useUIStore } from "../../stores/ui-store";
import { InspectorPanel } from "./InspectorPanel";

describe("InspectorPanel empty state, Clipchamp mockup", () => {
  afterEach(() => {
    cleanup();
    useUIStore.getState().clearSelection();
    useProjectStore.setState({ project: createEmptyProject("Reset") });
    vi.restoreAllMocks();
  });

  it("shows the tip box instead of the keyboard shortcuts list", () => {
    useProjectStore.setState({ project: createEmptyProject("Tip QA") });
    useUIStore.getState().clearSelection();
    render(<InspectorPanel />);
    expect(screen.getByRole("heading", { name: "Nothing selected" })).toBeInTheDocument();
    expect(screen.getByText("Select a clip, title or transition to edit it here.")).toBeInTheDocument();
    expect(screen.getByText("Tip: add text, transitions or music from the left panel to customize your video.")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /Learn more/ })).toBeInTheDocument();
    expect(screen.queryByText("KEYBOARD SHORTCUTS")).toBeNull();
    expect(screen.queryByText("Play / pause")).toBeNull();
  });

  it("opens the keyboard shortcuts overlay from Learn more", async () => {
    useProjectStore.setState({ project: createEmptyProject("Tip QA") });
    useUIStore.getState().clearSelection();
    const seen: Event[] = [];
    const listener = (event: Event) => { seen.push(event); };
    window.addEventListener("openreel:show-shortcuts", listener);
    try {
      render(<InspectorPanel />);
      fireEvent.click(screen.getByRole("button", { name: /Learn more/ }));
      expect(seen).toHaveLength(1);
    } finally {
      window.removeEventListener("openreel:show-shortcuts", listener);
    }
  });
});
