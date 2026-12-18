import type { StockMediaSource } from "@openreel/core";

export type OpenverseKind = "image" | "audio" | "gif";

export interface OpenverseMedia {
  id: string;
  kind: OpenverseKind;
  title: string;
  creator: string;
  license: string;
  licenseUrl?: string;
  pageUrl: string;
  /** Direct file URL (image, GIF or audio). */
  url: string;
  thumbnailUrl?: string;
  width: number;
  height: number;
  /** Duration in seconds (audio only). */
  duration: number;
  filetype: string;
  filesize: number;
  credit: StockMediaSource;
}

export interface OpenversePage {
  items: OpenverseMedia[];
  page: number;
  pageCount: number;
  resultCount: number;
}

type RecordValue = Record<string, unknown>;
const record = (value: unknown): RecordValue =>
  value && typeof value === "object" ? (value as RecordValue) : {};
const number = (value: unknown) =>
  typeof value === "number" && Number.isFinite(value) && value >= 0
    ? value
    : 0;
const PAGE_SIZE = 12;
const MAX_DOWNLOAD_BYTES = 200 * 1024 * 1024;
const API_BASE = "https://api.openverse.org/v1";

/** Openverse throttles anonymous use (100/min, 1000/day per IP): surface it clearly. */
function throttleError(detail: string): Error {
  const seconds = /(\d+)\s*second/i.exec(detail)?.[1];
  return new Error(
    seconds
      ? `Openverse is rate-limiting searches. Wait ${seconds} seconds and try again.`
      : "Openverse is rate-limiting searches. Wait a minute and try again.",
  );
}

function safeUrl(value: unknown): string | undefined {
  if (typeof value !== "string") return;
  try {
    const url = new URL(value);
    // Openverse indexes many providers (Flickr, Wikimedia, Freesound…):
    // any plain https host is allowed, credentials and ports are not.
    if (url.protocol !== "https:" || url.username || url.password || url.port)
      return;
    return url.href;
  } catch {
    return;
  }
}

function plainText(value: unknown): string {
  if (typeof value !== "string") return "";
  return value.replace(/\s+/g, " ").trim().slice(0, 200);
}

/** "by" + "4.0" -> "CC BY 4.0" ; "cc0" -> "CC0" ; "pdm" -> "Public Domain". */
export function formatLicense(license: string, version?: string): string {
  const code = license.trim().toLowerCase();
  if (!code) return "Creative Commons";
  if (code === "cc0") return "CC0";
  if (code === "pdm") return "Public Domain";
  const upper = code.toUpperCase().replace(/-/g, " ");
  return version ? `CC ${upper} ${version}` : `CC ${upper}`;
}

function safeBasename(title: string, fallback: string): string {
  const cleaned = title
    .replace(/\.[a-z0-9]{2,5}$/i, "")
    .replace(/[^\p{L}\p{N}._ -]/gu, "_")
    .trim()
    .slice(0, 140);
  return cleaned || fallback;
}

function parseMedia(value: unknown, kind: OpenverseKind): OpenverseMedia | undefined {
  const item = record(value);
  const url = safeUrl(item.url);
  const pageUrl = safeUrl(item.foreign_landing_url);
  const id = typeof item.id === "string" ? item.id : "";
  if (!url || !pageUrl || !id) return;
  const title = plainText(item.title) || "Untitled";
  const creator = plainText(item.creator) || "Unknown creator";
  const license = formatLicense(
    typeof item.license === "string" ? item.license : "",
    typeof item.license_version === "string" ? item.license_version : undefined,
  );
  const licenseUrl = safeUrl(item.license_url);
  const thumbnailUrl = safeUrl(item.thumbnail);
  const filetype =
    typeof item.filetype === "string" ? item.filetype.toLowerCase() : "";
  // GIF tab: only keep real GIFs, even if the server-side filter is ignored.
  if (kind === "gif" && filetype !== "gif" && !url.toLowerCase().endsWith(".gif"))
    return;
  return {
    id: `openverse-${kind}-${id}`,
    kind,
    title,
    creator,
    license,
    ...(licenseUrl ? { licenseUrl } : {}),
    pageUrl,
    url,
    ...(thumbnailUrl ? { thumbnailUrl } : {}),
    width: number(item.width),
    height: number(item.height),
    // Openverse audio duration is in milliseconds.
    duration:
      kind === "audio" ? Math.max(0, number(item.duration) / 1000) : 0,
    filetype,
    filesize: number(item.filesize),
    credit: {
      provider: "openverse",
      id: `openverse-${id}`,
      title,
      creator,
      pageUrl,
      license,
      ...(licenseUrl ? { licenseUrl } : {}),
    },
  };
}

