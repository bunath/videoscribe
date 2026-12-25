import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ScribeMediaUploadQueue, type ScribeMediaUploadItem } from "./scribe-media-upload";

function item(id: string): ScribeMediaUploadItem {
  return { id, name: `${id}.mp4`, blob: new Blob(["bytes"], { type: "video/mp4" }) };
}

describe("ScribeMediaUploadQueue", () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it("sends each pending item once; a second flush sends nothing", () => {
    const send = vi.fn();
    const queue = new ScribeMediaUploadQueue(send, vi.fn());
    const a = item("a");
    const b = item("b");
    queue.flush([a, b]);
    expect(send).toHaveBeenCalledTimes(2);
    expect(send).toHaveBeenCalledWith(a);
    expect(send).toHaveBeenCalledWith(b);
    queue.flush([a, b]);
    expect(send).toHaveBeenCalledTimes(2);
  });

  it("never re-sends a saved item", () => {
    const send = vi.fn();
    const queue = new ScribeMediaUploadQueue(send, vi.fn());
    const a = item("a");
    queue.flush([a]);
    expect(send).toHaveBeenCalledTimes(1);
    queue.markSaved("a");
    queue.flush([a]);
    expect(send).toHaveBeenCalledTimes(1);
  });

  it("retries a failed upload after the delay, not immediately", () => {
    const send = vi.fn();
    const requestFlush = vi.fn();
    const queue = new ScribeMediaUploadQueue(send, requestFlush, 5000);
    const a = item("a");
    queue.flush([a]);
    expect(send).toHaveBeenCalledTimes(1);
    queue.markError("a");
    queue.flush([a]);
    expect(send).toHaveBeenCalledTimes(1);
    expect(requestFlush).not.toHaveBeenCalled();
    vi.advanceTimersByTime(4999);
    expect(requestFlush).not.toHaveBeenCalled();
    vi.advanceTimersByTime(1);
    expect(requestFlush).toHaveBeenCalledTimes(1);
  });

  it("re-sends the failed item on the retry flush", () => {
    const send = vi.fn();
    const requestFlush = vi.fn();
    const queue = new ScribeMediaUploadQueue(send, requestFlush, 100);
    const a = item("a");
    queue.flush([a]);
    expect(send).toHaveBeenCalledTimes(1);
    queue.markError("a");
    vi.advanceTimersByTime(100);
    expect(requestFlush).toHaveBeenCalledTimes(1);
    queue.flush([a]);
    expect(send).toHaveBeenCalledTimes(2);
    expect(send).toHaveBeenNthCalledWith(2, a);
  });

  it("retries every failed item after the delay", () => {
    const send = vi.fn();
    const requestFlush = vi.fn();
    const queue = new ScribeMediaUploadQueue(send, requestFlush, 100);
    const a = item("a");
    const b = item("b");
    queue.flush([a, b]);
    expect(send).toHaveBeenCalledTimes(2);
    queue.markError("a");
    queue.markError("b");
    queue.flush([a, b]);
    expect(send).toHaveBeenCalledTimes(2);
    vi.advanceTimersByTime(100);
    expect(requestFlush).toHaveBeenCalledTimes(1);
    queue.flush([a, b]);
    expect(send).toHaveBeenCalledTimes(4);
  });

  it("reset clears sent and saved state", () => {
    const send = vi.fn();
    const queue = new ScribeMediaUploadQueue(send, vi.fn());
    const a = item("a");
    queue.flush([a]);
    queue.markSaved("a");
    queue.reset();
    queue.flush([a]);
    expect(send).toHaveBeenCalledTimes(2);
  });

  it("dispose cancels a pending retry", () => {
    const send = vi.fn();
    const requestFlush = vi.fn();
    const queue = new ScribeMediaUploadQueue(send, requestFlush, 100);
    const a = item("a");
    queue.flush([a]);
    queue.markError("a");
    queue.dispose();
    vi.advanceTimersByTime(1000);
    expect(requestFlush).not.toHaveBeenCalled();
    expect(send).toHaveBeenCalledTimes(1);
  });
});
