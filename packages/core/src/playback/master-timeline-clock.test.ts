import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { MasterTimelineClock } from "./master-timeline-clock";

interface FakeAudioContext {
  currentTime: number;
  state: string;
  resume: () => Promise<void>;
}

function createAudioContext(state: string, resume: () => Promise<void>): FakeAudioContext {
  return { currentTime: 0, state, resume: vi.fn(resume) };
}

let clock: MasterTimelineClock;

beforeEach(() => {
  vi.stubGlobal("requestAnimationFrame", () => 1);
  vi.stubGlobal("cancelAnimationFrame", vi.fn());
});

afterEach(() => {
  clock?.dispose();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe("MasterTimelineClock play race", () => {
  it("does not start when paused while the audio context resume is pending", async () => {
    let resolveResume!: () => void;
    const resumePending = new Promise<void>((resolve) => {
      resolveResume = resolve;
    });
    const audioContext = createAudioContext("suspended", () => resumePending);
    clock = new MasterTimelineClock({ audioContext: audioContext as unknown as AudioContext });
    clock.setDuration(10);
    const playing = clock.play();
    expect(clock.isPlaying).toBe(false);
    clock.pause();
    resolveResume();
    await playing;
    expect(clock.isPlaying).toBe(false);
    expect(clock.isStopped).toBe(true);
  });

  it("does not start when stopped while the audio context resume is pending", async () => {
    let resolveResume!: () => void;
    const resumePending = new Promise<void>((resolve) => {
      resolveResume = resolve;
    });
    const audioContext = createAudioContext("suspended", () => resumePending);
    clock = new MasterTimelineClock({ audioContext: audioContext as unknown as AudioContext });
    clock.setDuration(10);
    const playing = clock.play();
    clock.stop();
    resolveResume();
    await playing;
    expect(clock.isPlaying).toBe(false);
    expect(clock.isStopped).toBe(true);
    expect(clock.currentTime).toBe(0);
  });

  it("does not revive a disposed clock when the audio context resume completes late", async () => {
    let resolveResume!: () => void;
    const resumePending = new Promise<void>((resolve) => {
      resolveResume = resolve;
    });
    const audioContext = createAudioContext("suspended", () => resumePending);
    clock = new MasterTimelineClock({ audioContext: audioContext as unknown as AudioContext });
    clock.setDuration(10);
    const playing = clock.play();
    clock.dispose();
    resolveResume();
    await playing;
    expect(clock.isPlaying).toBe(false);
    expect(clock.isStopped).toBe(true);
  });

  it("plays normally after a completed pause", async () => {
    const audioContext = createAudioContext("running", async () => {});
    clock = new MasterTimelineClock({ audioContext: audioContext as unknown as AudioContext });
    clock.setDuration(10);
    await clock.play();
    expect(clock.isPlaying).toBe(true);
    clock.pause();
    expect(clock.isPlaying).toBe(false);
    expect(clock.isPaused).toBe(true);
    await clock.play();
    expect(clock.isPlaying).toBe(true);
  });
});
