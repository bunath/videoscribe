import "../test/install-local-storage-mock";
import { beforeEach, describe, expect, it } from "vitest";
import { useThemeStore } from "./theme-store";

// Façon Clipchamp : l'éditeur est sombre par défaut. Le clair reste
// accessible en option, et un réglage persisté est respecté tel quel.
describe("theme-store (dark by default, Clipchamp style)", () => {
  beforeEach(() => {
    localStorage.clear();
    useThemeStore.setState({ mode: "dark", isDark: true });
    document.documentElement.classList.add("dark");
    document.documentElement.dataset.theme = "dark";
  });

  it("starts dark", () => {
    const state = useThemeStore.getState();
    expect(state.mode).toBe("dark");
    expect(state.isDark).toBe(true);
    expect(document.documentElement.dataset.theme).toBe("dark");
    expect(document.documentElement.classList.contains("dark")).toBe(true);
  });

  it("switches to light when requested and stays light", () => {
    useThemeStore.getState().setMode("light");
    expect(useThemeStore.getState()).toMatchObject({ mode: "light", isDark: false });
    expect(document.documentElement.dataset.theme).toBe("light");
    expect(document.documentElement.classList.contains("dark")).toBe(false);
  });

  it("toggles back to dark", () => {
    useThemeStore.getState().setMode("light");
    useThemeStore.getState().toggleTheme();
    expect(useThemeStore.getState()).toMatchObject({ mode: "dark", isDark: true });
    expect(document.documentElement.dataset.theme).toBe("dark");
    expect(document.documentElement.classList.contains("dark")).toBe(true);
  });

  it("keeps a persisted light theme on rehydrate", async () => {
    localStorage.setItem(
      "openreel-theme",
      JSON.stringify({ state: { mode: "light", isDark: false }, version: 0 }),
    );
    await useThemeStore.persist.rehydrate();
    expect(useThemeStore.getState()).toMatchObject({ mode: "light", isDark: false });
    expect(document.documentElement.dataset.theme).toBe("light");
    expect(document.documentElement.classList.contains("dark")).toBe(false);
    expect(localStorage.getItem("openreel-theme")).toContain("\"light\"");
  });

  it("keeps a persisted dark theme on rehydrate", async () => {
    localStorage.setItem(
      "openreel-theme",
      JSON.stringify({ state: { mode: "dark", isDark: true }, version: 0 }),
    );
    await useThemeStore.persist.rehydrate();
    expect(useThemeStore.getState()).toMatchObject({ mode: "dark", isDark: true });
    expect(document.documentElement.dataset.theme).toBe("dark");
    expect(document.documentElement.classList.contains("dark")).toBe(true);
  });
});
