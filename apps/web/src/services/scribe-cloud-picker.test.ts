import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { SCRIBE_OPEN_CLOUD_PICKER, requestScribeCloudPicker } from "./scribe-cloud-picker";

const fakeParent = { postMessage: vi.fn() };

describe("requestScribeCloudPicker", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    Object.defineProperty(window, "parent", { value: fakeParent, configurable: true });
  });

  afterEach(() => {
    vi.unstubAllEnvs();
    delete (window as unknown as Record<string, unknown>).parent;
  });

  it("sends SCRIBE_OPEN_CLOUD_PICKER to the host when embedded", () => {
    vi.stubEnv("VITE_SCRIBE_EMBEDDED", "1");
    expect(requestScribeCloudPicker()).toBe(true);
    expect(fakeParent.postMessage).toHaveBeenCalledWith({ type: SCRIBE_OPEN_CLOUD_PICKER }, window.location.origin);
  });

  it("sends nothing when not embedded", () => {
    expect(requestScribeCloudPicker()).toBe(false);
    expect(fakeParent.postMessage).not.toHaveBeenCalled();
  });

  it("sends nothing when the editor is not inside an iframe", () => {
    vi.stubEnv("VITE_SCRIBE_EMBEDDED", "1");
    Object.defineProperty(window, "parent", { value: window, configurable: true });
    expect(requestScribeCloudPicker()).toBe(false);
    expect(fakeParent.postMessage).not.toHaveBeenCalled();
  });
});
