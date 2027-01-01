/**
 * Brand kit: the name, colours, title font and logo overlay of a brand,
 * stored on the project so it travels with the project file. The name,
 * colours and title font are also kept on this device so a new project
 * starts from the same kit; the logo is project-local because it points
 * at a media item of the project.
 */

/** Corners of the frame the logo overlay can sit in. */
export type BrandLogoPosition =
  | "top-left"
  | "top-right"
  | "bottom-left"
  | "bottom-right";

export const BRAND_LOGO_POSITIONS: readonly BrandLogoPosition[] = [
  "top-left",
  "top-right",
  "bottom-left",
  "bottom-right",
];

/** Logo overlay: which project image to show, where, and how large. */
export interface BrandLogo {
  /** Id of the image media item in the project media library. */
  readonly mediaId: string;
  readonly position: BrandLogoPosition;
  /** Logo width as a percentage of the frame width (5 to 40). */
  readonly size: number;
  /** False hides the overlay without forgetting the logo. */
  readonly enabled: boolean;
}

export interface BrandKit {
  readonly name: string;
  /** Up to four hex colours; the first is the primary. */
  readonly colors: readonly string[];
  readonly titleFont: string;
  readonly logo?: BrandLogo;
}

export const MAX_BRAND_COLORS = 4;
export const MIN_BRAND_LOGO_SIZE = 5;
export const MAX_BRAND_LOGO_SIZE = 40;
export const DEFAULT_BRAND_COLORS: readonly string[] = [
  "#34D399",
  "#111318",
  "#FFFFFF",
  "#8A8F98",
];
export const DEFAULT_BRAND_TITLE_FONT = "Inter";
/** Gap between the logo and the frame edge, as a share of the frame width. */
export const BRAND_LOGO_MARGIN = 0.02;

const HEX_COLOR = /^#[0-9a-f]{6}$/i;

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function normalizeColors(value: unknown): readonly string[] | null {
  if (!Array.isArray(value) || value.length === 0) return null;
  if (value.length > MAX_BRAND_COLORS) return null;
  if (!value.every((color) => typeof color === "string" && HEX_COLOR.test(color))) return null;
  return [...value];
}

function normalizeLogo(value: unknown): BrandLogo | undefined {
  if (value === undefined) return undefined;
  if (!isRecord(value)) return undefined;
  const { mediaId, position, size, enabled } = value;
  if (typeof mediaId !== "string" || mediaId.length === 0) return undefined;
  if (
    position !== "top-left" &&
    position !== "top-right" &&
    position !== "bottom-left" &&
    position !== "bottom-right"
  ) return undefined;
  if (
    typeof size !== "number" ||
    !Number.isFinite(size) ||
    size < MIN_BRAND_LOGO_SIZE ||
    size > MAX_BRAND_LOGO_SIZE
  ) return undefined;
  if (typeof enabled !== "boolean") return undefined;
  return { mediaId, position, size, enabled };
}

/**
 * Reads a brand kit from an untrusted value (project file, stored action).
 * Returns undefined when the value is not a usable kit.
 */
export function normalizeBrandKit(value: unknown): BrandKit | undefined {
  if (!isRecord(value)) return undefined;
  const { name, colors, titleFont, logo } = value;
  if (typeof name !== "string") return undefined;
  const validColors = normalizeColors(colors);
  if (!validColors) return undefined;
  if (typeof titleFont !== "string" || titleFont.length === 0) return undefined;
  const validLogo = normalizeLogo(logo);
  if (logo !== undefined && validLogo === undefined) return undefined;
  return {
    name: name.trim().slice(0, 100),
    colors: validColors,
    titleFont,
    ...(validLogo ? { logo: validLogo } : {}),
  };
}

/** First problem with a kit value, or null when it normalizes cleanly. */
export function validateBrandKit(value: unknown): string | null {
  if (!isRecord(value)) return "A brand kit is required";
  if (typeof value.name !== "string") return "Brand name must be a string";
  if (normalizeColors(value.colors) === null) {
    return "Brand colors must be 1 to 4 hex colors";
  }
  if (typeof value.titleFont !== "string" || value.titleFont.length === 0) {
    return "Brand title font must be a non-empty string";
  }
  if (value.logo !== undefined && normalizeLogo(value.logo) === undefined) {
    return "Brand logo must name a media item, a corner, a size from 5 to 40 and an enabled flag";
  }
  return null;
}

export function createBrandKit(partial: Partial<BrandKit> = {}): BrandKit {
  return {
    name: partial.name ?? "",
    colors: partial.colors ?? [...DEFAULT_BRAND_COLORS],
    titleFont: partial.titleFont ?? DEFAULT_BRAND_TITLE_FONT,
    ...(partial.logo ? { logo: partial.logo } : {}),
  };
}

/**
 * Merges a patch into the current kit. An explicit `logo: undefined` drops
 * the logo; every other field is replaced only when the patch names it.
 */
export function mergeBrandKit(
  current: BrandKit | undefined,
  patch: Partial<BrandKit>,
): BrandKit {
  const base = current ?? createBrandKit();
  return {
    name: patch.name ?? base.name,
    colors: patch.colors ?? base.colors,
    titleFont: patch.titleFont ?? base.titleFont,
    ...("logo" in patch
      ? patch.logo
        ? { logo: patch.logo }
        : {}
      : base.logo
        ? { logo: base.logo }
        : {}),
  };
}

export interface BrandLogoRect {
  readonly x: number;
  readonly y: number;
  readonly width: number;
  readonly height: number;
}

/**
 * Frame rectangle of the logo overlay, in frame pixels. The width is the
 * kit size as a share of the frame width; the height keeps the image aspect
 * ratio; the margin keeps the logo off the frame edge.
 */
export function brandLogoRect(
  logo: BrandLogo,
  frameWidth: number,
  frameHeight: number,
  imageWidth: number,
  imageHeight: number,
): BrandLogoRect | null {
  if (frameWidth <= 0 || frameHeight <= 0 || imageWidth <= 0 || imageHeight <= 0) {
    return null;
  }
  const width = (frameWidth * logo.size) / 100;
  const height = (width * imageHeight) / imageWidth;
  const margin = frameWidth * BRAND_LOGO_MARGIN;
  const x = logo.position.endsWith("left") ? margin : frameWidth - margin - width;
  const y = logo.position.startsWith("top") ? margin : frameHeight - margin - height;
  return { x, y, width, height };
}
