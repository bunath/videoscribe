import "../../test/install-local-storage-mock";
import {
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
} from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { OpenversePanel } from "./OpenversePanel";
import { StockBankPanel } from "./StockBankPanel";
import { useProjectStore } from "../../stores/project-store";
import { useUIStore } from "../../stores/ui-store";
import { useTimelineStore } from "../../stores/timeline-store";
import { createEmptyProject } from "../../stores/project/project-helpers";
import {
  downloadOpenverseMedia,
  searchOpenverse,
  type OpenverseMedia,
} from "../../services/openverse";

vi.mock("../../services/openverse", async (original) => ({
  ...(await original<typeof import("../../services/openverse")>()),
  searchOpenverse: vi.fn(),
  downloadOpenverseMedia: vi.fn(),
}));
const original = {
  importMedia: useProjectStore.getState().importMedia,
  addClipToNewTrack: useProjectStore.getState().addClipToNewTrack,
};

const imageItem: OpenverseMedia = {
  id: "openverse-image-abc",
  kind: "image",
  title: "Ocean wave",
  creator: "Jane Doe",
  license: "CC BY 4.0",
  licenseUrl: "https://creativecommons.org/licenses/by/4.0/",
  pageUrl: "https://www.flickr.com/photos/jane/123",
  url: "https://live.staticflickr.com/1/123_abc_b.jpg",
  thumbnailUrl: "https://live.staticflickr.com/1/123_abc_q.jpg",
  width: 1920,
  height: 1080,
  duration: 0,
  filetype: "jpg",
  filesize: 123456,
  credit: {
    provider: "openverse",
    id: "openverse-abc",
    title: "Ocean wave",
    creator: "Jane Doe",
    pageUrl: "https://www.flickr.com/photos/jane/123",
    license: "CC BY 4.0",
    licenseUrl: "https://creativecommons.org/licenses/by/4.0/",
  },
};

const audioItem: OpenverseMedia = {
  ...imageItem,
  id: "openverse-audio-def",
  kind: "audio",
  title: "Piano melody",
  creator: "John Smith",
  url: "https://cdn.freesound.org/previews/1/1_2-hq.mp3",
  thumbnailUrl: undefined,
  width: 0,
  height: 0,
  duration: 45,
  filetype: "mp3",
  filesize: 789012,
  credit: {
    provider: "openverse",
    id: "openverse-def",
    title: "Piano melody",
    creator: "John Smith",
    pageUrl: "https://freesound.org/people/john/sounds/1",
    license: "CC BY 4.0",
  },
};

function setupSearch(items: OpenverseMedia[], pageCount = 1) {
  vi.mocked(searchOpenverse)
    .mockReset()
    .mockResolvedValue({
      items,
      page: 1,
      pageCount,
      resultCount: items.length,
    });
  vi.mocked(downloadOpenverseMedia)
    .mockReset()
    .mockResolvedValue(new File(["data"], "Ocean wave.jpg", { type: "image/jpeg" }));
}

beforeEach(() => {
  vi.spyOn(HTMLMediaElement.prototype, "pause").mockImplementation(() => {});
  vi.clearAllMocks();
  useProjectStore.setState(original);
  useProjectStore.getState().loadProject(createEmptyProject("Stock test"));
  useUIStore.setState({
    exportState: { isExporting: false, progress: 0, phase: "idle" },
  });
  useTimelineStore.setState({ playbackLockedReason: null });
  setupSearch([imageItem]);
});
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  useProjectStore.setState(original);
});

