import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { MediaItem } from "@openreel/core";
import { createEmptyProject } from "../../stores/project/project-helpers";
import { useProjectStore } from "../../stores/project-store";
import { useUIStore } from "../../stores/ui-store";
import type { OpenverseMedia } from "../../services/openverse";
import { downloadOpenverseMedia } from "../../services/openverse";
import type { StockFootage } from "../../services/stock-footage";
import { downloadStockFootage } from "../../services/stock-footage";
import { importBrowserEntry } from "../../services/media-browser";
import type { OpenReelBrowserEntry } from "../../types/global";
import {
  importBrowserEntryForDrop,
  importStockForDrop,
  mediaIdForTimelineDrop,
  readDropFromDragStore,
  readTimelineDrop,
  writeBrowserEntryDrop,
  writeStockDrop,
} from "./timeline-drop";

vi.mock("../../services/openverse", async (original) => ({
  ...(await original<typeof import("../../services/openverse")>()),
  downloadOpenverseMedia: vi.fn(),
}));
vi.mock("../../services/stock-footage", async (original) => ({
  ...(await original<typeof import("../../services/stock-footage")>()),
  downloadStockFootage: vi.fn(),
}));
vi.mock("../../services/media-browser", async (original) => ({
  ...(await original<typeof import("../../services/media-browser")>()),
  importBrowserEntry: vi.fn(),
}));

const original = {
  importMedia: useProjectStore.getState().importMedia,
};

function makeDataTransfer() {
  const data = new Map<string, string>();
  return {
    setData(type: string, value: string) {
      data.set(type, value);
    },
    getData(type: string) {
      return data.get(type) ?? "";
    },
    effectAllowed: "uninitialized" as DataTransfer["effectAllowed"],
    dropEffect: "none" as DataTransfer["dropEffect"],
    files: [] as unknown as FileList,
    types: [] as string[],
  } as unknown as DataTransfer;
}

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

const footage: StockFootage = {
  id: "commons-1",
  title: "Ocean",
  duration: 5,
  thumbnailUrl: "https://thumb.wikimedia.org/ocean.jpg",
  sources: [
    {
      url: "https://upload.wikimedia.org/ocean.webm",
      mime: "video/webm",
      width: 1920,
      height: 1080,
    },
  ],
  credit: {
    provider: "wikimedia-commons",
    id: "commons-1",
    title: "Ocean",
    creator: "A Creator",
    license: "CC BY 4.0",
    pageUrl: "https://commons.wikimedia.org/wiki/File:Ocean.webm",
  },
};

const fileEntry: OpenReelBrowserEntry = {
  id: "/Users/me/clip.mp4",
  kind: "file",
  name: "clip.mp4",
  path: "/Users/me/clip.mp4",
  size: 1024,
  mtimeMs: 1,
  mediaType: "video",
};

function libraryItem(
  id: string,
  type: MediaItem["type"],
  stockSourceId?: string,
): MediaItem {
  return {
    id,
    name: id,
    type,
    fileHandle: null,
    blob: null,
    metadata: {
      duration: 5,
      width: 1920,
      height: 1080,
      frameRate: 30,
      codec: "h264",
      sampleRate: 48000,
      channels: 2,
      fileSize: 1,
      ...(stockSourceId
        ? {
            stockSource: {
              provider: "openverse",
              id: stockSourceId,
              title: id,
              creator: "Someone",
              pageUrl: "https://example.com",
              license: "CC BY 4.0",
            },
          }
        : {}),
    },
    thumbnailUrl: null,
    waveformData: null,
  };
}

beforeEach(() => {
  vi.clearAllMocks();
  useUIStore.getState().endDrag();
  useProjectStore.setState(original);
  useProjectStore.getState().loadProject(createEmptyProject("Drop test"));
});

afterEach(() => {
  vi.restoreAllMocks();
  useProjectStore.setState(original);
});

