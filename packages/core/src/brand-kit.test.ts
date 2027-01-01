import { describe, expect, it } from "vitest";
import {
  brandLogoRect,
  createBrandKit,
  mergeBrandKit,
  normalizeBrandKit,
  validateBrandKit,
  type BrandKit,
  type BrandLogo,
} from "./brand-kit";

const logo: BrandLogo = { mediaId: "logo", position: "bottom-right", size: 10, enabled: true };
const kit: BrandKit = {
  name: "Acme",
  colors: ["#112233", "#FFFFFF"],
  titleFont: "Inter",
  logo,
};

describe("normalizeBrandKit", () => {
  it("accepts a complete kit and trims a long name", () => {
    expect(normalizeBrandKit(kit)).toEqual(kit);
    expect(normalizeBrandKit({ ...kit, name: `  ${"x".repeat(120)}  ` })?.name).toHaveLength(100);
  });

  it("drops the logo key when there is no logo", () => {
    const { logo: _logo, ...withoutLogo } = kit;
    expect(normalizeBrandKit(withoutLogo)).toEqual(withoutLogo);
  });

  it("rejects bad colors, fonts and logos", () => {
    expect(normalizeBrandKit(null)).toBeUndefined();
    expect(normalizeBrandKit({ ...kit, colors: [] })).toBeUndefined();
    expect(normalizeBrandKit({ ...kit, colors: ["red", "#FFFFFF"] })).toBeUndefined();
    expect(normalizeBrandKit({ ...kit, colors: ["#111111", "#222222", "#333333", "#444444", "#555555"] })).toBeUndefined();
    expect(normalizeBrandKit({ ...kit, titleFont: "" })).toBeUndefined();
    expect(normalizeBrandKit({ ...kit, logo: { ...logo, position: "center" } })).toBeUndefined();
    expect(normalizeBrandKit({ ...kit, logo: { ...logo, size: 50 } })).toBeUndefined();
    expect(normalizeBrandKit({ ...kit, logo: { ...logo, mediaId: "" } })).toBeUndefined();
  });

  it("explains the first problem", () => {
    expect(validateBrandKit(null)).toBe("A brand kit is required");
    expect(validateBrandKit({ ...kit, colors: ["red"] })).toBe("Brand colors must be 1 to 4 hex colors");
    expect(validateBrandKit({ ...kit, logo: { ...logo, size: 2 } })).toContain("Brand logo");
    expect(validateBrandKit(kit)).toBeNull();
  });
});

describe("mergeBrandKit", () => {
  it("starts from defaults without a current kit", () => {
    expect(mergeBrandKit(undefined, { name: "Acme" })).toEqual({
      name: "Acme",
      colors: ["#34D399", "#111318", "#FFFFFF", "#8A8F98"],
      titleFont: "Inter",
    });
  });

  it("replaces only the named fields and drops the logo on an explicit undefined", () => {
    expect(mergeBrandKit(kit, { titleFont: "Fraunces" })).toEqual({ ...kit, titleFont: "Fraunces" });
    expect(mergeBrandKit(kit, { logo: undefined })).toEqual({
      name: "Acme",
      colors: ["#112233", "#FFFFFF"],
      titleFont: "Inter",
    });
    expect(createBrandKit({ name: "Acme" }).colors).toEqual(["#34D399", "#111318", "#FFFFFF", "#8A8F98"]);
  });
});

describe("brandLogoRect", () => {
  it("places the logo in each corner with the frame margin", () => {
    const frame = { width: 1920, height: 1080 };
    const image = { width: 400, height: 200 };
    const width = 192;
    const height = 96;
    const margin = 38.4;
    expect(brandLogoRect({ ...logo, position: "bottom-right" }, frame.width, frame.height, image.width, image.height)).toEqual({
      x: 1920 - margin - width,
      y: 1080 - margin - height,
      width,
      height,
    });
    expect(brandLogoRect({ ...logo, position: "top-left" }, frame.width, frame.height, image.width, image.height)).toEqual({
      x: margin,
      y: margin,
      width,
      height,
    });
    expect(brandLogoRect({ ...logo, position: "top-right" }, frame.width, frame.height, image.width, image.height)).toEqual({
      x: 1920 - margin - width,
      y: margin,
      width,
      height,
    });
    expect(brandLogoRect({ ...logo, position: "bottom-left" }, frame.width, frame.height, image.width, image.height)).toEqual({
      x: margin,
      y: 1080 - margin - height,
      width,
      height,
    });
  });

  it("keeps the image aspect ratio and rejects empty sizes", () => {
    const rect = brandLogoRect({ ...logo, size: 20 }, 1920, 1080, 100, 100);
    expect(rect?.width).toBe(384);
    expect(rect?.height).toBe(384);
    expect(brandLogoRect(logo, 1920, 1080, 0, 100)).toBeNull();
    expect(brandLogoRect(logo, 0, 1080, 100, 100)).toBeNull();
  });
});
