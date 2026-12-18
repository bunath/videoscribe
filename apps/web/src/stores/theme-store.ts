import { create } from "zustand";
import { persist } from "zustand/middleware";

// Façon Clipchamp : thème clair uniquement. Le thème sombre OpenReel a été
// retiré : un ancien réglage "dark" ou "auto" persisté en localStorage ne
// doit plus jamais remettre l'éditeur en sombre. L'interface garde la même
// forme (mode / setMode / toggleTheme) pour ne rien casser côté réglages,
// mais tout choix est ramené au clair.
type ThemeMode = "light" | "dark" | "auto";

interface ThemeState {
  mode: ThemeMode;
  isDark: boolean;
  setMode: (mode: ThemeMode) => void;
  toggleTheme: () => void;
}

const applyLightTheme = (): void => {
  if (typeof window === "undefined") return;
  document.documentElement.classList.remove("dark");
  document.documentElement.dataset.theme = "light";
};

export const useThemeStore = create<ThemeState>()(
  persist(
    (set) => ({
      mode: "light",
      isDark: false,

      setMode: () => {
        set({ mode: "light", isDark: false });
        applyLightTheme();
      },

      toggleTheme: () => {
        set({ mode: "light", isDark: false });
        applyLightTheme();
      },
    }),
    {
      name: "openreel-theme",
      onRehydrateStorage: () => (state) => {
        if (state) {
          // Écrase l'ancienne valeur persistée ("dark" / "auto") : l'état en
          // mémoire est forcé au clair, puis ré-écrit tel quel en storage.
          state.mode = "light";
          state.isDark = false;
          applyLightTheme();
          useThemeStore.setState({ mode: "light", isDark: false });
        }
      },
    },
  ),
);

if (typeof window !== "undefined") {
  applyLightTheme();
}
