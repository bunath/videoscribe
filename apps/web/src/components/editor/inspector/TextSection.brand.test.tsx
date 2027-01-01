import "../../../test/install-local-storage-mock";
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { TitleEngine, type TextClip } from "@openreel/core";
import { useEngineStore } from "../../../stores/engine-store";
import { useProjectStore } from "../../../stores/project-store";
import { TextSection } from "./TextSection";

let original: TextClip;
function load(clips: TextClip[]) {
  const project = useProjectStore.getState().project;
  useProjectStore.getState().loadProject({
    ...project,
    textClips: clips,
    timeline: {
      ...project.timeline, duration: 5,
      tracks: [{
        id: "titles", name: "Titles", type: "text", clips: [], transitions: [],
        hidden: false, locked: false, muted: false, solo: false,
      }],
    },
  });
}

beforeEach(() => {
  for (const key of ["openreel-brand-colors", "openreel-brand-font", "openreel-brand-name"]) localStorage.removeItem(key);
  useProjectStore.getState().createNewProject("Brand text colors");
  original = new TitleEngine().createTextClip({ trackId: "titles", text: "Title", startTime: 0, duration: 5 });
  load([original]);
});
afterEach(() => {
  cleanup();
  useEngineStore.getState().getTitleEngine()?.clear();
});

describe("brand colors in the text inspector", () => {
  it("offers the brand colors next to the text color and applies one on click", async () => {
    await act(async () => { await useProjectStore.getState().updateBrandKit({ name: "Acme", colors: ["#112233", "#445566"] }); });
    await act(async () => { render(<TextSection clipId={original.id} />); });
    const swatch = screen.getByRole("button", { name: "Use brand color #112233" });
    fireEvent.click(swatch);
    await waitFor(() => expect(useProjectStore.getState().project.textClips?.[0].style.color).toBe("#112233"));
    expect(screen.getByRole("button", { name: "Use brand color #445566" })).toBeTruthy();
  });

  it("shows no brand swatches without a kit", async () => {
    await act(async () => { render(<TextSection clipId={original.id} />); });
    expect(screen.queryByRole("group", { name: "Brand colors" })).toBeNull();
  });
});