async function fetchPage(
  endpoint: "images" | "audio",
  params: Record<string, string>,
  signal: AbortSignal,
): Promise<RecordValue> {
  const url = new URL(`${API_BASE}/${endpoint}/`);
  url.search = new URLSearchParams(params).toString();
  const response = await fetch(url, {
    signal,
    credentials: "omit",
    referrerPolicy: "no-referrer",
  });
  const data = record(await response.json().catch(() => undefined));
  if (typeof data.detail === "string" && /throttl/i.test(data.detail))
    throw throttleError(data.detail);
  if (!response.ok)
    throw new Error(
      `Openverse search is unavailable (${response.status}). Try again.`,
    );
  if (typeof data.detail === "string") throw new Error(data.detail);
  return data;
}

/** Search Openverse (free, no key, Creative Commons only). GIFs are images with extension=gif. */
export async function searchOpenverse(
  kind: OpenverseKind,
  query: string,
  signal: AbortSignal,
  page = 1,
): Promise<OpenversePage> {
  const term = query.trim().slice(0, 200) || "nature";
  const endpoint = kind === "audio" ? "audio" : "images";
  const params: Record<string, string> = {
    q: term,
    page_size: String(PAGE_SIZE),
    page: String(Math.max(1, Math.floor(page))),
  };
  if (kind === "gif") params.extension = "gif";
  const data = await fetchPage(endpoint, params, signal);
  const results = Array.isArray(data.results) ? data.results : [];
  return {
    items: results
      .map((value) => parseMedia(value, kind))
      .filter((item): item is OpenverseMedia => Boolean(item)),
    page: number(data.page) || 1,
    pageCount: number(data.page_count),
    resultCount: number(data.result_count),
  };
}

/** Downloads are bounded and abortable. Never import a remote HTML/error payload. */
export async function downloadOpenverseMedia(
  item: OpenverseMedia,
  signal: AbortSignal,
  onProgress: (bytes: number, total?: number) => void,
): Promise<File> {
  if (!safeUrl(item.url)) throw new Error("This media source is unavailable.");
  const response = await fetch(item.url, {
    signal,
    credentials: "omit",
    referrerPolicy: "no-referrer",
  });
  if (!response.ok)
    throw new Error(`Could not download media (${response.status}). Try again.`);
  const mime = response.headers.get("Content-Type")?.split(";")[0].trim() ?? "";
  const isImage = item.kind !== "audio";
  // A missing Content-Type is allowed (some CDNs omit it); a wrong one is not.
  if (mime && isImage && !mime.startsWith("image/"))
    throw new Error("The media source did not return an image.");
  if (
    mime &&
    !isImage &&
    !mime.startsWith("audio/") &&
    mime !== "application/octet-stream"
  )
    throw new Error("The media source did not return audio.");
  const total = Number(response.headers.get("Content-Length")) || undefined;
  if (total && total > MAX_DOWNLOAD_BYTES) {
    await response.body?.cancel();
    throw new Error(
      "This file exceeds the 200 MB download limit. Choose another one.",
    );
  }
  const reader = response.body?.getReader();
  if (!reader) throw new Error("The media download could not start. Try again.");
  const parts: ArrayBuffer[] = [];
  let received = 0;
  try {
    while (true) {
      signal.throwIfAborted();
      const { done, value } = await reader.read();
      if (done) break;
      received += value.byteLength;
      if (received > MAX_DOWNLOAD_BYTES) {
        await reader.cancel();
        throw new Error(
          "This file exceeds the 200 MB download limit. Choose another one.",
        );
      }
      parts.push(new Uint8Array(value).buffer);
      onProgress(received, total);
    }
    signal.throwIfAborted();
  } finally {
    reader.releaseLock();
  }
  if (!received) throw new Error("The media download was empty. Try again.");
  const extension =
    item.kind === "gif"
      ? "gif"
      : item.kind === "audio"
        ? item.filetype === "mp3"
          ? "mp3"
          : item.filetype === "wav"
            ? "wav"
            : item.filetype === "ogg"
              ? "ogg"
              : "mp3"
        : item.filetype === "png"
          ? "png"
          : item.filetype === "webp"
            ? "webp"
            : "jpg";
  const type = isImage
    ? extension === "gif"
      ? "image/gif"
      : extension === "png"
        ? "image/png"
        : extension === "webp"
          ? "image/webp"
          : "image/jpeg"
    : extension === "wav"
      ? "audio/wav"
      : extension === "ogg"
        ? "audio/ogg"
        : "audio/mpeg";
  return new File(parts, `${safeBasename(item.title, item.id)}.${extension}`, {
    type,
  });
}
