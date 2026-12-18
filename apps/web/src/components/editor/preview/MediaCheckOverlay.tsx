import { useEffect, useState } from "react";
import { X } from "lucide-react";
import type { MediaItem } from "@openreel/core";
import { useT } from "@openreel/i18n/react";

/** Blob -> object URL, revoked on change/unmount (same pattern as the source monitor). */
function useBlobUrl(blob: Blob | null | undefined): string | null {
  const [url, setUrl] = useState<string | null>(null);
  useEffect(() => {
    if (!blob) {
      setUrl(null);
      return;
    }
    const next = URL.createObjectURL(blob);
    setUrl(next);
    return () => URL.revokeObjectURL(next);
  }, [blob]);
  return url;
}

/**
 * Temporary "check this media" view shown big in the Program preview.
 *
 * It is NOT a source monitor: no tabs, no In/Out marks, no insert/overwrite.
 * The user opened a media tile (double-click / Enter) to check it before
 * adding it to the timeline. The preview otherwise always shows the
 * timeline frame under the playhead — any playhead move or playback start
 * clears this view (see the media-check store).
 */
export function MediaCheckOverlay({
  media,
  onClose,
}: {
  media: MediaItem;
  onClose: () => void;
}) {
  const t = useT();
  const url = useBlobUrl(media.blob ?? null);

  return (
    <div
      data-testid="media-check-overlay"
      role="dialog"
      aria-label={t("Preview media")}
      className="absolute inset-0 z-30 flex flex-col bg-stage-bg"
    >
      <div className="flex items-center gap-2 px-3 py-2">
        <span className="min-w-0 flex-1 truncate text-[13px] font-medium text-fg">
          {media.name}
        </span>
        <button
          type="button"
          aria-label={t("Close preview")}
          onClick={onClose}
          className="inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-[7px] text-fg-muted hover:bg-bg-2 hover:text-fg focus-visible:ring-2 focus-visible:ring-ring"
        >
          <X size={15} />
        </button>
      </div>

      <div className="flex min-h-0 flex-1 items-center justify-center px-3 pb-1">
        {media.type === "video" && url ? (
          <video
            key={url}
            src={url}
            controls
            autoPlay
            playsInline
            data-testid="media-check-video"
            className="h-full max-h-full w-full object-contain"
          />
        ) : media.type === "image" && url ? (
          <img
            src={url}
            alt={media.name}
            data-testid="media-check-image"
            className="max-h-full max-w-full object-contain"
          />
        ) : media.type === "audio" ? (
          <div className="flex w-full max-w-md flex-col items-center gap-3">
            <span className="text-[13px] text-fg-2">{media.name}</span>
            {url ? (
              <audio
                src={url}
                controls
                autoPlay
                data-testid="media-check-audio"
                className="w-full"
              />
            ) : (
              <span className="text-[12px] text-fg-muted">
                {t("No audio to preview")}
              </span>
            )}
          </div>
        ) : (
          <span className="text-[13px] text-fg-muted">
            {t("No preview available for this media")}
          </span>
        )}
      </div>

      <div className="px-3 pb-2 text-center text-[11px] text-fg-muted">
        {t("Move the playhead or press play to return to the timeline")}
      </div>
    </div>
  );
}
