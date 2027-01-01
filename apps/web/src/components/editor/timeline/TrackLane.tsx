import { useTimelineToolGesture } from "./useTimelineToolGesture";
import { TimelineToolGhost } from "./TimelineToolGhost";
import React, { useRef, useCallback, useEffect, useState, useMemo } from "react";
import type {
  Clip,
  GraphicInstance,
  PlacementMediaType,
  Track,
  TextClip,
  ShapeClip,
  SVGClip,
  StickerClip,
} from "@openreel/core";
import {
  getMediaItemCapabilities,
  resolveTimelinePlacement,
} from "@openreel/core";
import { ClipComponent } from "./ClipComponent";
import { getVisibleClips } from "./visible-clips";
import { computeLaneInfos, type ClipLaneInfo } from "./clip-lane-info";
import { TextClipComponent } from "./TextClipComponent";
import { ShapeClipComponent } from "./ShapeClipComponent";
import { GraphicClipComponent } from "./GraphicClipComponent";
import { KeyframeTrack } from "./KeyframeTrack";
import { TransitionHandle } from "./TransitionHandle";
import { AdjustmentLayerTimelineItem } from "./AdjustmentLayerTimelineItem";
import { resolveTransitionHandles } from "./transition-handles";
import { calculateSnap } from "./utils";
import { useTimelineStore } from "../../../stores/timeline-store";
import { useUIStore } from "../../../stores/ui-store";
import { useEditorWorkspaceStore } from "../../../stores/editor-workspace-store";
import { useEditPointStore } from "../../../stores/edit-point-store";
import { selectGapAt } from "../../../services/edit-point-commands";
import { useProjectStore } from "../../../stores/project-store";
import { toast } from "../../../stores/notification-store";
import { dropSourceRange } from "../../../services/source-monitor-commands";
import { mediaDisplayDuration } from "@openreel/core";
import { phoneTrackLayout } from "../mobile/mobile-timeline-layout";
import { placeSequenceOnTimeline } from "../../../services/sequence-commands";
import { mediaIdForTimelineDrop, readDropFromDragStore, readTimelineDrop } from "../timeline-drop";
import { POINTER_MEDIA_DROP_EVENT, type PointerMediaDropDetail } from "../media-pointer-drag";
import {
  POINTER_DROP_EVENT,
  isLanePointerDrop,
  pointerDropPreview,
  type PointerDropDetail,
  type PointerDropPayload,
} from "../pointer-drop";
import { applyPointerDrop } from "../pointer-drop-actions";
import { useT } from "@openreel/i18n/react";
import { translateNow } from "@openreel/i18n/translate";

/** Must match the Timeline, which quantises the scroll position it hands to each lane. */
export const LANE_SCROLL_BUCKET = 256;
const HANDLE_MARGIN = 48;

type GraphicClipUnion = ShapeClip | SVGClip | StickerClip;

interface TrackLaneProps {
  track: Track;
  phone?: boolean;
  audioDivider?: boolean;
  phoneTrackScale?: number;
  trackTopInset?: number;
  allTracks: Track[];
  pixelsPerSecond: number;
  selectedClipIds: string[];
  textClips: TextClip[];
  shapeClips: GraphicClipUnion[];
  /** Essential Graphics on this lane: one bar each; their member layers are not in textClips/shapeClips. */
  graphics?: Array<{ instance: GraphicInstance; anchorId: string }>;
  trackHeights: Map<string, number>;
  rowHeights?: Map<string, number>;
  timelineRef: React.RefObject<HTMLDivElement | null>;
  onSelectClip: (clipId: string, addToSelection: boolean) => void;
  onDropMedia: (trackId: string, mediaId: string, startTime: number) => void;
  onMoveClip: (
    clipId: string,
    newStartTime: number,
    targetTrackId?: string,
  ) => void | Promise<void>;
  onMoveTextClip: (
    clipId: string,
    newStartTime: number,
    targetTrackId?: string,
  ) => void | Promise<void>;
  onSnapIndicator: (time: number | null) => void;
  onTrimClip?: (
    clipId: string,
    edge: "left" | "right",
    newTime: number,
  ) => void | Promise<void>;
  onTrimTextClip: (
    clipId: string,
    edge: "left" | "right",
    newTime: number,
  ) => void | Promise<void>;
  onTrimShapeClip: (
    clipId: string,
    edge: "left" | "right",
    newTime: number,
  ) => void | Promise<void>;
  scrollX: number;
  trackHeight: number;
  onResizeTrack: (trackId: string, newHeight: number) => void;
  onKeyframeSelect?: (keyframeId: string, addToSelection: boolean) => void;
  onKeyframeMove?: (keyframeId: string, newTime: number) => void;
  onKeyframeDelete?: (keyframeId: string) => void;
  selectedKeyframeIds?: string[];
  onSelectTransition: (transitionId: string, trackId: string) => void;
  selectedTransitionId?: string | null;
  /** Façon Clipchamp : pas d'en-tête de piste — la poignée de déplacement
      vit sur le bord gauche du couloir, et le couloir est la cible du drop. */
  draggedTrackId?: string | null;
  onTrackDragStart?: (e: React.DragEvent, trackId: string) => void;
  onTrackDragOver?: (e: React.DragEvent) => void;
  onTrackDrop?: (e: React.DragEvent, targetTrackId: string) => void;
  onTrackDragEnd?: () => void;
}

