import "../../../test/install-local-storage-mock";
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { Clip, Track, Transition, TransitionType } from "@openreel/core";
import { TransitionHandle } from "./TransitionHandle";
import type { ResolvedTransitionHandle } from "./transition-handles";
import { useProjectStore } from "../../../stores/project-store";
import { useNotificationStore } from "../../../stores/notification-store";

const createdTransition: Transition = {
  id: "tr-1",
  clipAId: "a",
  clipBId: "b",
  type: "crossfade",
  duration: 1,
  params: {},
};

let bridgeInitialized = false;
let initializeArgs: [number, number] | null = null;
let initializeError: Error | null = null;

const mockBridge = {
  isInitialized: () => bridgeInitialized,
  initialize: (width: number, height: number) => {
    if (initializeError) throw initializeError;
    bridgeInitialized = true;
    initializeArgs = [width, height];
  },
  getDefaultParams: () => ({}),
  createTransition: vi.fn(
    (_clipA: Clip, _clipB: Clip, _type: TransitionType, _duration?: number, _params?: Record<string, unknown>) =>
      ({ success: true, transitionId: "tr-1" }),
  ),
  createClipEdgeTransition: vi.fn(
    (_clipId: Clip, _edge: "in" | "out", _type: TransitionType, _duration?: number, _params?: Record<string, unknown>) =>
      ({ success: true, transitionId: "tr-1" }),
  ),
  getTransition: () => createdTransition,
};

vi.mock("../../../bridges/transition-bridge", () => ({
  getTransitionBridge: () => mockBridge,
}));

function makeClip(id: string, startTime: number, duration: number): Clip {
  return {
    id,
    mediaId: "media",
    trackId: "t",
    startTime,
    duration,
    inPoint: 0,
    outPoint: duration,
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

function setupProject(): { clipA: Clip; clipB: Clip } {
  const clipA = makeClip("a", 0, 2);
  const clipB = makeClip("b", 2, 3);
  const track: Track = {
    id: "t",
    name: "Main",
    type: "video",
    clips: [clipA, clipB],
    transitions: [],
    locked: false,
    muted: false,
    hidden: false,
    solo: false,
  };
  const project = useProjectStore.getState().project;
  useProjectStore.setState({
    project: {
      ...project,
      settings: { ...project.settings, width: 1920, height: 1080 },
      timeline: { ...project.timeline, tracks: [track] },
    },
    addClipTransition: vi.fn(async () => createdTransition),
  });
  return { clipA, clipB };
}

beforeEach(() => {
  bridgeInitialized = false;
  initializeArgs = null;
  initializeError = null;
  mockBridge.createTransition.mockClear();
  useNotificationStore.getState().clearAll();
});

afterEach(() => { cleanup(); vi.restoreAllMocks(); });

function mount(clipA: Clip, clipB: Clip, onSelect = vi.fn()) {
  const handle = {
    centerX: 120,
    transition: undefined,
    clipA,
    clipB,
    edge: undefined,
  } as unknown as ResolvedTransitionHandle;
  const view = render(
    <TransitionHandle handle={handle} trackId="t" isSelected={false} onSelect={onSelect} />,
  );
  return { view, onSelect };
}

async function openMenuAndPickCrossfade(): Promise<void> {
  const button = screen.getByRole("button");
  fireEvent.contextMenu(button);
  const menu = await screen.findByRole("menu");
  expect(menu).toBeTruthy();
  const item = screen.getByText("Crossfade");
  await act(async () => { fireEvent.click(item); });
}

describe("TransitionHandle apply via the + badge", () => {
  it("initializes the bridge on demand when it is not ready, then creates the transition", async () => {
    const { clipA, clipB } = setupProject();
    const { onSelect } = mount(clipA, clipB);
    expect(mockBridge.isInitialized()).toBe(false);
    await openMenuAndPickCrossfade();
    expect(initializeArgs).toEqual([1920, 1080]);
    expect(mockBridge.isInitialized()).toBe(true);
    expect(mockBridge.createTransition).toHaveBeenCalledTimes(1);
    expect(mockBridge.createTransition.mock.calls[0][0]).toBe(clipA);
    expect(mockBridge.createTransition.mock.calls[0][1]).toBe(clipB);
    expect(mockBridge.createTransition.mock.calls[0][2]).toBe("crossfade");
    expect(onSelect).toHaveBeenCalledWith("tr-1", "t");
  });

  it("creates the transition directly when the bridge is already initialized", async () => {
    bridgeInitialized = true;
    const { clipA, clipB } = setupProject();
    const { onSelect } = mount(clipA, clipB);
    await openMenuAndPickCrossfade();
    expect(initializeArgs).toBeNull();
    expect(mockBridge.createTransition).toHaveBeenCalledTimes(1);
    expect(onSelect).toHaveBeenCalledWith("tr-1", "t");
  });

  it("shows the real initialization error when the on-demand init fails", async () => {
    initializeError = new Error("TransitionBridge initialization failed: engine modules are not loaded yet");
    const { clipA, clipB } = setupProject();
    mount(clipA, clipB);
    await openMenuAndPickCrossfade();
    expect(mockBridge.createTransition).not.toHaveBeenCalled();
    const notifications = useNotificationStore.getState().notifications;
    const error = notifications.find((n) => n.type === "error");
    expect(error).toBeTruthy();
    expect(error!.message).toContain("engine modules are not loaded yet");
  });

  it("applies to adjacent clips (no gap)", async () => {
    const { clipA, clipB } = setupProject();
    // clipB starts exactly where clipA ends: gap 0.
    expect(clipB.startTime - (clipA.startTime + clipA.duration)).toBe(0);
    const { onSelect } = mount(clipA, clipB);
    await openMenuAndPickCrossfade();
    expect(mockBridge.createTransition).toHaveBeenCalledTimes(1);
    expect(onSelect).toHaveBeenCalledWith("tr-1", "t");
  });
});
