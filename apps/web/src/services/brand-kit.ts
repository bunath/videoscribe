import {
  createBrandKit,
  normalizeBrandKit,
  type BrandKit,
} from "@openreel/core";

/**
 * Device brand kit: the name, colours and title font kept in localStorage so
 * a new project starts from the same kit. The logo is not kept here: it
 * points at a media item that only exists in its own project.
 */
const NAME_KEY = "openreel-brand-name";
const COLORS_KEY = "openreel-brand-colors";
const FONT_KEY = "openreel-brand-font";

export function readDeviceBrandKit(): BrandKit | undefined {
  try {
    const name = localStorage.getItem(NAME_KEY);
    const colors: unknown = JSON.parse(localStorage.getItem(COLORS_KEY) ?? "null");
    const titleFont = localStorage.getItem(FONT_KEY);
    if (name === null && colors === null && titleFont === null) return undefined;
    return normalizeBrandKit(
      createBrandKit({
        name: name ?? "",
        ...(Array.isArray(colors) ? { colors } : {}),
        ...(titleFont ? { titleFont } : {}),
      }),
    );
  } catch {
    return undefined;
  }
}

export function saveDeviceBrandKit(kit: BrandKit | undefined): void {
  try {
    if (!kit) {
      localStorage.removeItem(NAME_KEY);
      localStorage.removeItem(COLORS_KEY);
      localStorage.removeItem(FONT_KEY);
      return;
    }
    localStorage.setItem(NAME_KEY, kit.name);
    localStorage.setItem(COLORS_KEY, JSON.stringify(kit.colors));
    localStorage.setItem(FONT_KEY, kit.titleFont);
  } catch {
    // The project kit stays usable when device storage is unavailable.
  }
}