export const TrackLane: React.FC<TrackLaneProps> = React.memo(function TrackLane({
  track,
  phone = false,
  audioDivider = false,
  phoneTrackScale = 1,
  trackTopInset = 0,
  allTracks,
  pixelsPerSecond,
  selectedClipIds,
  textClips,
  shapeClips,
  graphics,
  trackHeights,
  rowHeights,
  timelineRef,
  onSelectClip,
  onDropMedia,
  onMoveClip,
  onMoveTextClip,
  onSnapIndicator,
  onTrimClip,
  onTrimTextClip,
  onTrimShapeClip,
  scrollX,
  trackHeight,
  onResizeTrack,
  onKeyframeSelect,
  onKeyframeMove,
  onKeyframeDelete,
  selectedKeyframeIds = [],
  onSelectTransition,
  selectedTransitionId = null,
  draggedTrackId = null,
  onTrackDragStart,
  onTrackDragOver,
  onTrackDrop,
  onTrackDragEnd,
}) {
  const t = useT();
  const isExpanded = useTimelineStore((state) => state.expandedTracks.has(track.id));
  const viewportWidth = useTimelineStore((state) => state.viewportWidth);
  const snapSettings = useUIStore((state) => state.snapSettings);
  const [isDragOver, setIsDragOver] = useState(false);
  const [dropRejected, setDropRejected] = useState(false);
  const [dropHint, setDropHint] = useState("Drop to add clip");
  const [dropGhost, setDropGhost] = useState<{ startTime: number; duration: number } | null>(null);
  const [isTrackDragOver, setIsTrackDragOver] = useState(false);
  const [isResizing, setIsResizing] = useState(false);
  const laneRef = useRef<HTMLDivElement>(null);
  // Empty-space click selects the gap under it (Trim mode). Clips stop their
  // own mouse events, so a mousedown that reaches the lane is on empty space.
  const gapDownXRef = useRef<number | null>(null);
  const selectedGap = useEditPointStore((s) =>
    s.selection?.type === "gap" && s.selection.trackId === track.id
      ? `${s.selection.start}:${s.selection.end}`
      : "",
  );
  const handleLaneClick = (e: React.MouseEvent<HTMLDivElement>) => {
    const downX = gapDownXRef.current;
    gapDownXRef.current = null;
    if (e.button !== 0 || e.target !== e.currentTarget || downX === null) return;
    if (Math.abs(e.clientX - downX) > 3) return;
    if (useEditorWorkspaceStore.getState().timelineTool !== "select") return;
    const rect = e.currentTarget.getBoundingClientRect();
    selectGapAt(track.id, (e.clientX - rect.left) / pixelsPerSecond);
  };
  const resizeStartY = useRef<number>(0);
  const resizeStartHeight = useRef<number>(0);
  const projectAdjustmentLayers = useProjectStore((state) => state.project.adjustmentLayers);
  const adjustmentLayers = useMemo(
    () => (projectAdjustmentLayers ?? []).filter((layer) => layer.trackId === track.id),
    [projectAdjustmentLayers, track.id],
  );
  const frameRate = useProjectStore((state) => state.project.settings.frameRate);
  const mediaItems = useProjectStore((state) => state.project.mediaLibrary.items);
  const pointerDrag = useUIStore((state) => state.pointerDrag);
  const pointerDrop = useUIStore((state) => state.pointerDrop);

  const clipsWithKeyframes = useMemo(() => {
    return track.clips.filter((clip) => clip.keyframes && clip.keyframes.length > 0);
  }, [track.clips]);

  const transitionHandles = useMemo(
    () =>
      resolveTransitionHandles(track, pixelsPerSecond, (clip) =>
        getMediaItemCapabilities(
          mediaItems.find((item) => item.id === clip.mediaId),
        ).visual,
      ),
    [track, pixelsPerSecond, mediaItems],
  );

  // Shared by the HTML5 drop and the pointer drop: the snapped time for a
  // release at this x. Null when the lane has no geometry.
  const computeSnapTime = useCallback(
    (clientX: number): number | null => {
      const rect = laneRef.current?.getBoundingClientRect();
      if (!rect) return null;
      const rawTime = Math.max(0, (clientX - rect.left) / pixelsPerSecond);
      return calculateSnap(
        rawTime,
        "",
        allTracks,
        useTimelineStore.getState().playheadPosition,
        snapSettings,
        pixelsPerSecond,
      ).time;
    },
    [allTracks, pixelsPerSecond, snapSettings],
  );

  // Shared by the HTML5 dragover and the pointer drag: show where the item
  // would land at this x, or that the track rejects it. Returns true when
  // the track rejects the item.
  const updateDropIndicatorFor = useCallback(
    (
      clientX: number,
      duration: number,
      mediaType: PlacementMediaType | undefined,
      rejectLabel: string,
    ): boolean => {
      setIsDragOver(true);
      const rect = laneRef.current?.getBoundingClientRect();
      if (!rect) {
        setDropRejected(false);
        setDropHint("Drop to add clip");
        setDropGhost(null);
        return false;
      }
      // The ghost sits where the clip lands: the snapped time, same as the drop.
      const startTime =
        computeSnapTime(clientX) ?? Math.max(0, (clientX - rect.left) / pixelsPerSecond);
      const project = useProjectStore.getState().project;
      const placement = resolveTimelinePlacement(project, {
        targetTrackId: track.id,
        startTime,
        duration,
        policy: "stack-above",
        newTrackId: "placement-preview",
        mediaType,
      });
      if (!placement.ok && placement.reason === "incompatible-track") {
        setDropRejected(true);
        setDropHint(rejectLabel);
        setDropGhost({ startTime, duration });
        return true;
      }
      setDropRejected(false);
      setDropHint(
        placement.ok && placement.trackId !== track.id
          ? "Place above"
          : "Drop to add clip",
      );
      // The clip lands on the lane above when the spot is taken: no ghost here.
      setDropGhost(
        placement.ok && placement.trackId === track.id ? { startTime, duration } : null,
      );
      return false;
    },
    [pixelsPerSecond, track.id, computeSnapTime],
  );

  const updateDropIndicator = useCallback(
    (clientX: number, mediaId: string): boolean => {
      const mediaItem = mediaItems.find((item) => item.id === mediaId);
      if (!mediaItem) {
        setIsDragOver(true);
        setDropRejected(false);
        setDropHint("Drop to add clip");
        setDropGhost(null);
        return false;
      }
      const mediaLength = mediaDisplayDuration(mediaItem);
      const duration = mediaLength > 0 ? mediaLength : 5;
      return updateDropIndicatorFor(
        clientX,
        duration,
        mediaItem.type,
        mediaItem.type === "image"
          ? t("Cannot drop an image on an audio track")
          : t("Cannot drop a video on an audio track"),
      );
    },
    [mediaItems, t, updateDropIndicatorFor],
  );

  // Pointer drag of a non-media element: same indicator, from the payload.
  const updateDropIndicatorForPayload = useCallback(
    (clientX: number, payload: PointerDropPayload): boolean => {
      const preview = pointerDropPreview(payload);
      if (!preview) return false;
      return updateDropIndicatorFor(
        clientX,
        preview.duration,
        preview.mediaType,
        t("Audio tracks only accept sound."),
      );
    },
    [t, updateDropIndicatorFor],
  );

  const handleDragOver = useCallback(
    (e: React.DragEvent) => {
      // Un déplacement de piste est en cours : le couloir est sa cible,
      // pas celle d'un média.
      if (draggedTrackId) {
        e.preventDefault();
        e.dataTransfer.dropEffect = "move";
        setIsTrackDragOver(true);
        onTrackDragOver?.(e);
        return;
      }
      e.preventDefault();
      e.dataTransfer.dropEffect = "copy";
      // The drag store carries the media kind reliably during hover (getData
      // is unreadable mid-drag in some browsers); the payload is the fallback.
      const dragData = useUIStore.getState().dragData;
      let payloadMediaId = "";
      try {
        const payload = JSON.parse(e.dataTransfer.getData("application/json"));
        if (typeof payload?.mediaId === "string") payloadMediaId = payload.mediaId;
      } catch {
        // Drag payload unreadable during hover; fall back to the drag store.
      }
      const mediaId =
        (typeof dragData?.mediaId === "string" ? dragData.mediaId : "") ||
        payloadMediaId;
      if (updateDropIndicator(e.clientX, mediaId)) {
        e.dataTransfer.dropEffect = "none";
      }
    },
    [draggedTrackId, onTrackDragOver, updateDropIndicator],
  );

  const handleDragLeave = useCallback(() => {
    setIsTrackDragOver(false);
    setIsDragOver(false);
    setDropRejected(false);
    setDropHint("Drop to add clip");
    setDropGhost(null);
  }, []);

  const handleDrop = useCallback(
    async (e: React.DragEvent) => {
      // Fin d'un déplacement de piste : réordonner, pas déposer un média.
      if (draggedTrackId) {
        e.preventDefault();
        e.stopPropagation();
        setIsTrackDragOver(false);
        onTrackDrop?.(e, track.id);
        return;
      }
      e.preventDefault();
      e.stopPropagation();
      setIsDragOver(false);
      setDropRejected(false);
      setDropHint("Drop to add clip");
      setDropGhost(null);

      // External OS file drop (e.g. from Windows Explorer)
      if (e.dataTransfer.files && e.dataTransfer.files.length > 0) {
        const snapTime = computeSnapTime(e.clientX);
        if (snapTime === null) return;
        const { importMedia, placeMediaClip } = useProjectStore.getState();
        for (const file of Array.from(e.dataTransfer.files)) {
          try {
            const beforeIds = new Set(
              useProjectStore.getState().project.mediaLibrary.items.map(i => i.id)
            );
            const result = await importMedia(file);
            if (result.success) {
              const newItem = useProjectStore
                .getState()
                .project.mediaLibrary.items.find(i => !beforeIds.has(i.id));
              if (newItem) {
                const placed = await placeMediaClip(newItem.id, track.id, snapTime);
                if (placed.success) {
                  toast.success(translateNow("Added to {name}", { name: track.name }), file.name);
                } else if (placed.error?.code === "INCOMPATIBLE_TYPE") {
                  toast.error(translateNow(placed.error.message), translateNow("Audio tracks only accept sound."));
                }
              }
            }
          } catch (err) {
            console.error("[TrackLane] External file drop failed:", err);
          }
        }
        return;
      }

      // Internal drag: Mon média, stock bank, disk browser, sequences, source monitor.
      const payload = readTimelineDrop(e.dataTransfer) ?? readDropFromDragStore();
      if (!payload) return;
      const snapTime = computeSnapTime(e.clientX);
      if (snapTime === null) return;
      if ("sequenceId" in payload) {
        // A sequence dragged from the Project panel is nested at the drop point.
        void placeSequenceOnTimeline(payload.sequenceId, track.id, snapTime);
        return;
      }
      if ("mediaId" in payload) {
        if (payload.sourceMonitor === true) {
          // Dragged from the Source monitor: its marked range, one stream
          // or both, overwritten at the drop point.
          const outcome = dropSourceRange(payload.mediaId, track.id, snapTime, payload.component ?? "both");
          if (!outcome.success) toast.warning(translateNow("Source drop"), outcome.message);
          return;
        }
        onDropMedia(track.id, payload.mediaId, snapTime);
        return;
      }
      // Stock and disk drops: the file is imported first, then placed on
      // this lane where it lands, like an external file drop.
      try {
        const mediaId = await mediaIdForTimelineDrop(payload);
        if (!mediaId) return;
        const placed = await useProjectStore
          .getState()
          .placeMediaClip(mediaId, track.id, snapTime);
        if (placed.success) {
          const name =
            "stock" in payload
              ? payload.stock.item.title
              : payload.browserEntry.name;
          toast.success(
            translateNow("Added to {name}", { name: track.name }),
            name,
          );
        } else if (placed.error?.code === "INCOMPATIBLE_TYPE") {
          toast.error(
            translateNow(placed.error.message),
            translateNow("Audio tracks only accept sound."),
          );
        }
      } catch (err) {
        console.error("[TrackLane] Stock or browser drop failed:", err);
      }
    },
    [
      computeSnapTime,
      onDropMedia,
      track.id,
      track.name,
      draggedTrackId,
      onTrackDrop,
    ],
  );

  // Pointer drag hover: same indicator as the HTML5 dragover, driven by the
  // pointer position in the store instead of dragover events. Media tiles
  // and every other element share this indicator.
  useEffect(() => {
    if (!pointerDrag && !pointerDrop) {
      setIsDragOver(false);
      setDropRejected(false);
      setDropHint("Drop to add clip");
      setDropGhost(null);
      return;
    }
    const rect = laneRef.current?.getBoundingClientRect();
    if (!rect) return;
    const active = pointerDrag
      ? { clientX: pointerDrag.clientX, clientY: pointerDrag.clientY }
      : { clientX: pointerDrop!.clientX, clientY: pointerDrop!.clientY };
    const { clientX, clientY } = active;
    if (clientX < rect.left || clientX > rect.right || clientY < rect.top || clientY > rect.bottom) {
      setIsDragOver(false);
      setDropRejected(false);
      setDropHint("Drop to add clip");
      setDropGhost(null);
      return;
    }
    if (pointerDrag) {
      updateDropIndicator(clientX, pointerDrag.mediaId);
      return;
    }
    if (pointerDrop && isLanePointerDrop(pointerDrop.payload)) {
      updateDropIndicatorForPayload(clientX, pointerDrop.payload);
      return;
    }
    setIsDragOver(false);
    setDropRejected(false);
    setDropHint("Drop to add clip");
    setDropGhost(null);
  }, [pointerDrag, pointerDrop, updateDropIndicator, updateDropIndicatorForPayload]);

  // Pointer drag release: same path as the HTML5 drop, at the release point.
  useEffect(() => {
    const onPointerMediaDrop = (event: Event) => {
      const detail = (event as CustomEvent<PointerMediaDropDetail>).detail;
      if (!detail) return;
      const rect = laneRef.current?.getBoundingClientRect();
      if (!rect) return;
      const { clientX, clientY, mediaId } = detail;
      if (clientX < rect.left || clientX > rect.right || clientY < rect.top || clientY > rect.bottom) return;
      const snapTime = computeSnapTime(clientX);
      if (snapTime === null) return;
      onDropMedia(track.id, mediaId, snapTime);
    };
    window.addEventListener(POINTER_MEDIA_DROP_EVENT, onPointerMediaDrop);
    return () => window.removeEventListener(POINTER_MEDIA_DROP_EVENT, onPointerMediaDrop);
  }, [computeSnapTime, onDropMedia, track.id]);

  // Pointer drop release of a non-media element: same path as the HTML5
  // drop, at the release point. Effect and transition drops are applied by
  // the clip under the release point, not by a lane.
  useEffect(() => {
    const onPointerDrop = (event: Event) => {
      const detail = (event as CustomEvent<PointerDropDetail>).detail;
      if (!detail) return;
      const { payload, clientX, clientY } = detail;
      if (!isLanePointerDrop(payload)) return;
      const rect = laneRef.current?.getBoundingClientRect();
      if (!rect) return;
      if (clientX < rect.left || clientX > rect.right || clientY < rect.top || clientY > rect.bottom) return;
      const snapTime = computeSnapTime(clientX);
      if (snapTime === null) return;
      void applyPointerDrop(payload, track.id, snapTime);
    };
    window.addEventListener(POINTER_DROP_EVENT, onPointerDrop);
    return () => window.removeEventListener(POINTER_DROP_EVENT, onPointerDrop);
  }, [computeSnapTime, track.id]);

  const handleResizeStart = useCallback(
    (e: React.MouseEvent) => {
      e.preventDefault();
      e.stopPropagation();
      setIsResizing(true);
      resizeStartY.current = e.clientY;
      resizeStartHeight.current = trackHeight;
      document.body.style.cursor = "row-resize";
      document.body.style.userSelect = "none";
    },
    [trackHeight],
  );

  useEffect(() => {
    if (!isResizing) return;

    const handleMouseMove = (e: MouseEvent) => {
      const deltaY = e.clientY - resizeStartY.current;
      const newHeight = resizeStartHeight.current + deltaY;
      onResizeTrack(track.id, newHeight);
    };

    const handleMouseUp = () => {
      setIsResizing(false);
      document.body.style.cursor = "";
      document.body.style.userSelect = "";
    };

    document.addEventListener("mousemove", handleMouseMove);
    document.addEventListener("mouseup", handleMouseUp);

    return () => {
      document.removeEventListener("mousemove", handleMouseMove);
      document.removeEventListener("mouseup", handleMouseUp);
    };
  }, [isResizing, track.id, onResizeTrack]);

  // Offscreen clips (and their waveform/filmstrip canvases) are not mounted:
  // a zoomed-out 400-clip project otherwise re-renders every clip per scroll.
  // `scrollX` arrives quantised to LANE_SCROLL_BUCKET by the Timeline (so the lane only re-renders when the
  // culled window can change); the window is widened by one bucket so it stays a superset of the real viewport.
  // The overscan shrinks by half a bucket per side in exchange, so the mounted width stays 2 x viewport.
  // Clips use this same window for their bars and thumbnails, including the unreported scroll within the bucket.
  const cullViewportWidth = viewportWidth > 0 ? viewportWidth + LANE_SCROLL_BUCKET : viewportWidth;
  const cullOverscan = Math.max(0, viewportWidth / 2 - LANE_SCROLL_BUCKET / 2);
  const previousVisible = useRef<Clip[]>([]);
  const visibleClips = useMemo(() => {
    const overlayIds = new Set<string>();
    for (const tc of textClips) overlayIds.add(tc.id);
    for (const sc of shapeClips) overlayIds.add(sc.id);
    const media = overlayIds.size === 0
      ? track.clips
      : track.clips.filter((clip) => !overlayIds.has(clip.id));
    const next = getVisibleClips(media, scrollX, cullViewportWidth, pixelsPerSecond, selectedClipIds, cullOverscan);
    // Same clips as before: hand back the same array so everything derived from it (lane infos, props) is reused.
    const prev = previousVisible.current;
    return prev.length === next.length && next.every((clip, i) => clip === prev[i]) ? prev : next;
  }, [track.clips, textClips, shapeClips, scrollX, cullViewportWidth, cullOverscan, pixelsPerSecond, selectedClipIds]);
  previousVisible.current = visibleClips;

  // Cross-clip derived state (linked audio, J/L offsets, neighbour transitions, lane badge) is
  // folded into primitives once per commit, with identity preserved per clip when unchanged, so
  // a one-clip move re-renders O(changed) clips rather than every mounted clip.
  const laneInfoCache = useRef<{
    inputs: readonly unknown[];
    infos: ReadonlyMap<string, ClipLaneInfo>;
  }>({ inputs: [], infos: new Map() });
  const laneInfos = useMemo(() => {
    const inputs = [track, allTracks, frameRate, mediaItems] as const;
    const cached = laneInfoCache.current;
    const sameInputs = cached.inputs.length === inputs.length && inputs.every((x, i) => x === cached.inputs[i]);
    const mediaById = new Map(mediaItems.map((item) => [item.id, item] as const));
    const input = {
      track,
      allTracks,
      frameRate,
      mediaTypeOf: (clip: Clip) => (track.type === "audio" ? "audio" : mediaById.get(clip.mediaId)?.type ?? track.type),
    };
    // Scrolling changes only which clips are visible: reuse the infos of clips that were already computed for
    // the same tracks and compute just the ones that scrolled into view (each is an O(clips) partner search).
    const missing = sameInputs ? visibleClips.filter((clip) => !cached.infos.has(clip.id)) : visibleClips;
    const computed = computeLaneInfos(missing, input, sameInputs ? undefined : cached.infos);
    const next = new Map<string, ClipLaneInfo>();
    for (const clip of visibleClips) {
      const info = computed.get(clip.id) ?? cached.infos.get(clip.id);
      if (info) next.set(clip.id, info);
    }
    laneInfoCache.current = { inputs, infos: next };
    return next;
  }, [visibleClips, track, allTracks, frameRate, mediaItems]);

  // Gesture-time reads (drag snapping, target lane) get the latest tracks through a stable getter.
  const allTracksRef = useRef(allTracks);
  allTracksRef.current = allTracks;
  const getAllTracks = useCallback(() => allTracksRef.current, []);

  // Transition handles are virtualised like clips: a 1000-clip lane has ~1000 adjacent-pair handles, each a
  // Radix tooltip/popover tree, and only the ones near the viewport (or the selected one) need to exist.
  const previousHandles = useRef<typeof transitionHandles>([]);
  const visibleHandles = useMemo(() => {
    const overscan = cullOverscan;
    const from = scrollX - overscan - HANDLE_MARGIN;
    const to = scrollX + cullViewportWidth + overscan + HANDLE_MARGIN;
    const next = cullViewportWidth <= 0
      ? transitionHandles
      : transitionHandles.filter(
          (handle) =>
            (handle.centerX >= from && handle.centerX <= to) ||
            (selectedTransitionId !== null && handle.transition?.id === selectedTransitionId),
        );
    const prev = previousHandles.current;
    return prev.length === next.length && next.every((h, i) => h === prev[i]) ? prev : next;
  }, [transitionHandles, scrollX, cullViewportWidth, cullOverscan, selectedTransitionId]);
  previousHandles.current = visibleHandles;

  const selectedClipSet = useMemo(() => new Set(selectedClipIds), [selectedClipIds]);

  const toolGesture = useTimelineToolGesture(laneRef, pixelsPerSecond, onSelectClip);

  return (
    <div className={`workspace-timeline-lane relative ${draggedTrackId === track.id ? "opacity-50" : ""}`} data-phone-track={phone ? track.type : undefined} style={phone ? { height: trackHeight } : undefined}>
      <div
        ref={laneRef}
        data-track-lane={track.id}
        data-audio-divider={audioDivider ? "true" : undefined}
        {...toolGesture}
        style={{ height: phone ? phoneTrackLayout(track, phoneTrackScale).lane : trackHeight }}
        className={`border-b border-border relative transition-colors ${
          isDragOver
            ? dropRejected
              ? "bg-red-500/10 border-red-500/50"
              : "bg-accent-soft border-accent/30"
            : "bg-track-bg"
        }`}
        onMouseDown={(e) => { gapDownXRef.current = e.target === e.currentTarget ? e.clientX : null; }}
        onClick={handleLaneClick}
        onDragOver={handleDragOver}
        onDragLeave={handleDragLeave}
        onDrop={handleDrop}
      >
        {/* Façon Clipchamp : pas d'en-tête de piste — une poignée discrète
            sur le bord gauche du couloir, visible au survol, pour glisser
            la piste et la réordonner (audio partout, comme en v3). */}
        {!phone && onTrackDragStart && (
          <div
            data-track-drag-handle={track.id}
            draggable
            title={t("Drag to reorder track")}
            onDragStart={(e) => onTrackDragStart(e, track.id)}
            onDragEnd={onTrackDragEnd}
            className="workspace-track-drag-handle absolute left-0 top-0 bottom-0 z-20 flex w-[14px] cursor-grab items-center justify-center active:cursor-grabbing"
          >
            <span aria-hidden className="text-[10px] leading-none text-fg-muted">⋮⋮</span>
          </div>
        )}
        {isTrackDragOver && draggedTrackId !== track.id && (
          <div aria-hidden="true" className="pointer-events-none absolute inset-x-0 top-0 z-20 h-[2px] bg-accent" />
        )}
        {selectedGap && (() => {
          const [start, end] = selectedGap.split(":").map(Number);
          return (
            <div
              data-gap-selected={track.id}
              aria-label={t("Selected gap")}
              className="absolute top-0 bottom-0 z-10 pointer-events-none border-x border-accent bg-accent-soft"
              style={{ left: start * pixelsPerSecond, width: (end - start) * pixelsPerSecond }}
            />
          );
        })()}
        <TimelineToolGhost trackId={track.id} pixelsPerSecond={pixelsPerSecond} />
        {/* Façon Clipchamp : une piste vide affiche son invite d'ajout. */}
        {visibleClips.length === 0 && textClips.length === 0 && shapeClips.length === 0 && (graphics?.length ?? 0) === 0 && adjustmentLayers.length === 0 && (track.type === "text" || track.type === "audio") && (
          <div className="absolute left-3 top-1/2 -translate-y-1/2 z-0 pointer-events-none text-[11px] font-medium text-fg-muted/70" aria-hidden="true">
            {track.type === "text" ? t("Add text") : t("Add sound")}
          </div>
        )}
        {visibleClips
          .map((clip) => (
            <ClipComponent
              key={clip.id}
              clip={clip}
              track={track}
              getAllTracks={getAllTracks}
              laneInfo={laneInfos.get(clip.id)}
              pixelsPerSecond={pixelsPerSecond}
              scrollX={scrollX}
              viewportWidth={cullViewportWidth}
              isSelected={selectedClipSet.has(clip.id)}
              trackHeights={trackHeights}
              rowHeights={rowHeights}
              timelineRef={timelineRef}
              trackTopInset={trackTopInset}
              onSelect={onSelectClip}
              onMoveClip={onMoveClip}
              onSnapIndicator={onSnapIndicator}
              onTrimClip={onTrimClip}
            />
          ))}
        {textClips.map((textClip) => (
          <TextClipComponent
            key={textClip.id}
            textClip={textClip}
            pixelsPerSecond={pixelsPerSecond}
            isSelected={selectedClipIds.includes(textClip.id)}
            onSelect={onSelectClip}
            onTrim={onTrimTextClip}
            onMoveClip={onMoveTextClip}
            allTracks={allTracks}
            trackHeights={trackHeights}
              rowHeights={rowHeights}
            timelineRef={timelineRef}
            trackTopInset={trackTopInset}
          />
        ))}
        {shapeClips.map((shapeClip) => (
          <ShapeClipComponent
            key={shapeClip.id}
            shapeClip={shapeClip}
            pixelsPerSecond={pixelsPerSecond}
            isSelected={selectedClipIds.includes(shapeClip.id)}
            onSelect={onSelectClip}
            onTrim={onTrimShapeClip}
            onMoveClip={onMoveClip}
            allTracks={allTracks}
            trackHeights={trackHeights}
              rowHeights={rowHeights}
            timelineRef={timelineRef}
            trackTopInset={trackTopInset}
          />
        ))}
        {graphics?.map(({ instance, anchorId }) => (
          <GraphicClipComponent
            key={instance.id}
            instance={instance}
            anchorId={anchorId}
            pixelsPerSecond={pixelsPerSecond}
            isSelected={selectedClipIds.includes(anchorId)}
            onSelect={onSelectClip}
            allTracks={allTracks}
          />
        ))}
        {adjustmentLayers.map((layer) => {
          const ownerClip = track.clips.find(
            (clip) =>
              layer.startTime < clip.startTime + clip.duration &&
              layer.startTime + layer.duration > clip.startTime,
          ) ?? track.clips[0];
          return (
            <AdjustmentLayerTimelineItem
              key={layer.id}
              layer={layer}
              pixelsPerSecond={pixelsPerSecond}
              frameRate={frameRate}
              isSelected={Boolean(ownerClip && selectedClipIds.includes(ownerClip.id))}
              onSelectOwner={() => ownerClip && onSelectClip(ownerClip.id, false)}
            />
          );
        })}
        {visibleHandles.map((handle) => (
            <TransitionHandle
              key={
                handle.clipB
                  ? `${handle.clipA.id}-${handle.clipB.id}`
                  : `${handle.clipA.id}-${handle.edge ?? "out"}`
              }
              handle={handle}
              trackId={track.id}
              isSelected={
                handle.transition
                  ? selectedTransitionId === handle.transition.id
                  : false
              }
              onSelect={onSelectTransition}
            />
          ))}
        {isDragOver && (
          <div className={`absolute inset-0 border-2 border-dashed rounded pointer-events-none flex items-center justify-center ${dropRejected ? "border-red-500/70" : "border-accent/50"}`}>
            <span className={`text-xs px-2 py-1 rounded ${dropRejected ? "text-red-400 bg-bg-1/80" : "text-accent bg-bg-1/80"}`}>
              {dropHint}
            </span>
          </div>
        )}
        {dropGhost && (
          <div
            data-drop-ghost={track.id}
            aria-hidden="true"
            className={`workspace-timeline-tool-ghost ${dropRejected ? "rejected" : ""}`}
            style={{
              left: dropGhost.startTime * pixelsPerSecond,
              width: Math.max(1, dropGhost.duration * pixelsPerSecond),
            }}
          />
        )}
      </div>
      <div
        data-timeline-height-resize
        className={`absolute bottom-0 left-0 right-0 h-1 cursor-row-resize hover:bg-accent/50 transition-colors z-10 ${
          isResizing ? "bg-accent" : ""
        }`}
        onMouseDown={handleResizeStart}
      />
      {isExpanded && clipsWithKeyframes.length > 0 && (
        <div className="absolute left-0 right-0" style={{ top: phone ? phoneTrackLayout(track, phoneTrackScale).row : trackHeight }}>
          {clipsWithKeyframes.map((clip) => (
            <div
              key={`keyframes-${clip.id}`}
              className="relative"
              style={{ left: clip.startTime * pixelsPerSecond }}
            >
              <KeyframeTrack
                clip={clip}
                pixelsPerSecond={pixelsPerSecond}
                onKeyframeSelect={onKeyframeSelect ?? (() => {})}
                onKeyframeMove={onKeyframeMove ?? (() => {})}
                onKeyframeDelete={onKeyframeDelete ?? (() => {})}
                selectedKeyframeIds={selectedKeyframeIds}
              />
            </div>
          ))}
        </div>
      )}
    </div>
  );
});
