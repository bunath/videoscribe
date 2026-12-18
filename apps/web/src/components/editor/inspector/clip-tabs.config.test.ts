import { describe, it, expect } from "vitest";
import { getInspectorTabForSection, getInspectorTabOptions } from "./clip-tabs.config";

describe("clip-tabs.config", () => {

  it("routes the same retained feature to its actual presentation panel", () => {
    expect(getInspectorTabForSection("video", "keyframes")).toBe("transform");
    expect(getInspectorTabForSection("text", "keyframes")).toBe("animate");
    expect(getInspectorTabForSection("svg", "video-effects")).toBe("effects");
    expect(getInspectorTabForSection("text", "video-effects")).toBe("transform");
    expect(getInspectorTabForSection("svg", "svg-properties")).toBe("style");
    expect(getInspectorTabForSection("svg", "shape-properties")).toBeNull();
    expect(getInspectorTabForSection("sticker", "speed")).toBeNull();
    expect(getInspectorTabForSection(null, "transform")).toBeNull();
  });

  it("no longer presents an AI tab for any clip type", () => {
    for (const type of ["video", "image", "audio"] as const) {
      expect(getInspectorTabOptions(type).some((tab) => tab.value === "ai")).toBe(false);
    }
    // Former AI sections have no tab to route to.
    expect(getInspectorTabForSection("video", "ai-enhancement")).toBeNull();
    expect(getInspectorTabForSection("video", "auto-reframe")).toBeNull();
    expect(getInspectorTabForSection("audio", "auto-captions")).toBeNull();
  });

});
