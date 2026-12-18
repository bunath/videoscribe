import "../../../test/install-local-storage-mock";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { MediaItem } from "@openreel/core";
import { MediaCheckOverlay } from "./MediaCheckOverlay";

const media = (over: Partial<MediaItem> = {}): MediaItem =>
  ({
    id: "m1",
    name: "clip.mp4",
    type: "video",
    blob: new Blob(["x"], { type: "video/mp4" }),
    metadata: { duration: 4, width: 1920, height: 1080 },
    thumbnailUrl: null,
    isPlaceholder: false,
    isPending: false,
    ...over,
  }) as MediaItem;

beforeEach(() => {
  vi.stubGlobal("URL", {
    ...URL,
    createObjectURL: vi.fn(() => "blob:fake-url"),
    revokeObjectURL: vi.fn(),
  });
});

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe("MediaCheckOverlay (preview a media big, not a source monitor)", () => {
  it("shows a video big with playback controls", () => {
    render(<MediaCheckOverlay media={media()} onClose={() => {}} />);
    const video = screen.getByTestId("media-check-video") as HTMLVideoElement;
    expect(video.tagName).toBe("VIDEO");
    expect(video.getAttribute("src")).toBe("blob:fake-url");
    expect(video.controls).toBe(true);
    expect(screen.getByText("clip.mp4")).toBeTruthy();
  });

  it("shows an image big", () => {
    render(
      <MediaCheckOverlay
        media={media({ id: "m2", name: "photo.jpg", type: "image", blob: new Blob(["x"], { type: "image/jpeg" }) })}
        onClose={() => {}}
      />,
    );
    const img = screen.getByTestId("media-check-image") as HTMLImageElement;
    expect(img.tagName).toBe("IMG");
    expect(img.getAttribute("src")).toBe("blob:fake-url");
  });

  it("shows an audio player for audio media", () => {
    render(
      <MediaCheckOverlay
        media={media({ id: "m3", name: "song.mp3", type: "audio", blob: new Blob(["x"], { type: "audio/mpeg" }) })}
        onClose={() => {}}
      />,
    );
    expect(screen.getByTestId("media-check-audio")).toBeTruthy();
  });

  it("tells the user how to return to the timeline and closes on X", () => {
    const onClose = vi.fn();
    render(<MediaCheckOverlay media={media()} onClose={onClose} />);
    expect(
      screen.getByText("Move the playhead or press play to return to the timeline"),
    ).toBeTruthy();
    fireEvent.click(screen.getByLabelText("Close preview"));
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it("revokes the object URL on unmount", () => {
    const { unmount } = render(<MediaCheckOverlay media={media()} onClose={() => {}} />);
    unmount();
    expect(URL.revokeObjectURL).toHaveBeenCalledWith("blob:fake-url");
  });
});
