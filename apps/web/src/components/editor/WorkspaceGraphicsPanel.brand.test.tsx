import "../../test/install-local-storage-mock";
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { GraphicsEngine, TitleEngine, type TextClip } from "@openreel/core";
import { ensureFontFamily } from "../../services/project-fonts";
import { useEngineStore } from "../../stores/engine-store";
import { useProjectStore } from "../../stores/project-store";
import { WorkspaceGraphicsPanel } from "./WorkspaceGraphicsPanel";

vi.mock("../../services/project-fonts", () => ({ ensureFontFamily: vi.fn().mockResolvedValue(undefined) }));
const state = () => useProjectStore.getState();
let titles: TextClip[];
beforeEach(async () => {
  for (const key of ["openreel-brand-colors", "openreel-brand-font", "openreel-brand-name"]) localStorage.removeItem(key);
  // A saved brand kit: the apply card only exists once there is a kit to apply.
  localStorage.setItem("openreel-brand-name", "Test brand");
  vi.mocked(ensureFontFamily).mockReset().mockResolvedValue(undefined);
  useEngineStore.setState({ titleEngine: new TitleEngine(), graphicsEngine: new GraphicsEngine() });
  state().createNewProject("Brand application ownership");
  // A new project starts with zero tracks: create one text track per title.
  await state().addTrack("text");
  await state().addTrack("text");
  await state().addTrack("text");
  const tracks = state().project.timeline.tracks;
  titles = [
    state().createTextClip(tracks[0].id, 0, "First", 4, { color: "#123456", fontWeight: 800, letterSpacing: 4 })!,
    state().createTextClip(tracks[1].id, 4, "Second", 4, { color: "#abcdef", fontWeight: 400, strokeWidth: 3 })!,
    state().createTextClip(tracks[2].id, 8, "Locked", 4, { color: "#654321" })!,
  ].map(clip => structuredClone(clip));
  await state().lockTrack(tracks[2].id, true);
  state().actionHistory.clear();
});
afterEach(() => { cleanup(); vi.restoreAllMocks(); });

function open() {
  const view = render(<WorkspaceGraphicsPanel backgrounds={[]} onImportBackground={vi.fn()} generatingBackground={null} />);
  fireEvent.mouseDown(screen.getByRole("tab", { name: "Brand" }), { button: 0 });
  fireEvent.click(screen.getByRole("tab", { name: "Brand" }));
  return view;
}
function apply() { fireEvent.click(screen.getByRole("button", { name: "Apply brand to all titles" })); }
function deferred() {
  let resolve!: () => void;
  const promise = new Promise<void>(done => { resolve = done; });
  return { promise, resolve };
}

describe("brand tab without a kit", () => {
  it("offers nothing to apply and shows no stand-in swatches or font line", async () => {
    for (const key of ["openreel-brand-colors", "openreel-brand-font", "openreel-brand-name"]) localStorage.removeItem(key);
    await act(async () => { await state().clearBrandKit(); });
    open();
    expect(screen.getByRole("status").textContent).toContain("No brand kit yet");
    expect(screen.queryByText("Apply your brand")).toBeNull();
    expect(screen.queryByRole("button", { name: "Apply brand to all titles" })).toBeNull();
    expect(screen.queryByRole("button", { name: "Use the kit saved on this device" })).toBeNull();
    expect(screen.queryByText(/Fonts ·/)).toBeNull();
  });

  it("offers the kit saved on this device and adopts it on one click", async () => {
    localStorage.setItem("openreel-brand-name", "Device brand");
    localStorage.setItem("openreel-brand-colors", JSON.stringify(["#AA0000", "#00AA00", "#0000AA", "#FFFFFF"]));
    localStorage.setItem("openreel-brand-font", "Fraunces");
    await act(async () => { await state().clearBrandKit(); });
    open();
    expect(screen.getByRole("status").textContent).toContain("No brand kit yet");
    fireEvent.click(screen.getByRole("button", { name: "Use the kit saved on this device" }));
    await waitFor(() => expect(state().project.brandKit?.name).toBe("Device brand"));
    expect(state().project.brandKit?.colors).toEqual(["#AA0000", "#00AA00", "#0000AA", "#FFFFFF"]);
    expect(state().project.brandKit?.titleFont).toBe("Fraunces");
    expect(screen.queryByRole("button", { name: "Use the kit saved on this device" })).toBeNull();
  });
});

