import "../test/install-local-storage-mock";
import { beforeEach, describe, expect, it } from "vitest";
import { useProjectStore } from "./project-store";

const state = () => useProjectStore.getState();

beforeEach(() => {
  for (const key of ["openreel-brand-colors", "openreel-brand-font", "openreel-brand-name"]) localStorage.removeItem(key);
  state().createNewProject("Brand kit store");
});

describe("project brand kit store", () => {
  it("starts without a kit, merges patches, clears, and restores through Undo", async () => {
    expect(state().project.brandKit).toBeUndefined();
    expect((await state().updateBrandKit({ name: "Acme", titleFont: "Fraunces" })).success).toBe(true);
    expect(state().project.brandKit).toEqual({
      name: "Acme",
      colors: ["#34D399", "#111318", "#FFFFFF", "#8A8F98"],
      titleFont: "Fraunces",
    });
    expect(localStorage.getItem("openreel-brand-name")).toBe("Acme");
    expect(localStorage.getItem("openreel-brand-font")).toBe("Fraunces");

    expect((await state().updateBrandKit({ colors: ["#112233"] })).success).toBe(true);
    expect(state().project.brandKit?.colors).toEqual(["#112233"]);
    expect(state().project.brandKit?.name).toBe("Acme");

    expect((await state().clearBrandKit()).success).toBe(true);
    expect(state().project.brandKit).toBeUndefined();
    await state().undo();
    expect(state().project.brandKit?.colors).toEqual(["#112233"]);
    await state().undo();
    expect(state().project.brandKit?.titleFont).toBe("Fraunces");
  });

  it("seeds a new project from the kit saved on this device", () => {
    localStorage.setItem("openreel-brand-name", "Device brand");
    localStorage.setItem("openreel-brand-colors", JSON.stringify(["#AA0000", "#FFFFFF"]));
    localStorage.setItem("openreel-brand-font", "Fraunces");
    state().createNewProject("Seeded");
    expect(state().project.brandKit).toEqual({
      name: "Device brand",
      colors: ["#AA0000", "#FFFFFF"],
      titleFont: "Fraunces",
    });
  });

  it("drops a logo patch that names no media and keeps the rest of the kit", async () => {
    await state().updateBrandKit({ name: "Acme" });
    const result = await state().updateBrandKit({
      logo: { mediaId: "logo", position: "top-left", size: 12, enabled: true },
    });
    expect(result.success).toBe(true);
    expect(state().project.brandKit?.logo?.mediaId).toBe("logo");
    await state().updateBrandKit({ logo: undefined });
    expect(state().project.brandKit?.logo).toBeUndefined();
    expect(state().project.brandKit?.name).toBe("Acme");
  });
});
