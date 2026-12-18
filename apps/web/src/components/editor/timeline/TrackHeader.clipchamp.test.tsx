import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import type { Track } from "@openreel/core";
import { TrackHeader } from "./TrackHeader";
import { useEditorWorkspaceStore } from "../../../stores/editor-workspace-store";

const track = (id: string, type: Track["type"], name: string): Track => ({
  id, type, name, clips: [], transitions: [], locked: false, hidden: false, muted: false, solo: false,
});
const noop = () => undefined;
const header = (t: Track) => (
  <TrackHeader track={t} index={0} onDragStart={noop} onDragOver={noop} onDrop={noop} onDragEnd={noop} />
);

beforeEach(() => useEditorWorkspaceStore.setState({ targetTracks: {} }));
afterEach(cleanup);

// Façon Clipchamp : plus de badges « V1 / V2 / V3 / A1 / A2 » sur les
// en-têtes de pistes — une icône de type de piste à la place. Le nom de la
// piste et le bouton de ciblage (aria-label) restent. Les noms par défaut
// anglais (« Main », « Dialogue », « Titles ») s'affichent en français
// (« Vidéo », « Audio », « Texte »).
describe("TrackHeader Clipchamp style (no V/A badges)", () => {
  it("shows a type icon instead of V1 on a video track", () => {
    render(header(track("main", "video", "Main")));
    expect(screen.queryByText("V1")).toBeNull();
    expect(screen.getByText("Vidéo")).toBeInTheDocument();
    const toggle = screen.getByRole("button", { name: "Track target Vidéo" });
    expect(toggle.querySelector("svg")).not.toBeNull();
    fireEvent.click(toggle);
    expect(useEditorWorkspaceStore.getState().targetedTrackIds).toContain("main");
  });

  it("shows a type icon instead of A1 on an audio track", () => {
    render(header(track("dlg", "audio", "Dialogue")));
    expect(screen.queryByText("A1")).toBeNull();
    expect(screen.getByText("Audio")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Track target Audio" }).querySelector("svg")).not.toBeNull();
  });

  it("shows a type icon instead of T1 on a text track", () => {
    render(header(track("titles", "text", "Titles")));
    expect(screen.queryByText("T1")).toBeNull();
    expect(screen.getByText("Texte")).toBeInTheDocument();
    expect(document.querySelector(".workspace-track-badge svg")).not.toBeNull();
  });
});
