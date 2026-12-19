import { create } from "zustand";
import { persist } from "zustand/middleware";

// Façon Clipchamp : l'éditeur est sombre par défaut. Le thème clair reste
// accessible en option via setMode("light") / toggleTheme, et un réglage
// persisté (clair explicite, sombre ou auto) est respecté tel quel.
type ThemeMode = "light" | "dark" | "auto";

interface ThemeState {
  mode: ThemeMode;
  isDark: boolean;
  setMode: (mode: ThemeMode) => void;
  toggleTheme: () => void;
}

const resolveIsDark = (mode: ThemeMode): boolean => {
  if (mode === "dark") return true;
  if (mode === "light") return false;
  return (
    typeof window !== "undefined" &&
    typeof window.matchMedia === "function" &&
    window.matchMedia("(prefers-color-scheme: dark)").matches
  );
};

const applyTheme = (isDark: boolean): void => {
  if (typeof window === "undefined") return;
  document.documentElement.classList.toggle("dark", isDark);
  document.documentElement.dataset.theme = isDark ? "dark" : "light";
};

export const useThemeStore = create<ThemeState>()(
  persist(
    (set) => ({
      mode: "dark",
      isDark: true,

      setMode: (mode) => {
        const isDark = resolveIsDark(mode);
        set({ mode, isDark });
        applyTheme(isDark);
      },

      toggleTheme: () => {
        const isDark = !useThemeStore.getState().isDark;
        set({ mode: isDark ? "dark" : "light", isDark });
        applyTheme(isDark);
      },
    }),
    {
      name: "openreel-theme",
      onRehydrateStorage: () => (state) => {
        if (state) {
          // Respecte le réglage persisté ; seul le défaut a changé (sombre).
          const isDark = resolveIsDark(state.mode);
          applyTheme(isDark);
          useThemeStore.setState({ mode: state.mode, isDark });
        }
      },
    },
  ),
);

if (typeof window !== "undefined") {
  applyTheme(useThemeStore.getState().isDark);
}