describe("timeline drop payload", () => {
  it("round-trips an Openverse stock item", () => {
    const dt = makeDataTransfer();
    writeStockDrop(dt, { source: "openverse", item: imageItem });
    expect(dt.effectAllowed).toBe("copy");
    expect(readTimelineDrop(dt)).toEqual({
      stock: { source: "openverse", item: imageItem },
    });
  });

  it("round-trips a stock footage item", () => {
    const dt = makeDataTransfer();
    writeStockDrop(dt, { source: "footage", item: footage });
    expect(dt.effectAllowed).toBe("copy");
    expect(readTimelineDrop(dt)).toEqual({
      stock: { source: "footage", item: footage },
    });
  });

  it("round-trips a disk browser entry", () => {
    const dt = makeDataTransfer();
    writeBrowserEntryDrop(dt, fileEntry);
    expect(dt.effectAllowed).toBe("copy");
    expect(readTimelineDrop(dt)).toEqual({ browserEntry: fileEntry });
  });

  it("reads the legacy media payload from Mon média", () => {
    const dt = makeDataTransfer();
    dt.setData("application/json", JSON.stringify({ mediaId: "media-1" }));
    expect(readTimelineDrop(dt)).toEqual({ mediaId: "media-1" });
  });

  it("reads the legacy sequence payload", () => {
    const dt = makeDataTransfer();
    dt.setData("application/json", JSON.stringify({ sequenceId: "seq-1" }));
    expect(readTimelineDrop(dt)).toEqual({ sequenceId: "seq-1" });
  });

  it("keeps the source-monitor flag on a media payload", () => {
    const dt = makeDataTransfer();
    dt.setData(
      "application/json",
      JSON.stringify({ mediaId: "media-1", sourceMonitor: true }),
    );
    expect(readTimelineDrop(dt)).toEqual({
      mediaId: "media-1",
      sourceMonitor: true,
      component: "both",
    });
  });

  it("returns null for an empty or unreadable payload", () => {
    expect(readTimelineDrop(makeDataTransfer())).toBeNull();
    const invalid = makeDataTransfer();
    invalid.setData("application/json", "not json");
    expect(readTimelineDrop(invalid)).toBeNull();
    const unknown = makeDataTransfer();
    unknown.setData("application/json", JSON.stringify({ nope: true }));
    expect(readTimelineDrop(unknown)).toBeNull();
  });
});

describe("readDropFromDragStore", () => {
  it("returns the media id from the drag store", () => {
    useUIStore.getState().startDrag("media", { mediaId: "media-1", mediaType: "video" });
    expect(readDropFromDragStore()).toEqual({ mediaId: "media-1" });
  });

  it("returns null when no drag is in progress", () => {
    expect(readDropFromDragStore()).toBeNull();
  });

  it("returns null when the drag data carries no media id", () => {
    useUIStore.getState().startDrag("clip", { clipId: "clip-1" });
    expect(readDropFromDragStore()).toBeNull();
  });
});

