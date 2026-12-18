import { afterEach, describe, expect, it, vi } from "vitest";
import {
  downloadOpenverseMedia,
  formatLicense,
  searchOpenverse,
  type OpenverseMedia,
} from "./openverse";

const imageResult = (overrides: Record<string, unknown> = {}) => ({
  id: "abc-123",
  title: "Ocean wave",
  creator: "Jane Doe",
  license: "by",
  license_version: "4.0",
  license_url: "https://creativecommons.org/licenses/by/4.0/",
  foreign_landing_url: "https://www.flickr.com/photos/jane/123",
  url: "https://live.staticflickr.com/1/123_abc_b.jpg",
  thumbnail: "https://live.staticflickr.com/1/123_abc_q.jpg",
  width: 1920,
  height: 1080,
  filetype: "jpg",
  filesize: 123456,
  ...overrides,
});

const audioResult = (overrides: Record<string, unknown> = {}) => ({
  id: "def-456",
  title: "Piano melody",
  creator: "John Smith",
  license: "by-sa",
  license_version: "4.0",
  license_url: "https://creativecommons.org/licenses/by-sa/4.0/",
  foreign_landing_url: "https://freesound.org/people/john/sounds/1",
  url: "https://cdn.freesound.org/previews/1/1_2-hq.mp3",
  duration: 45000,
  filetype: "mp3",
  filesize: 789012,
  ...overrides,
});

const fetchMock = () => {
  const fn = vi.fn();
  vi.stubGlobal("fetch", fn);
  return fn;
};
afterEach(() => {
  vi.unstubAllGlobals();
});

async function imageFixture(): Promise<OpenverseMedia> {
  fetchMock().mockResolvedValue(
    new Response(
      JSON.stringify({
        result_count: 1,
        page_count: 1,
        page_size: 12,
        page: 1,
        results: [imageResult()],
      }),
    ),
  );
  return (
    await searchOpenverse("image", "ocean", new AbortController().signal)
  ).items[0];
}

