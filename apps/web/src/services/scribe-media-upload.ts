// Background upload of local media blobs to Scribe.
//
// The timeline snapshot (SCRIBE_DIRTY) is sent independently of this queue:
// a pending or failed media upload never delays or blocks the project save.
// The local blob stays the source of truth for editing and preview; the
// Scribe copy is only a backup.

export interface ScribeMediaUploadItem {
  id: string;
  name: string;
  blob: Blob;
}

export type ScribeMediaUploadSender = (item: ScribeMediaUploadItem) => void;

/** Delay before retrying a media upload that Scribe reported as failed. */
export const SCRIBE_MEDIA_RETRY_DELAY_MS = 5000;

export class ScribeMediaUploadQueue {
  private readonly send: ScribeMediaUploadSender;
  private readonly requestFlush: () => void;
  private readonly retryDelayMs: number;
  private sent = new Set<string>();
  private saved = new Set<string>();
  private coolingDown = new Set<string>();
  private retryTimer: ReturnType<typeof setTimeout> | undefined;

  constructor(send: ScribeMediaUploadSender, requestFlush: () => void, retryDelayMs = SCRIBE_MEDIA_RETRY_DELAY_MS) {
    this.send = send;
    this.requestFlush = requestFlush;
    this.retryDelayMs = retryDelayMs;
  }

  /** Send every item that has not been sent, saved, or failed recently. */
  flush(items: readonly ScribeMediaUploadItem[]): void {
    for (const item of items) {
      if (this.sent.has(item.id) || this.saved.has(item.id) || this.coolingDown.has(item.id)) continue;
      this.sent.add(item.id);
      this.send(item);
    }
  }

  /** Scribe stored the media: it is never sent again. */
  markSaved(mediaId: string): void {
    this.sent.delete(mediaId);
    this.saved.add(mediaId);
    this.coolingDown.delete(mediaId);
  }

  /** Scribe failed the upload: retry it once the delay elapses. */
  markError(mediaId: string): void {
    this.sent.delete(mediaId);
    this.coolingDown.add(mediaId);
    this.clearRetryTimer();
    this.retryTimer = setTimeout(() => {
      this.retryTimer = undefined;
      this.coolingDown.clear();
      this.requestFlush();
    }, this.retryDelayMs);
  }

  /** Drop all state (project load / unload). */
  reset(): void {
    this.sent.clear();
    this.saved.clear();
    this.coolingDown.clear();
    this.clearRetryTimer();
  }

  /** Clear the pending retry timer (unmount). */
  dispose(): void {
    this.clearRetryTimer();
  }

  private clearRetryTimer(): void {
    if (this.retryTimer !== undefined) {
      clearTimeout(this.retryTimer);
      this.retryTimer = undefined;
    }
  }
}