describe("importStockForDrop", () => {
  it("reuses an already imported stock item and skips the download", async () => {
    const project = useProjectStore.getState().project;
    useProjectStore.setState({
      project: {
        ...project,
        mediaLibrary: { items: [libraryItem("media-9", "image", "openverse-abc")] },
      },
    });
    const mediaId = await importStockForDrop({
      source: "openverse",
      item: imageItem,
    });
    expect(mediaId).toBe("media-9");
    expect(vi.mocked(downloadOpenverseMedia)).not.toHaveBeenCalled();
  });

  it("downloads and imports an Openverse item that is not in the library", async () => {
    const file = new File(["data"], "Ocean wave.jpg", { type: "image/jpeg" });
    vi.mocked(downloadOpenverseMedia).mockResolvedValue(file);
    const imported = vi
      .fn()
      .mockResolvedValue({ success: true, actionId: "media-1" });
    useProjectStore.setState({ importMedia: imported });
    const mediaId = await importStockForDrop({
      source: "openverse",
      item: imageItem,
    });
    expect(mediaId).toBe("media-1");
    expect(vi.mocked(downloadOpenverseMedia)).toHaveBeenCalledOnce();
    expect(imported).toHaveBeenCalledOnce();
    expect(imported.mock.calls[0][0]).toBe(file);
    expect(imported.mock.calls[0][2]).toEqual({
      stockSource: imageItem.credit,
    });
  });

  it("downloads and imports a footage item that is not in the library", async () => {
    const file = new File(["data"], "Ocean.webm", { type: "video/webm" });
    vi.mocked(downloadStockFootage).mockResolvedValue(file);
    const imported = vi
      .fn()
      .mockResolvedValue({ success: true, actionId: "media-2" });
    useProjectStore.setState({ importMedia: imported });
    const mediaId = await importStockForDrop({
      source: "footage",
      item: footage,
    });
    expect(mediaId).toBe("media-2");
    expect(vi.mocked(downloadStockFootage)).toHaveBeenCalledOnce();
    expect(imported.mock.calls[0][2]).toEqual({
      stockSource: footage.credit,
    });
  });

  it("returns null when the download fails and does not import", async () => {
    vi.mocked(downloadOpenverseMedia).mockRejectedValue(
      new Error("Could not download media (404)."),
    );
    const imported = vi.fn();
    useProjectStore.setState({ importMedia: imported });
    const mediaId = await importStockForDrop({
      source: "openverse",
      item: imageItem,
    });
    expect(mediaId).toBeNull();
    expect(imported).not.toHaveBeenCalled();
  });

  it("returns null when the import fails", async () => {
    const file = new File(["data"], "Ocean wave.jpg", { type: "image/jpeg" });
    vi.mocked(downloadOpenverseMedia).mockResolvedValue(file);
    const imported = vi
      .fn()
      .mockResolvedValue({ success: false, actionId: undefined });
    useProjectStore.setState({ importMedia: imported });
    const mediaId = await importStockForDrop({
      source: "openverse",
      item: imageItem,
    });
    expect(mediaId).toBeNull();
  });
});

describe("importBrowserEntryForDrop", () => {
  it("returns the first imported media id", async () => {
    vi.mocked(importBrowserEntry).mockResolvedValue(["media-3"]);
    const mediaId = await importBrowserEntryForDrop(fileEntry);
    expect(mediaId).toBe("media-3");
    expect(vi.mocked(importBrowserEntry)).toHaveBeenCalledWith(fileEntry);
  });

  it("returns null when nothing was imported", async () => {
    vi.mocked(importBrowserEntry).mockResolvedValue([]);
    expect(await importBrowserEntryForDrop(fileEntry)).toBeNull();
  });

  it("returns null when the import throws", async () => {
    vi.mocked(importBrowserEntry).mockRejectedValue(
      new Error("The file is not available any more."),
    );
    expect(await importBrowserEntryForDrop(fileEntry)).toBeNull();
  });
});

describe("mediaIdForTimelineDrop", () => {
  it("returns the media id straight away for a media payload", async () => {
    expect(
      await mediaIdForTimelineDrop({ mediaId: "media-1" }),
    ).toBe("media-1");
  });

  it("imports a stock payload and returns its media id", async () => {
    const file = new File(["data"], "Ocean wave.jpg", { type: "image/jpeg" });
    vi.mocked(downloadOpenverseMedia).mockResolvedValue(file);
    useProjectStore.setState({
      importMedia: vi
        .fn()
        .mockResolvedValue({ success: true, actionId: "media-1" }),
    });
    expect(
      await mediaIdForTimelineDrop({
        stock: { source: "openverse", item: imageItem },
      }),
    ).toBe("media-1");
  });

  it("imports a browser entry payload and returns its media id", async () => {
    vi.mocked(importBrowserEntry).mockResolvedValue(["media-3"]);
    expect(
      await mediaIdForTimelineDrop({ browserEntry: fileEntry }),
    ).toBe("media-3");
  });

  it("returns null for a sequence payload", async () => {
    expect(
      await mediaIdForTimelineDrop({ sequenceId: "seq-1" }),
    ).toBeNull();
  });
});
