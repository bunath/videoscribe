import { afterEach, expect, it } from "vitest";
import { cleanup, screen } from "@testing-library/react";
import { GraphicsEngine, TitleEngine } from "@openreel/core";
import { initLanguage, languageStore } from "@openreel/i18n";
import { GraphicsClipContextMenu } from "./GraphicsClipContextMenu";
import { openContextMenu } from "../../../test/open-context-menu";
import { useEngineStore } from "../../../stores/engine-store";
import { useProjectStore } from "../../../stores/project-store";

afterEach(() => {
  localStorage.removeItem("openreel.language");
  cleanup();
  initLanguage({ storage: localStorage, systemLanguages: ["en-US"] });
});

it("translates clip menu actions but not the clip/track name", async () => {
  initLanguage({ storage: localStorage, systemLanguages: ["en-US"] });
  useEngineStore.setState({ titleEngine: new TitleEngine(), graphicsEngine: new GraphicsEngine() });
  languageStore.setPreference("zh-CN");
  useProjectStore.getState().createNewProject("i18n");
  // Façon Clipchamp (v3) : un nouveau projet démarre avec zéro piste.
  await useProjectStore.getState().addTrack("text", undefined, { mode: "standard" });
  const state = useProjectStore.getState();
  const track = state.project.timeline.tracks[0];
  const clip = state.createTextClip(track.id, 0, "Keep", 2)!;

  openContextMenu(<GraphicsClipContextMenu clip={clip} clipType="text" />);

  expect(await screen.findByRole("menuitem", { name: "创建副本" })).toBeInTheDocument();
  expect(await screen.findByRole("menuitem", { name: "删除" })).toBeInTheDocument();
});

