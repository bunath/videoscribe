import { describe, expect, it } from "vitest";
import { frenchDefaultTrackName } from "./utils";

/**
 * Façon Clipchamp : les pistes s'appellent Texte / Vidéo / Audio.
 * Les anciens projets gardent leurs noms anglais par défaut (Titles,
 * B-roll, Main, Dialogue, Music, Captions, Track N) : l'affichage les
 * traduit, sans toucher aux données du projet.
 */
describe("frenchDefaultTrackName", () => {
  it("translates the legacy English default track names", () => {
    expect(frenchDefaultTrackName({ name: "Titles", type: "text" })).toBe("Texte");
    expect(frenchDefaultTrackName({ name: "Captions", type: "text" })).toBe("Texte");
    expect(frenchDefaultTrackName({ name: "B-roll", type: "video" })).toBe("Vidéo");
    expect(frenchDefaultTrackName({ name: "Main", type: "video" })).toBe("Vidéo");
    expect(frenchDefaultTrackName({ name: "Dialogue", type: "audio" })).toBe("Audio");
    expect(frenchDefaultTrackName({ name: "Music", type: "audio" })).toBe("Audio");
  });

  it("translates generic Track N names using the track type", () => {
    expect(frenchDefaultTrackName({ name: "Track 1", type: "video" })).toBe("Vidéo 1");
    expect(frenchDefaultTrackName({ name: "Track 2", type: "audio" })).toBe("Audio 2");
    expect(frenchDefaultTrackName({ name: "Track 1", type: "text" })).toBe("Texte 1");
  });

  it("keeps custom user names untouched", () => {
    expect(frenchDefaultTrackName({ name: "Intro drone", type: "video" })).toBe("Intro drone");
    expect(frenchDefaultTrackName({ name: "Voix off", type: "audio" })).toBe("Voix off");
    expect(frenchDefaultTrackName({ name: "Vidéo", type: "video" })).toBe("Vidéo");
  });

  it("falls back to the type label when the name is empty", () => {
    expect(frenchDefaultTrackName({ name: "", type: "audio" })).toBe("Audio");
    expect(frenchDefaultTrackName({ name: "", type: "video" })).toBe("Vidéo");
  });
});
