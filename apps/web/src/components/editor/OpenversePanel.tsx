import { useCallback, useEffect, useRef, useState } from "react";
import {
  Alert,
  AlertDescription,
  Button,
  Input,
} from "@openreel/ui";
import {
  Search,
  Play,
  Pause,
  X,
  ExternalLink,
  Copy,
  Music2,
  Image as ImageIcon,
} from "lucide-react";
import { useProjectStore } from "../../stores/project-store";
import { useUIStore } from "../../stores/ui-store";
import { useTimelineStore } from "../../stores/timeline-store";
import {
  downloadOpenverseMedia,
  searchOpenverse,
  type OpenverseKind,
  type OpenverseMedia,
} from "../../services/openverse";
import { stockCreditText } from "../../services/stock-footage";
import { useT } from "@openreel/i18n/react";
import { beginPointerDrop } from "./pointer-drop";
import { consumeSuppressPointerDragClick } from "./media-pointer-drag";

const DEFAULT_QUERY: Record<OpenverseKind, string> = {
  image: "nature",
  audio: "music",
  gif: "funny",
};

function formatDuration(seconds: number): string {
  const total = Math.max(0, Math.round(seconds));
  return `${Math.floor(total / 60)}:${String(total % 60).padStart(2, "0")}`;
}

function formatSize(bytes: number): string {
  if (!bytes) return "";
  const units = ["KB", "MB", "GB"];
  let value = bytes / 1024;
  let unit = 0;
  while (value >= 1024 && unit < units.length - 1) {
    value /= 1024;
    unit += 1;
  }
  return `${value >= 100 ? Math.round(value) : value.toFixed(1)} ${units[unit]}`;
}

function AudioPreview({
  item,
  onClose,
}: {
  item: OpenverseMedia;
  onClose: () => void;
}) {
  const t = useT();
  const audio = useRef<HTMLAudioElement>(null);
  const [playing, setPlaying] = useState(false);
  const [error, setError] = useState("");
  useEffect(() => {
    const element = audio.current;
    return () => {
      element?.pause();
    };
  }, []);
  return (
    <div className="flex items-center gap-2 rounded-md bg-bg-2 p-2">
      <audio
        ref={audio}
        src={item.url}
        crossOrigin="anonymous"
        preload="metadata"
        className="hidden"
        onPlay={() => setPlaying(true)}
        onPause={() => setPlaying(false)}
        onEnded={() => setPlaying(false)}
        onError={() => setError(t("Preview could not load. Close it and try again."))}
      />
      <Button
        variant="ghost"
        size="icon-xs"
        aria-label={playing ? t("Pause") : t("Play")}
        disabled={Boolean(error)}
        onClick={() => {
          const element = audio.current;
          if (!element) return;
          if (playing) element.pause();
          else
            void element
              .play()
              .catch(() =>
                setError(t("Preview could not play. Close it and try again.")),
              );
        }}
      >
        {playing ? <Pause /> : <Play />}
      </Button>
      <div className="min-w-0 flex-1">
        <strong className="block truncate text-[12px]">{item.title}</strong>
        <small className="text-[11px] text-fg-muted">
          {item.creator} · {formatDuration(item.duration)} · {item.license}
        </small>
      </div>
      {error && <span className="text-[11px] text-red-500">{error}</span>}
      <Button variant="ghost" size="icon-xs" aria-label={t("Close preview")} onClick={onClose}>
        <X />
      </Button>
    </div>
  );
}

