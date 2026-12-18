import { beforeEach, describe, expect, it } from "vitest";
import { useMediaCheckStore } from "./media-check-store";

describe("media check (preview a media big before adding it)", () => {
  beforeEach(() => {
    useMediaCheckStore.setState({ mediaId: null, nonce: 0 });
  });

  it("starts with no media checked: the preview shows the timeline", () => {
    expect(useMediaCheckStore.getState().mediaId).toBeNull();
  });

  it("open() shows the media and bumps the nonce so the view re-mounts", () => {
    const store = useMediaCheckStore.getState();
    store.open("media-a");
    expect(useMediaCheckStore.getState().mediaId).toBe("media-a");
    expect(useMediaCheckStore.getState().nonce).toBe(1);
    store.open("media-a");
    expect(useMediaCheckStore.getState().mediaId).toBe("media-a");
    expect(useMediaCheckStore.getState().nonce).toBe(2);
  });

  it("open() replaces the checked media", () => {
    const store = useMediaCheckStore.getState();
    store.open("media-a");
    store.open("media-b");
    expect(useMediaCheckStore.getState().mediaId).toBe("media-b");
  });

  it("clear() returns the preview to the timeline and is idempotent", () => {
    const store = useMediaCheckStore.getState();
    store.open("media-a");
    store.clear();
    expect(useMediaCheckStore.getState().mediaId).toBeNull();
    store.clear();
    expect(useMediaCheckStore.getState().mediaId).toBeNull();
    expect(useMediaCheckStore.getState().nonce).toBe(1);
  });
});
