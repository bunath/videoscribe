import "../test/install-local-storage-mock";
import { beforeEach, describe, expect, it } from "vitest";
import { useThemeStore } from "./theme-store";

// Façon Clipchamp : thème clair uniquement. Même si un ancien réglage sombre
// est persisté, l'éditeur doit revenir au clair et y rester.
describe("theme-store (light only, Clipchamp style)", () => {
  beforeEach(() => {
    localStorage.clear();
    useThemeStore.setState({ mode: "light", isDark: false });
    document.documentElement.classList.remove("dark");
    document.documentElement.dataset.theme = "light";
  });

  it("starts light", () => {
    const state = useThemeStore.getState();
    expect(state.mode).toBe("light");
    expect(state.isDark).toBe(false);
    expect(document.documentElement.dataset.theme).toBe("light");
    expect(document.documentElement.classList.contains("dark")).toBe(false);
  });

  it("keeps light when dark is requested", () => {
    useThemeStore.getState().setMode("dark");
    expect(useThemeStore.getState()).toMatchObject({ mode: "light", isDark: false });
    expect(document.documentElement.dataset.theme).toBe("light");
    expect(document.documentElement.classList.contains("dark")).toBe(false);
  });

  it("keeps light when auto (system) is requested", () => {
    useThemeStore.getState().setMode("auto");
    expect(useThemeStore.getState()).toMatchObject({ mode: "light", isDark: false });
    expect(document.documentElement.dataset.theme).toBe("light");
  });

  it("keeps light on toggle", () => {
    useThemeStore.getState().toggleTheme();
    expect(useThemeStore.getState()).toMatchObject({ mode: "light", isDark: false });
    expect(document.documentElement.dataset.theme).toBe("light");
  });

  it("migrates a persisted dark theme back to light on rehydrate", async () => {
    localStorage.setItem(
      "openreel-theme",
      JSON.stringify({ state: { mode: "dark", isDark: true }, version: 0 }),
    );
    await useThemeStore.persist.rehydrate();
    expect(useThemeStore.getState()).toMatchObject({ mode: "light", isDark: false });
    expect(document.documentElement.dataset.theme).toBe("light");
    expect(document.documentElement.classList.contains("dark")).toBe(false);
    expect(localStorage.getItem("openreel-theme")).toContain("\"light\"");
  });
});
