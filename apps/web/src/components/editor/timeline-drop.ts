import type { OpenverseMedia } from "../../services/openverse";
import { downloadOpenverseMedia } from "../../services/openverse";
import type { StockFootage } from "../../services/stock-footage";
import { downloadStockFootage } from "../../services/stock-footage";
import type { OpenReelBrowserEntry } from "../../types/global";
import { importBrowserEntry } from "../../services/media-browser";
import { useProjectStore } from "../../stores/project-store";
import { useUIStore } from "../../stores/ui-store";

/** MIME shared by every drag payload the timeline accepts. */
export const TIMELINE_DROP_MIME = "application/json";

export type StockDropItem =
  | { source: "openverse"; item: OpenverseMedia }
  | { source: "footage"; item: StockFootage };

export type TimelineDropPayload =
  | {
      mediaId: string;
      sourceMonitor?: boolean;
      component?: "video" | "audio" | "both";
    }
  | { sequenceId: string }
  | { stock: StockDropItem }
  | { browserEntry: OpenReelBrowserEntry };

/** Stock tile drag: the item is downloaded and imported at drop time. */
export function writeStockDrop(dt: DataTransfer, stock: StockDropItem): void {
  dt.setData(TIMELINE_DROP_MIME, JSON.stringify({ stock }));
  dt.effectAllowed = "copy";
}

/** Disk browser entry drag: the file is imported at drop time. */
export function writeBrowserEntryDrop(
  dt: DataTransfer,
  entry: OpenReelBrowserEntry,
): void {
  dt.setData(TIMELINE_DROP_MIME, JSON.stringify({ browserEntry: entry }));
  dt.effectAllowed = "copy";
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === "object";
}

/** Parse a timeline drop payload; null when the payload is absent or unknown. */
export function readTimelineDrop(
  dt: DataTransfer,
): TimelineDropPayload | null {
  let raw = "";
  try {
    raw = dt.getData(TIMELINE_DROP_MIME);
  } catch {
    return null;
  }
  if (!raw) return null;
  let data: unknown;
  try {
    data = JSON.parse(raw);
  } catch {
    return null;
  }
  if (!isRecord(data)) return null;
  if (isRecord(data.stock)) {
    const stock = data.stock;
    if (
      (stock.source === "openverse" || stock.source === "footage") &&
      isRecord(stock.item) &&
      typeof stock.item.id === "string"
    ) {
      return { stock: stock as unknown as StockDropItem };
    }
    return null;
  }
  if (isRecord(data.browserEntry)) {
    const entry = data.browserEntry;
    if (
      typeof entry.path === "string" &&
      typeof entry.kind === "string" &&
      entry.kind !== "dir"
    ) {
      return {
        browserEntry: data.browserEntry as unknown as OpenReelBrowserEntry,
      };
    }
    return null;
  }
  if (typeof data.sequenceId === "string" && data.sequenceId.trim()) {
    return { sequenceId: data.sequenceId };
  }
  if (typeof data.mediaId === "string" && data.mediaId.trim()) {
    const component =
      data.component === "video" || data.component === "audio"
        ? data.component
        : "both";
    return {
      mediaId: data.mediaId,
      ...(data.sourceMonitor === true ? { sourceMonitor: true as const } : {}),
      ...(data.sourceMonitor === true ? { component } : {}),
    };
  }
  return null;
}

/**
 * Read the dragged media from the drag store. The store is written at
 * dragstart and cleared at dragend, so it still carries the media id
 * when the DataTransfer payload did not survive the native drag session.
 */
export function readDropFromDragStore(): TimelineDropPayload | null {
  const dragData = useUIStore.getState().dragData;
  const mediaId = dragData?.mediaId;
  if (typeof mediaId === "string" && mediaId.trim()) return { mediaId };
  return null;
}

function expectedStockType(stock: StockDropItem): "video" | "image" | "audio" {
  if (stock.source === "footage") return "video";
  return stock.item.kind === "audio" ? "audio" : "image";
}

function stockCreditId(stock: StockDropItem): string {
  return stock.item.credit.id;
}

/**
 * Return the library id of a stock item, downloading and importing it first
 * when it is not there yet. The credit id identifies an already imported
 * item, so a dropped stock clip is never downloaded twice.
 */
export async function importStockForDrop(
  stock: StockDropItem,
  options?: { signal?: AbortSignal },
): Promise<string | null> {
  const signal = options?.signal ?? new AbortController().signal;
  const owner = useProjectStore.getState();
  const expectedType = expectedStockType(stock);
  const existing = owner.project.mediaLibrary.items.find(
    (media) =>
      media.metadata.stockSource?.id === stockCreditId(stock) &&
      media.type === expectedType &&
      !media.isPlaceholder &&
      !media.isPending,
  );
  if (existing) return existing.id;
  let file: File;
  try {
    file =
      stock.source === "openverse"
        ? await downloadOpenverseMedia(stock.item, signal, () => {})
        : await downloadStockFootage(stock.item, signal, () => {});
  } catch {
    return null;
  }
  try {
    const result = await useProjectStore
      .getState()
      .importMedia(file, undefined, { stockSource: stock.item.credit }, { signal });
    return result.success && result.actionId ? result.actionId : null;
  } catch {
    return null;
  }
}

/** Import one disk browser entry and return its new media id, if any. */
export async function importBrowserEntryForDrop(
  entry: OpenReelBrowserEntry,
): Promise<string | null> {
  try {
    const ids = await importBrowserEntry(entry);
    return Array.isArray(ids) && ids.length > 0 ? ids[0] : null;
  } catch {
    return null;
  }
}

/**
 * Resolve a drop payload to a library media id. A media payload already
 * carries its id; stock and browser payloads are imported first. A sequence
 * payload has no media id.
 */
export async function mediaIdForTimelineDrop(
  payload: TimelineDropPayload,
): Promise<string | null> {
  if ("stock" in payload) return importStockForDrop(payload.stock);
  if ("browserEntry" in payload) {
    return importBrowserEntryForDrop(payload.browserEntry);
  }
  if ("mediaId" in payload) return payload.mediaId;
  return null;
}
