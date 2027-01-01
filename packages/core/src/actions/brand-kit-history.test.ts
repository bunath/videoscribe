import { describe, expect, it } from "vitest";
import { ActionExecutor } from "./action-executor";
import { ActionHistory } from "./action-history";
import type { BrandKit } from "../brand-kit";
import type { Project } from "../types/project";

function emptyProject(): Project {
  return {
    id: "brand-project",
    name: "Brand history",
    createdAt: 1,
    modifiedAt: 1,
    settings: { width: 1920, height: 1080, frameRate: 30, sampleRate: 48000, channels: 2 },
    mediaLibrary: { items: [] },
    timeline: { tracks: [], subtitles: [], markers: [], duration: 0 },
  };
}

const kit: BrandKit = {
  name: "Acme",
  colors: ["#112233", "#FFFFFF"],
  titleFont: "Fraunces",
  logo: { mediaId: "logo", position: "bottom-left", size: 12, enabled: true },
};

describe("project brand kit history", () => {
  it("sets, clears and restores the kit through Undo and Redo", async () => {
    const project = emptyProject();
    const history = new ActionHistory();
    const executor = new ActionExecutor(history);

    expect((await executor.execute({ type: "project/updateBrandKit", id: "b1", timestamp: 2, params: { brandKit: kit } }, project)).success).toBe(true);
    expect(project.brandKit).toEqual(kit);
    expect(history.getUndoStackSize()).toBe(1);

    expect((await executor.execute({ type: "project/updateBrandKit", id: "b2", timestamp: 3, params: { brandKit: { ...kit, name: "Renamed" } } }, project)).success).toBe(true);
    expect(project.brandKit?.name).toBe("Renamed");

    expect((await executor.undo(project)).success).toBe(true);
    expect(project.brandKit).toEqual(kit);
    expect((await executor.undo(project)).success).toBe(true);
    expect(project.brandKit).toBeUndefined();
    expect((await executor.redo(project)).success).toBe(true);
    expect(project.brandKit).toEqual(kit);
    expect((await executor.redo(project)).success).toBe(true);
    expect(project.brandKit?.name).toBe("Renamed");
  });

  it("rejects an invalid kit without touching the project", async () => {
    const project = emptyProject();
    const history = new ActionHistory();
    const executor = new ActionExecutor(history);
    const result = await executor.execute(
      { type: "project/updateBrandKit", id: "bad", timestamp: 2, params: { brandKit: { ...kit, colors: ["red"] } } },
      project,
    );
    expect(result.success).toBe(false);
    expect(project.brandKit).toBeUndefined();
    expect(history.getUndoStackSize()).toBe(0);
  });
});
