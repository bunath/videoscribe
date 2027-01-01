import "../../../test/install-local-storage-mock";
import { act, cleanup, render } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { Clip, MediaItem, Track } from "@openreel/core";
import { ClipComponent } from "./ClipComponent";
import { useProjectStore } from "../../../stores/project-store";
import { useUIStore } from "../../../stores/ui-store";
import {
  POINTER_DROP_EVENT,
  type PointerDropDetail,
  type PointerDropPayload,
} from "../pointer-drop";

vi.mock("../../../services/editor-effect-application", () => ({
  applyEditorEffectToClip: vi.fn(async () => true),
}));

import { applyEditorEffectToClip } from "../../../services/editor-effect-application";

const mockedApply = vi.mocked(applyEditorEffectToClip);

afterEach(() => { cleanup(); vi.restoreAllMocks(); });

function makeClip(): Clip {
  return {
    id: "clip",
    mediaId: "media",
    trackId: "main",
    startTime: 0,
    duration: 5,
    inPoint: 0,
    outPoint: 5,
    volume: 1,
    keyframes: [],
    effects: [],
    audioEffects: [],
    transform: {
      position: { x: 0, y: 0 },
      scale: { x: 1, y: 1 },
      anchor: { x: 0.5, y: 0.5 },
      rotation: 0,
      opacity: 1,
    },
  };
}

function makeTrack(): Track {
  return {
    id: "main",
    name: "Main",
    type: "video",
    clips: [makeClip()],
    transitions: [],
    locked: false,
    muted: false,
    hidden: false,
    solo: false,
  };
}

function makeMedia(): MediaItem {
  return {
    id: "media",
    name: "Source.mp4",
    type: "video",
    fileHandle: null,
    blob: null,
    thumbnailUrl: null,
    waveformData: null,
    metadata: {
      duration: 5,
      width: 640,
      height: 360,
      frameRate: 30,
      codec: "h264",
      sampleRate: 48000,
      channels: 2,
      fileSize: 0,
    },
  };
}

beforeEach(() => {
  useUIStore.getState().endDrag();
  const project = useProjectStore.getState().project;
  useProjectStore.setState({
    project: {
      ...project,
      mediaLibrary: { items: [makeMedia()] },
      timeline: { ...project.timeline, duration: 5, tracks: [makeTrack()] },
    },
  });
});

function renderClip() {
  const noop = () => {};
  const view = render(
    <ClipComponent
      clip={makeClip()}
      track={makeTrack()}
      allTracks={[makeTrack()]}
      pixelsPerSecond={24}
      scrollX={0}
      viewportWidth={1000}
      isSelected={false}
      trackHeights={new Map([["main", 68]])}
      timelineRef={{ current: null }}
      onSelect={noop}
      onMoveClip={noop}
      onSnapIndicator={noop}
    />,
  );
  // The clip spans 0..120 px at 24 px/s, 68 px tall.
  const root = view.container.firstElementChild as HTMLElement;
  vi.spyOn(root, "getBoundingClientRect").mockReturnValue({
    left: 0, top: 0, right: 120, bottom: 68, width: 120, height: 68, x: 0, y: 0,
    toJSON: () => ({}),
  } as DOMRect);
  return view;
}

function startDrop(payload: PointerDropPayload, clientX: number, clientY = 30): void {
  act(() => { useUIStore.getState().startPointerDrop(payload, clientX, clientY); });
}

function dispatchDrop(payload: PointerDropPayload, clientX: number, clientY = 30): void {
  act(() => {
    window.dispatchEvent(new CustomEvent<PointerDropDetail>(POINTER_DROP_EVENT, {
      detail: { payload, clientX, clientY },
    }));
  });
}

const effectPayload: PointerDropPayload = { kind: "effect", effectType: "blur" };
const transitionPayload: PointerDropPayload = { kind: "transition", transitionType: "crossfade" };

describe("effect and transition pointer drop on a clip", () => {
  it("highlights the whole clip while an effect hovers it", () => {
    const view = renderClip();
    startDrop(effectPayload, 60);
    expect(view.container.querySelector(".ring-accent")).toBeTruthy();
    act(() => { useUIStore.getState().endPointerDrop(); });
    expect(view.container.querySelector(".ring-accent")).toBeNull();
  });

  it("highlights the left edge while a transition hovers it", () => {
    const view = renderClip();
    startDrop(transitionPayload, 20);
    expect(view.container.querySelector(".from-accent\\/60")).toBeTruthy();
    act(() => { useUIStore.getState().endPointerDrop(); });
    expect(view.container.querySelector(".from-accent\\/60")).toBeNull();
  });

  it("highlights the right edge while a transition hovers it", () => {
    const view = renderClip();
    startDrop(transitionPayload, 100);
    expect(view.container.querySelector(".to-transparent")).toBeTruthy();
    act(() => { useUIStore.getState().endPointerDrop(); });
    expect(view.container.querySelector(".to-transparent")).toBeNull();
  });

  it("shows no highlight when the pointer is outside the clip", () => {
    const view = renderClip();
    startDrop(effectPayload, 500);
    expect(view.container.querySelector(".ring-accent")).toBeNull();
    act(() => { useUIStore.getState().endPointerDrop(); });
  });

  it("applies the effect on release over the clip", async () => {
    const view = renderClip();
    startDrop(effectPayload, 60);
    await act(async () => { dispatchDrop(effectPayload, 60); });
    expect(mockedApply).toHaveBeenCalledTimes(1);
    expect(mockedApply.mock.calls[0][0]).toBe("clip");
    expect(mockedApply.mock.calls[0][1]).toEqual({ effectType: "blur", effectParams: undefined });
    expect(view.container.querySelector(".ring-accent")).toBeNull();
  });

  it("applies nothing when released outside the clip", async () => {
    renderClip();
    startDrop(effectPayload, 60);
    await act(async () => { dispatchDrop(effectPayload, 500); });
    expect(mockedApply).not.toHaveBeenCalled();
  });
});