describe("Openverse stock bank", () => {
  it("formats licences as CC labels", () => {
    expect(formatLicense("by", "4.0")).toBe("CC BY 4.0");
    expect(formatLicense("by-sa", "4.0")).toBe("CC BY SA 4.0");
    expect(formatLicense("cc0")).toBe("CC0");
    expect(formatLicense("pdm")).toBe("Public Domain");
    expect(formatLicense("")).toBe("Creative Commons");
  });

  it("parses image results with credits and pagination", async () => {
    const fetch = fetchMock().mockResolvedValue(
      new Response(
        JSON.stringify({
          result_count: 240,
          page_count: 20,
          page_size: 12,
          page: 2,
          results: [imageResult(), imageResult({ id: "xyz-9", url: "https://upload.wikimedia.org/wikipedia/commons/a/ab/pic.png", filetype: "png" })],
        }),
      ),
    );
    const signal = new AbortController().signal;
    const result = await searchOpenverse("image", "ocean", signal, 2);
    expect(result.items).toHaveLength(2);
    expect(result.items[0]).toMatchObject({
      id: "openverse-image-abc-123",
      kind: "image",
      title: "Ocean wave",
      creator: "Jane Doe",
      license: "CC BY 4.0",
      licenseUrl: "https://creativecommons.org/licenses/by/4.0/",
      pageUrl: "https://www.flickr.com/photos/jane/123",
      url: "https://live.staticflickr.com/1/123_abc_b.jpg",
      width: 1920,
      height: 1080,
    });
    expect(result.items[0].credit).toMatchObject({
      provider: "openverse",
      title: "Ocean wave",
      creator: "Jane Doe",
    });
    expect(result.page).toBe(2);
    expect(result.pageCount).toBe(20);
    expect(result.resultCount).toBe(240);
    const requested = new URL(fetch.mock.calls[0][0]);
    expect(requested.hostname).toBe("api.openverse.org");
    expect(requested.pathname).toBe("/v1/images/");
    expect(requested.searchParams.get("q")).toBe("ocean");
    expect(requested.searchParams.get("page")).toBe("2");
    expect(requested.searchParams.get("page_size")).toBe("12");
    expect(fetch.mock.calls[0][1]).toMatchObject({
      signal,
      credentials: "omit",
    });
  });

  it("parses audio results with duration in seconds", async () => {
    const fetch = fetchMock().mockResolvedValue(
      new Response(
        JSON.stringify({
          result_count: 5,
          page_count: 1,
          page_size: 12,
          page: 1,
          results: [audioResult()],
        }),
      ),
    );
    const result = await searchOpenverse(
      "audio",
      "piano",
      new AbortController().signal,
    );
    expect(result.items[0]).toMatchObject({
      id: "openverse-audio-def-456",
      kind: "audio",
      title: "Piano melody",
      license: "CC BY SA 4.0",
      duration: 45,
      filetype: "mp3",
    });
    const requested = new URL(fetch.mock.calls[0][0]);
    expect(requested.hostname).toBe("api.openverse.org");
    expect(requested.pathname).toBe("/v1/audio/");
    expect(requested.searchParams.get("q")).toBe("piano");
  });

  it("requests GIFs with the gif extension filter and keeps only real GIFs", async () => {
    const fetch = fetchMock().mockResolvedValue(
      new Response(
        JSON.stringify({
          result_count: 2,
          page_count: 1,
          page_size: 12,
          page: 1,
          results: [
            imageResult({
              id: "gif-1",
              url: "https://live.staticflickr.com/1/anim.gif",
              filetype: "gif",
            }),
            imageResult({
              id: "jpg-1",
              url: "https://live.staticflickr.com/1/photo.jpg",
              filetype: "jpg",
            }),
          ],
        }),
      ),
    );
    const result = await searchOpenverse(
      "gif",
      "cat",
      new AbortController().signal,
    );
    expect(result.items.map((item) => item.id)).toEqual(["openverse-gif-gif-1"]);
    const requested = new URL(fetch.mock.calls[0][0]);
    expect(requested.searchParams.get("extension")).toBe("gif");
  });

  it("rejects unsafe URLs and items without a source page", async () => {
    fetchMock().mockResolvedValue(
      new Response(
        JSON.stringify({
          result_count: 3,
          page_count: 1,
          page_size: 12,
          page: 1,
          results: [
            imageResult({ url: "javascript:alert(1)" }),
            imageResult({ foreign_landing_url: "http://example.com/page" }),
            imageResult({ id: "" }),
          ],
        }),
      ),
    );
    expect(
      (await searchOpenverse("image", "ocean", new AbortController().signal))
        .items,
    ).toEqual([]);
  });

  it("reports throttling with the wait time", async () => {
    fetchMock().mockResolvedValue(
      new Response(
        JSON.stringify({
          detail:
            "Request was throttled. Expected available in 42 seconds.",
        }),
      ),
    );
    await expect(
      searchOpenverse("image", "ocean", new AbortController().signal),
    ).rejects.toThrow(/42 seconds/);
  });

  it.each([
    new Response("blocked", { status: 429 }),
    new Response(JSON.stringify({ detail: "Server error." }), { status: 500 }),
  ])("reports retryable search errors", async (response) => {
    fetchMock().mockResolvedValue(response);
    await expect(
      searchOpenverse("image", "ocean", new AbortController().signal),
    ).rejects.toThrow(/Try again/);
  });

  it("downloads an image with its mime and a portable filename", async () => {
    const item = await imageFixture();
    item.title = "Ocean:/wave.jpg";
    const fetch = fetchMock().mockResolvedValue(
      new Response(new Uint8Array([1, 2, 3]), {
        headers: { "Content-Type": "image/jpeg", "Content-Length": "3" },
      }),
    );
    const signal = new AbortController().signal;
    const progress = vi.fn();
    const file = await downloadOpenverseMedia(item, signal, progress);
    expect(file.name).toBe("Ocean__wave.jpg");
    expect(file.type).toBe("image/jpeg");
    expect(file.size).toBe(3);
    expect(progress).toHaveBeenLastCalledWith(3, 3);
    expect(fetch.mock.calls[0][1]).toMatchObject({
      signal,
      credentials: "omit",
    });
  });

  it("downloads audio with the audio mime", async () => {
    fetchMock().mockResolvedValue(
      new Response(
        JSON.stringify({
          result_count: 1,
          page_count: 1,
          page_size: 12,
          page: 1,
          results: [audioResult()],
        }),
      ),
    );
    const item = (
      await searchOpenverse("audio", "piano", new AbortController().signal)
    ).items[0];
    fetchMock().mockResolvedValue(
      new Response(new Uint8Array([1, 2]), {
        headers: { "Content-Type": "audio/mpeg", "Content-Length": "2" },
      }),
    );
    const file = await downloadOpenverseMedia(
      item,
      new AbortController().signal,
      vi.fn(),
    );
    expect(file.name).toBe("Piano melody.mp3");
    expect(file.type).toBe("audio/mpeg");
  });

  it.each([
    new Response("wrong", { headers: { "Content-Type": "text/html" } }),
    new Response("large", {
      headers: { "Content-Length": String(201 * 1024 * 1024) },
    }),
    new Response(new Uint8Array()),
  ])("rejects invalid, oversized and empty downloads", async (response) => {
    const item = await imageFixture();
    fetchMock().mockResolvedValue(response);
    await expect(
      downloadOpenverseMedia(item, new AbortController().signal, vi.fn()),
    ).rejects.toThrow();
  });

  it("cancels a streamed download before it becomes an imported file", async () => {
    const item = await imageFixture();
    const controller = new AbortController();
    fetchMock().mockResolvedValue(
      new Response(
        new ReadableStream({
          start(stream) {
            stream.enqueue(new Uint8Array([1]));
            stream.close();
          },
        }),
      ),
    );
    await expect(
      downloadOpenverseMedia(item, controller.signal, () => controller.abort()),
    ).rejects.toMatchObject({ name: "AbortError" });
  });
});