describe("source brand action", () => {
  it("offers the complete font catalog, applies font/color to unlocked titles together, and preserves all other settings with exact Undo/Redo", async () => {
    open();
    const font = screen.getByRole("combobox", { name: "Brand title font" });
    fireEvent.keyDown(font, { key: "ArrowDown" });
    expect(await screen.findAllByRole("option")).toHaveLength(59);
    fireEvent.click(screen.getByRole("option", { name: "Fraunces" }));
    expect(localStorage.getItem("openreel-brand-font")).toBe("Fraunces");
    apply();
    await waitFor(() => expect(state().getTextClip(titles[0].id)?.style.fontFamily).toBe("Fraunces"));
    for (const clip of titles.slice(0, 2)) {
      expect(state().getTextClip(clip.id)).toEqual({ ...clip, style: { ...clip.style, fontFamily: "Fraunces", color: "#34D399" } });
    }
    expect(state().getTextClip(titles[2].id)).toEqual(titles[2]);
    expect(ensureFontFamily).toHaveBeenCalledTimes(2);
    const applied = structuredClone(state().project.textClips);
    const appliedKit = structuredClone(state().project.brandKit);
    await act(async () => { expect((await state().undo()).success).toBe(true); });
    expect(state().project.textClips).toEqual(titles);
    // The font pick itself is a project edit with its own undo step.
    await act(async () => { expect((await state().undo()).success).toBe(true); });
    expect(state().project.brandKit?.titleFont).toBe("Inter");
    expect(state().canUndo()).toBe(false);
    await act(async () => { expect((await state().redo()).success).toBe(true); });
    await act(async () => { expect((await state().redo()).success).toBe(true); });
    expect(state().project.textClips).toEqual(applied);
    expect(state().project.brandKit).toEqual(appliedKit);
  });

  it("discards an in-flight brand application after a same-project reload", async () => {
    const pending = deferred();
    vi.mocked(ensureFontFamily).mockReturnValue(pending.promise);
    open(); apply();
    act(() => state().loadProject(structuredClone(state().project)));
    const loaded = state().project;
    await act(async () => { pending.resolve(); });
    expect(state().project).toBe(loaded);
    expect(state().canUndo()).toBe(false);
  });

  it("keeps a newly locked title unchanged when loading finishes", async () => {
    const pending = deferred();
    vi.mocked(ensureFontFamily).mockReturnValue(pending.promise);
    open(); apply();
    await act(async () => { await state().lockTrack(titles[0].trackId, true); });
    await act(async () => { pending.resolve(); });
    expect(state().project.textClips).toEqual(titles);
    await act(async () => { await state().undo(); });
    expect(state().canUndo()).toBe(false);
  });

});

describe("brand logo overlay", () => {
  function loadProjectWithLogo() {
    const next = structuredClone(state().project);
    (next as unknown as { mediaLibrary: { items: unknown[] } }).mediaLibrary.items = [
      {
        id: "logo",
        name: "logo.png",
        type: "image",
        blob: new Blob(["logo"]),
        fileHandle: null,
        thumbnailUrl: null,
        waveformData: null,
        metadata: { duration: 0, width: 400, height: 200, frameRate: 0, codec: "png", sampleRate: 0, channels: 0, fileSize: 4 },
      },
    ];
    (next as unknown as { brandKit: unknown }).brandKit = {
      name: "Test brand",
      colors: ["#34D399", "#111318", "#FFFFFF", "#8A8F98"],
      titleFont: "Inter",
      logo: { mediaId: "logo", position: "bottom-right", size: 12, enabled: true },
    };
    act(() => state().loadProject(next));
  }

  it("shows the logo controls and stores position, size and visibility on the project", async () => {
    loadProjectWithLogo();
    open();
    expect(screen.getByText("logo.png")).toBeTruthy();
    expect(screen.getByRole("combobox", { name: "Logo position" }).textContent).toContain("Bottom right");
    const size = screen.getByRole("slider", { name: "Logo size" }) as HTMLInputElement;
    expect(size.value).toBe("12");
    const toggle = screen.getByRole("checkbox", { name: "Show logo over the video" }) as HTMLInputElement;
    expect(toggle.checked).toBe(true);

    fireEvent.change(size, { target: { value: "20" } });
    await waitFor(() => expect(state().project.brandKit?.logo?.size).toBe(20));
    fireEvent.click(toggle);
    await waitFor(() => expect(state().project.brandKit?.logo?.enabled).toBe(false));
    expect(state().project.brandKit?.logo?.position).toBe("bottom-right");
  });

  it("removes the logo but keeps the rest of the kit", async () => {
    loadProjectWithLogo();
    open();
    fireEvent.click(screen.getByRole("button", { name: "Remove logo" }));
    await waitFor(() => expect(state().project.brandKit?.logo).toBeUndefined());
    expect(state().project.brandKit?.name).toBe("Test brand");
    expect(screen.getByRole("button", { name: "Import logo" })).toBeTruthy();
  });
});