export function OpenversePanel({ kind }: { kind: OpenverseKind }) {
  const t = useT();
  const [query, setQuery] = useState("");
  const [results, setResults] = useState<OpenverseMedia[]>([]);
  const [page, setPage] = useState(1);
  const [pageCount, setPageCount] = useState(0);
  const [resultCount, setResultCount] = useState(0);
  const searchedQuery = useRef(DEFAULT_QUERY[kind]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const [status, setStatus] = useState("");
  const [importing, setImporting] = useState<string | null>(null);
  const [preview, setPreview] = useState<string | null>(null);
  const searchRequest = useRef<AbortController | null>(null);
  const importRequest = useRef<AbortController | null>(null);
  const exporting = useUIStore((state) => state.exportState.isExporting);
  const lockedReason = useTimelineStore((state) => state.playbackLockedReason);
  const isAudio = kind === "audio";
  const previewItem = results.find((item) => item.id === preview) ?? null;

  const runSearch = useCallback(
    async (term: string, nextPage = 1, append = false) => {
      searchRequest.current?.abort();
      const request = new AbortController();
      searchRequest.current = request;
      searchedQuery.current = term;
      setLoading(true);
      setError("");
      if (!append) {
        setResults([]);
        setPage(1);
        setPageCount(0);
        setResultCount(0);
        setPreview(null);
      }
      try {
        const result = await searchOpenverse(kind, term, request.signal, nextPage);
        if (searchRequest.current !== request || request.signal.aborted) return;
        setResults((previous) =>
          append
            ? [
                ...previous,
                ...result.items.filter(
                  (item) => !previous.some((old) => old.id === item.id),
                ),
              ]
            : result.items,
        );
        setPage(result.page);
        setPageCount(result.pageCount);
        setResultCount(result.resultCount);
      } catch (cause) {
        if (searchRequest.current === request && !request.signal.aborted)
          setError(
            cause instanceof Error
              ? cause.message
              : "Could not search the stock bank. Try again.",
          );
      } finally {
        if (searchRequest.current === request) setLoading(false);
      }
    },
    [kind],
  );

  const cancelImport = useCallback((message = "Import cancelled.") => {
    importRequest.current?.abort();
    importRequest.current = null;
    setImporting(null);
    setStatus(message);
  }, []);

  useEffect(() => {
    void runSearch(DEFAULT_QUERY[kind]);
    const projectSubscription = useProjectStore.subscribe((next, previous) => {
      if (
        next.project.id !== previous.project.id ||
        next.actionExecutor !== previous.actionExecutor
      )
        cancelImport("");
    });
    const exportSubscription = useUIStore.subscribe((state) => {
      if (state.exportState.isExporting && importRequest.current)
        cancelImport("Import cancelled while export is running.");
    });
    const lockSubscription = useTimelineStore.subscribe((state) => {
      if (state.playbackLockedReason && importRequest.current)
        cancelImport("Import cancelled while the editor is busy.");
    });
    return () => {
      searchRequest.current?.abort();
      searchRequest.current = null;
      importRequest.current?.abort();
      importRequest.current = null;
      projectSubscription();
      exportSubscription();
      lockSubscription();
    };
  }, [runSearch, cancelImport, kind]);

  // Drag a stock tile to the timeline: the file is downloaded and imported
  // at drop time, then placed where it lands. Pointer drag: HTML5 dragover
  // never fires in the WebView2 frame.
  const handlePointerDragStart = useCallback(
    (event: React.PointerEvent, item: OpenverseMedia) => {
      if (event.button !== 0) return;
      beginPointerDrop(
        { kind: "stock", stock: { source: "openverse", item } },
        event.clientX,
        event.clientY,
        event.pointerId,
      );
    },
    [],
  );

  const importMedia = async (item: OpenverseMedia) => {
    if (
      importRequest.current ||
      useUIStore.getState().exportState.isExporting ||
      useTimelineStore.getState().playbackLockedReason
    )
      return;
    const owner = useProjectStore.getState();
    const request = new AbortController();
    importRequest.current = request;
    const owns = () =>
      importRequest.current === request &&
      !request.signal.aborted &&
      useProjectStore.getState().project.id === owner.project.id &&
      useProjectStore.getState().actionExecutor === owner.actionExecutor &&
      !useUIStore.getState().exportState.isExporting &&
      !useTimelineStore.getState().playbackLockedReason;
    setImporting(item.id);
    setError("");
    setStatus("Preparing media…");
    try {
      const expectedType = item.kind === "audio" ? "audio" : "image";
      const existing = owner.project.mediaLibrary.items.find(
        (media) =>
          media.metadata.stockSource?.id === item.id &&
          media.type === expectedType &&
          !media.isPlaceholder &&
          !media.isPending,
      );
      let mediaId = existing?.id;
      if (!mediaId) {
        const file = await downloadOpenverseMedia(item, request.signal, () => {});
        if (!owns()) return;
        setStatus("Importing media…");
        const result = await owner.importMedia(
          file,
          (stage) => {
            if (owns()) setStatus(stage);
          },
          { stockSource: item.credit },
          { signal: request.signal, isCurrent: owns },
        );
        if (!owns()) return;
        if (!result.success || !result.actionId)
          throw new Error(
            result.error?.message || "Could not import media. Try again.",
          );
        mediaId = result.actionId;
      }
      if (!owns()) return;
      const placement = await useProjectStore
        .getState()
        .addClipToNewTrack(mediaId);
      if (!owns()) return;
      if (!placement.success)
        throw new Error(
          placement.error?.message ||
            "The media is in Project media. Add it to the timeline when the editor is ready.",
        );
      setStatus(`Added ${item.title} to the timeline.`);
    } catch (cause) {
      if (owns())
        setError(
          cause instanceof Error
            ? cause.message
            : "Could not import media. Try again.",
        );
    } finally {
      if (importRequest.current === request) {
        importRequest.current = null;
        setImporting(null);
      }
    }
  };

  return (
    <div
      className="stock-bank-panel flex min-h-0 flex-1 flex-col gap-3 overflow-auto px-2.5 pb-3"
      data-testid={`openverse-panel-${kind}`}
    >
      <form
        className="flex"
        onSubmit={(event) => {
          event.preventDefault();
          void runSearch(query);
        }}
      >
        <div className="workspace-search min-w-0 flex-1">
          <Search />
          <Input
            aria-label={t("Search stock media")}
            placeholder={t("Search free images, sounds and GIFs")}
            value={query}
            onChange={(event) => setQuery(event.target.value)}
          />
        </div>
      </form>
      <p className="text-[11px] text-fg-muted">
        {t("Free images and sounds from Openverse (Creative Commons). Check each item’s licence and credits.")}
      </p>
      {error && (
        <Alert variant="destructive">
          <AlertDescription>{error}</AlertDescription>
          <Button
            variant="ghost"
            size="sm"
            onClick={() => void runSearch(searchedQuery.current)}
          >
            {t("Retry search")}
          </Button>
        </Alert>
      )}
      {status && (
        <p role="status" className="text-[11px] text-fg-2">
          {status}
        </p>
      )}
      {importing && (
        <div className="flex items-center gap-2">
          <Button size="sm" variant="secondary" onClick={() => cancelImport()}>
            {t("Cancel import")}
          </Button>
        </div>
      )}
      {previewItem && isAudio && (
        <AudioPreview item={previewItem} onClose={() => setPreview(null)} />
      )}
      {previewItem && !isAudio && (
        <div>
          <div className="relative">
            <img
              src={previewItem.thumbnailUrl ?? previewItem.url}
              alt={previewItem.title}
              className="max-h-[220px] w-full rounded-md object-contain bg-bg-0"
            />
            <Button
              variant="ghost"
              size="icon-xs"
              aria-label={t("Close preview")}
              className="absolute right-1 top-1 bg-bg-1/80"
              onClick={() => setPreview(null)}
            >
              <X />
            </Button>
          </div>
          <p className="mt-1 truncate text-[11px] text-fg-muted">
            {previewItem.title} · {previewItem.creator} · {previewItem.license}
          </p>
        </div>
      )}
      <div
        className="workspace-footage-grid"
        aria-busy={loading}
        aria-label={t("Stock results")}
      >
        {results.map((item) => (
          <article
            key={item.id}
            className="workspace-footage-card"
            onPointerDown={(event) => handlePointerDragStart(event, item)}
          >
            <Button
              variant="ghost"
              className="workspace-footage-poster"
              aria-label={t("Preview {title}", { title: item.title })}
              onClick={() => { if (consumeSuppressPointerDragClick()) return; setPreview(item.id); }}
            >
              {isAudio ? (
                <span className="flex aspect-video items-center justify-center bg-bg-0 text-fg-3">
                  <Music2 size={28} aria-hidden="true" />
                </span>
              ) : item.thumbnailUrl ? (
                <img
                  crossOrigin="anonymous"
                  src={item.thumbnailUrl}
                  alt={item.title}
                  loading="lazy"
                />
              ) : (
                <span className="flex aspect-video items-center justify-center bg-bg-0 text-fg-3">
                  <ImageIcon size={28} aria-hidden="true" />
                </span>
              )}
              {isAudio ? (
                <span className="workspace-footage-duration">
                  {formatDuration(item.duration)}
                </span>
              ) : kind === "gif" ? (
                <span className="workspace-footage-duration">GIF</span>
              ) : item.width && item.height ? (
                <span className="workspace-footage-duration">
                  {item.width}×{item.height}
                </span>
              ) : null}
            </Button>
            <div className="workspace-footage-meta">
              <strong title={item.title}>{item.title}</strong>
              <small
                className="workspace-footage-creator"
                title={t("By {creator}", { creator: item.creator })}
              >
                {item.creator}
              </small>
              <small>
                {item.license}
                {item.filesize ? ` · ${formatSize(item.filesize)}` : ""}
              </small>
            </div>
            <div className="workspace-footage-actions">
              <Button
                size="sm"
                variant="secondary"
                disabled={
                  Boolean(importing) || exporting || Boolean(lockedReason)
                }
                title={
                  exporting
                    ? t("Wait for export to finish")
                    : lockedReason || undefined
                }
                onClick={() => void importMedia(item)}
                aria-label={t("Add {title}", { title: item.title })}
              >
                {importing === item.id ? t("Adding…") : t("Add")}
              </Button>
              <Button
                size="icon-sm"
                variant="secondary"
                asChild
                title={t("Source & licence")}
              >
                <a
                  href={item.pageUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  aria-label={t("Source & licence for {title}", { title: item.title })}
                >
                  <ExternalLink size={13} />
                </a>
              </Button>
              <Button
                size="icon-sm"
                variant="secondary"
                title={t("Copy credits")}
                aria-label={t("Copy credits for {title}", { title: item.title })}
                onClick={() => {
                  void navigator.clipboard
                    .writeText(stockCreditText(item.credit))
                    .then(
                      () => setStatus("Credits copied."),
                      () =>
                        setError(
                          t(
                            "Could not copy credits. Open Source & licence to view them.",
                          ),
                        ),
                    );
                }}
              >
                <Copy size={13} />
              </Button>
            </div>
          </article>
        ))}
      </div>
      {loading && (
        <p role="status" className="text-[11px] text-fg-muted">
          {t("Searching…")}
        </p>
      )}
      {!loading && !error && !results.length && (
        <p className="text-[11px] text-fg-muted">
          {t("No results found. Try another search.")}
        </p>
      )}
      {resultCount > 0 && (
        <p className="text-[11px] text-fg-muted">
          {t("{count} results", { count: String(resultCount) })}
        </p>
      )}
      {page < pageCount && (
        <Button
          variant="secondary"
          size="sm"
          disabled={loading}
          onClick={() => void runSearch(searchedQuery.current, page + 1, true)}
        >
          {t("Load more")}
        </Button>
      )}
    </div>
  );
}