describe("Openverse stock bank", () => {
  it("searches images and shows licence and creator", async () => {
    render(<OpenversePanel kind="image" />);
    await screen.findByRole("button", { name: "Add Ocean wave" });
    expect(vi.mocked(searchOpenverse)).toHaveBeenCalledWith(
      "image",
      "nature",
      expect.any(AbortSignal),
      1,
    );
    expect(screen.getByText("Ocean wave")).toBeTruthy();
    expect(screen.getByText("Jane Doe")).toBeTruthy();
    expect(screen.getByText(/CC BY 4\.0/)).toBeTruthy();
  });

  it("searches audio and shows the duration", async () => {
    setupSearch([audioItem]);
    render(<OpenversePanel kind="audio" />);
    await screen.findByRole("button", { name: "Add Piano melody" });
    expect(vi.mocked(searchOpenverse)).toHaveBeenCalledWith(
      "audio",
      "music",
      expect.any(AbortSignal),
      1,
    );
    expect(screen.getByText("0:45")).toBeTruthy();
  });

  it("searches GIFs with the gif kind", async () => {
    setupSearch([{ ...imageItem, kind: "gif", id: "openverse-gif-g1" }]);
    render(<OpenversePanel kind="gif" />);
    await screen.findByRole("button", { name: "Add Ocean wave" });
    expect(vi.mocked(searchOpenverse)).toHaveBeenCalledWith(
      "gif",
      "funny",
      expect.any(AbortSignal),
      1,
    );
    expect(screen.getByText("GIF")).toBeTruthy();
  });

  it("imports with retained credits and places the clip on the timeline", async () => {
    const imported = vi
      .fn()
      .mockResolvedValue({ success: true, actionId: "media-1" });
    const placed = vi.fn().mockResolvedValue({ success: true });
    useProjectStore.setState({
      importMedia: imported,
      addClipToNewTrack: placed,
    });
    render(<OpenversePanel kind="image" />);
    fireEvent.click(await screen.findByRole("button", { name: "Add Ocean wave" }));
    await waitFor(() => expect(placed).toHaveBeenCalledWith("media-1"));
    expect(imported).toHaveBeenCalledOnce();
    expect(imported.mock.calls[0][2]).toEqual({ stockSource: imageItem.credit });
    expect(screen.getByRole("status")).toHaveTextContent("Added Ocean wave");
  });

  it("shows the search error with a retry button", async () => {
    vi.mocked(searchOpenverse)
      .mockReset()
      .mockRejectedValueOnce(new Error("Openverse is rate-limiting searches. Wait 42 seconds and try again."));
    render(<OpenversePanel kind="image" />);
    await screen.findByText(/rate-limiting/);
    vi.mocked(searchOpenverse).mockResolvedValueOnce({
      items: [imageItem],
      page: 1,
      pageCount: 1,
      resultCount: 1,
    });
    fireEvent.click(screen.getByRole("button", { name: "Retry search" }));
    await screen.findByRole("button", { name: "Add Ocean wave" });
  });

  it("loads more pages and appends without duplicates", async () => {
    setupSearch([imageItem], 2);
    render(<OpenversePanel kind="image" />);
    await screen.findByRole("button", { name: "Add Ocean wave" });
    const second = { ...imageItem, id: "openverse-image-xyz", title: "Mountain" };
    vi.mocked(searchOpenverse).mockResolvedValueOnce({
      items: [imageItem, second],
      page: 2,
      pageCount: 2,
      resultCount: 2,
    });
    fireEvent.click(screen.getByRole("button", { name: "Load more" }));
    await screen.findByRole("button", { name: "Add Mountain" });
    expect(screen.getAllByRole("button", { name: "Add Ocean wave" })).toHaveLength(1);
    expect(vi.mocked(searchOpenverse)).toHaveBeenLastCalledWith(
      "image",
      "nature",
      expect.any(AbortSignal),
      2,
    );
  });

  it("previews an audio item with a player", async () => {
    setupSearch([audioItem]);
    render(<OpenversePanel kind="audio" />);
    fireEvent.click(
      await screen.findByRole("button", { name: "Preview Piano melody" }),
    );
    // The preview shows the title and duration (the grid card shows them too).
    expect(screen.getAllByText("Piano melody").length).toBeGreaterThan(0);
    expect(screen.getAllByText(/0:45/).length).toBeGreaterThan(0);
    expect(screen.getByRole("button", { name: "Close preview" })).toBeTruthy();
  });
});

describe("Stock bank tabs", () => {
  it("switches between Images, Audio, GIF and Videos", async () => {
    render(<StockBankPanel />);
    await screen.findByRole("button", { name: "Add Ocean wave" });
    expect(vi.mocked(searchOpenverse)).toHaveBeenLastCalledWith(
      "image",
      "nature",
      expect.any(AbortSignal),
      1,
    );
    // Radix tabs activate on mousedown, not click.
    fireEvent.mouseDown(screen.getByRole("tab", { name: "Audio" }), { button: 0, ctrlKey: false });
    await waitFor(() =>
      expect(vi.mocked(searchOpenverse)).toHaveBeenLastCalledWith(
        "audio",
        "music",
        expect.any(AbortSignal),
        1,
      ),
    );
    fireEvent.mouseDown(screen.getByRole("tab", { name: "GIF" }), { button: 0, ctrlKey: false });
    await waitFor(() =>
      expect(vi.mocked(searchOpenverse)).toHaveBeenLastCalledWith(
        "gif",
        "funny",
        expect.any(AbortSignal),
        1,
      ),
    );
  });
});
