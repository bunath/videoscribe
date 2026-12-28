import { useEditorWorkspaceStore } from "../../stores/editor-workspace-store";
import { translateNow } from "@openreel/i18n/translate";
import { useT } from "@openreel/i18n/react";
import { keyboardShortcuts } from "../../services/keyboard-shortcuts";
import { Button as ShadcnButton, Popover as ShadcnPopover, PopoverContent, PopoverTrigger } from "@openreel/ui";
import React, {
  Fragment,
  useRef,
  useCallback,
  useEffect,
  useMemo,
  useState,
} from "react";
import { useShallow } from "zustand/react/shallow";
import { TimelineRangeActions } from "./timeline/TimelineRange";
import { RenderStatusBar } from "./timeline/RenderStatusBar";
import {
  Undo2,
  Redo2,
  Maximize2,
  Minimize2,
  Scissors,
  Plus,
  ZoomIn,
  ZoomOut,
  Pause,
} from "@/icons/lucide-compat";
import { PreviewTransportIcon } from "./PreviewTransportControls";
import { formatClipchampTime } from "./timeline/utils";
import { useProjectStore } from "../../stores/project-store";
import { useTimelineStore, ZOOM_PRESETS } from "../../stores/timeline-store";
import { useCompactEditor } from "../../hooks/useCompactEditor";
import { usePhoneEditor } from "../../hooks/usePhoneEditor";
import { usePhoneTimeline } from "./mobile/usePhoneTimeline";
import { phoneTrackLayout, phoneKeyframesHeight, phoneDecorationScroll } from "./mobile/mobile-timeline-layout";
import "./mobile/mobile-timeline.css";
import { useUIStore } from "../../stores/ui-store";
import { toast } from "../../stores/notification-store";
import { useEngineStore } from "../../stores/engine-store";
import { getPlaybackBridge } from "../../bridges/playback-bridge";
import { reconcileGroupSelection, graphicMemberClipIds, expectedMemberIds, type GraphicInstance, type Project } from "@openreel/core";
import {

  getTimelineItemRanges,
  getSplittableTimelineItemIds,
  getTimelineMarqueeSelection,
} from "../../utils/timeline-item-actions";
import {
  Playhead,
  TimeRuler,
  TrackLane,
  LANE_SCROLL_BUCKET,
  BeatMarkerOverlay,
  MarkerIndicator,
} from "./timeline/index";
import { getTrackDragAutoScrollDelta } from "./timeline/track-drag-auto-scroll";
import {
  moveLinkedCaptions,
} from "../../utils/linked-caption-edit";
import { applyTrackSelect, trackSelectDirection, useTimelineNavTools } from "./timeline/useTimelineNavTools";
import { editTimelineSelection, moveLinkedTimelineClips, trimLinkedTimelineClips } from "../../services/linked-timeline-edit";
import { mediaIdForTimelineDrop, readDropFromDragStore, readTimelineDrop } from "./timeline-drop";
import { getEditableTimelineSelection, getLinkedTimelineSelection } from "../../utils/linked-timeline-selection";
import { StereoOutputMeters } from "./timeline/StereoOutputMeters";
import { MediaLibraryIcon } from "../../icons/media-library";
import { TrackAutomationRows } from "./timeline/TrackAutomationLanes";
import { AUTOMATION_LANES_HEIGHT } from "./timeline/track-automation-geometry";
import { RemotePlayheads } from "./timeline/RemotePresence";
import { placeSequenceOnTimeline } from "../../services/sequence-commands";
import { addRangeMarker, editMarker } from "../../services/marker-commands";

const ADD_TRACK_ROW_HEIGHT = 36;
const NO_SELECTED_CLIPS: string[] = [];
const NO_GRAPHICS: Array<{ instance: GraphicInstance; anchorId: string }> = [];

// Small, mockup-styled timeline tool button
const TLTool = ({
  onClick,
  disabled,
  active,
  title,
  children,
  extra,
}: {
  onClick?: () => void;
  disabled?: boolean;
  active?: boolean;
  title?: string;
  children: React.ReactNode;
  extra?: React.ReactNode;
}) => (
  <ShadcnButton
    type="button" variant="ghost" size="icon-sm"
    aria-label={title ?? translateNow("Timeline tool")}
    aria-pressed={active}
    onClick={onClick}
    disabled={disabled}
    data-tip-bottom={title}
    className={`relative grid place-items-center transition-colors disabled:opacity-40 disabled:cursor-not-allowed ${
      active ? "text-accent" : "text-fg-muted hover:text-fg-2"
    }`}
  >
    {children}
    {extra}
  </ShadcnButton>
);

export const Timeline: React.FC<{ onOpenMedia?: () => void }> = ({ onOpenMedia }) => {
  const t = useT();
  const compact = useCompactEditor();
  const phone = usePhoneEditor();
  const containerRef = useRef<HTMLDivElement>(null);
  const tracksRef = useRef<HTMLDivElement>(null);
  const timeRef = useRef<HTMLSpanElement>(null);
  const suppressNextBackgroundClickRef = useRef(false);
  const trackDragPointerYRef = useRef<number | null>(null);
  const trackDragAutoScrollFrameRef = useRef<number | null>(null);

  const {
    project,
    undo,
    redo,
    canUndo,
    canRedo,
    addTrack,
    reorderTrack,
    removeMarker,
    updateMarker,
    updateClipKeyframes,
  } = useProjectStore(useShallow((state) => ({
    project: state.project,
    undo: state.undo,
    redo: state.redo,
    canUndo: state.canUndo,
    canRedo: state.canRedo,
    addTrack: state.addTrack,
    reorderTrack: state.reorderTrack,
    removeMarker: state.removeMarker,
    updateMarker: state.updateMarker,
    updateClipKeyframes: state.updateClipKeyframes,
  })));
  const tracks = project.timeline.tracks;

  const [draggedTrackId, setDraggedTrackId] = React.useState<string | null>(
    null,
  );

  const stopTrackDrag = useCallback(() => {
    if (trackDragAutoScrollFrameRef.current !== null) {
      cancelAnimationFrame(trackDragAutoScrollFrameRef.current);
      trackDragAutoScrollFrameRef.current = null;
    }
    trackDragPointerYRef.current = null;
    setDraggedTrackId(null);
  }, []);

  const startTrackDragAutoScroll = useCallback(() => {
    if (trackDragAutoScrollFrameRef.current !== null) {
      cancelAnimationFrame(trackDragAutoScrollFrameRef.current);
    }

    const scrollFrame = () => {
      const viewport = tracksRef.current;
      const pointerY = trackDragPointerYRef.current;

      if (viewport && pointerY !== null) {
        const rect = viewport.getBoundingClientRect();
        const maxScrollTop = Math.max(
          0,
          viewport.scrollHeight - viewport.clientHeight,
        );
        const delta = getTrackDragAutoScrollDelta(
          pointerY,
          rect.top,
          rect.bottom,
          viewport.scrollTop,
          maxScrollTop,
        );

        if (delta !== 0) {
          viewport.scrollTop = Math.max(
            0,
            Math.min(maxScrollTop, viewport.scrollTop + delta),
          );
        }
      }

      trackDragAutoScrollFrameRef.current = requestAnimationFrame(scrollFrame);
    };

    trackDragAutoScrollFrameRef.current = requestAnimationFrame(scrollFrame);
  }, []);

  useEffect(
    () => () => {
      if (trackDragAutoScrollFrameRef.current !== null) {
        cancelAnimationFrame(trackDragAutoScrollFrameRef.current);
      }
    },
    [],
  );

  useEffect(() => {
    if (!draggedTrackId) return;

    const trackPointerAcrossEditor = (event: DragEvent) => {
      trackDragPointerYRef.current = event.clientY;
      event.preventDefault();
      if (event.dataTransfer) event.dataTransfer.dropEffect = "move";
    };

    // Capture the native drag event before child controls can consume it.
    // This makes the whole lane list participate in edge scrolling,
    // including gaps exposed as the list moves underneath a stationary pointer.
    window.addEventListener("dragover", trackPointerAcrossEditor, true);
    return () => {
      window.removeEventListener("dragover", trackPointerAcrossEditor, true);
    };
  }, [draggedTrackId]);

  const {
    pixelsPerSecond,
    scrollX: viewportScrollX,
    scrollY,
    viewportWidth,
    setScrollX,
    setScrollY,
    setViewportDimensions,
    zoomIn,
    zoomOut,
    zoomToFit,
    trackHeights,
    setTrackHeightById,
    getTrackHeight: getStoredTrackHeight,
    expandedTracks,
    automationLaneTracks,
    playbackState,
    playbackLockedReason,
    togglePlayback,
  } = useTimelineStore(useShallow(state => ({
    pixelsPerSecond: state.pixelsPerSecond,
    scrollX: state.scrollX,
    scrollY: state.scrollY,
    viewportWidth: state.viewportWidth,
    setScrollX: state.setScrollX,
    setScrollY: state.setScrollY,
    setViewportDimensions: state.setViewportDimensions,
    zoomIn: state.zoomIn,
    zoomOut: state.zoomOut,
    zoomToFit: state.zoomToFit,
    trackHeights: state.trackHeights,
    setTrackHeightById: state.setTrackHeightById,
    getTrackHeight: state.getTrackHeight,
    expandedTracks: state.expandedTracks,
    automationLaneTracks: state.automationLaneTracks,
    playbackState: state.playbackState,
    playbackLockedReason: state.playbackLockedReason,
    togglePlayback: state.togglePlayback,
  })));

  const timelineInset = phone ? viewportWidth / 2 : 0;
  const scrollX = viewportScrollX - timelineInset;
  const onPhoneScroll = usePhoneTimeline(phone, tracksRef, pixelsPerSecond, viewportWidth);
  const [phoneTrackScale] = useState(1);

  const getTrackHeight = useCallback((id: string, type?: string, name?: string) => {
    if (phone) {
      const track = tracks.find(track => track.id === id);
      return phoneTrackLayout({ type: type as typeof tracks[number]["type"], name: name ?? "" }, phoneTrackScale).row
        + (track && expandedTracks.has(id) ? phoneKeyframesHeight(track) : 0);
    }
    const height = getStoredTrackHeight(id,type,name);
    return compact ? Math.max(48,height) : height;
  }, [phone,compact,getStoredTrackHeight,tracks,expandedTracks,phoneTrackScale]);

  // A track with its automation lanes expanded occupies extra rows below its clip lane (not on phones).
  const getRowHeight = useCallback((id: string, type?: string, name?: string) =>
    getTrackHeight(id, type, name) + (!phone && automationLaneTracks[id] ? AUTOMATION_LANES_HEIGHT : 0),
  [getTrackHeight, phone, automationLaneTracks]);

  const tool = useEditorWorkspaceStore(s => s.timelineTool);
  const navTools = useTimelineNavTools(tracksRef, !phone);
  const [phoneOptionsOpen, setPhoneOptionsOpen] = useState(false);

  // Façon Clipchamp : l'aimant est toujours activé, sans bouton visible.
  // Un état persisté peut l'avoir désactivé avant cette version : on le
  // rallume au montage (le raccourci N et l'entrée de menu ont été retirés).
  const setSnapEnabled = useUIStore((s) => s.setSnapEnabled);
  useEffect(() => {
    if (!useUIStore.getState().snapSettings.enabled) setSnapEnabled(true);
  }, [setSnapEnabled]);

  const {
    select,
    selectMultiple,
    clearSelection,
    selectedItems,
    snapSettings,
    timelineMaximized,
    toggleTimelineMaximized,
  } = useUIStore(useShallow(state => ({
    select: state.select,
    selectMultiple: state.selectMultiple,
    clearSelection: state.clearSelection,
    selectedItems: state.selectedItems,
    snapSettings: state.snapSettings,
    timelineMaximized: state.timelineMaximized,
    toggleTimelineMaximized: state.toggleTimelineMaximized,
  })));
  const linkedSelection = useEditorWorkspaceStore((state) => state.linkedSelection);
  const selectedMarkerId = useEditorWorkspaceStore((state) => state.selectedMarkerId);
  const setSelectedMarkerId = useEditorWorkspaceStore((state) => state.setSelectedMarkerId);
  const explicitClipIds = useMemo(() => selectedItems
    .filter((item) => item.type === "clip" || item.type === "text-clip" || item.type === "shape-clip")
    .map((item) => item.id), [selectedItems]);
  // Grouped clips select and deselect together: a clip newly (de)selected brings its whole group along.
  const lastClipSelection = useRef<string[]>([]);
  useEffect(() => {
    const reconciled = reconcileGroupSelection(project.timeline.tracks, lastClipSelection.current, explicitClipIds);
    lastClipSelection.current = reconciled;
    if (reconciled.length === explicitClipIds.length && reconciled.every((id) => explicitClipIds.includes(id))) return;
    const keep = new Set(reconciled);
    const have = new Set<string>();
    const items = useUIStore.getState().selectedItems.filter((item) => {
      const isClip = item.type === "clip" || item.type === "text-clip" || item.type === "shape-clip";
      if (isClip && keep.has(item.id)) have.add(item.id);
      return !isClip || keep.has(item.id);
    });
    useUIStore.getState().selectMultiple([...items, ...reconciled.filter((id) => !have.has(id)).map((id) => ({ type: "clip" as const, id }))]);
  }, [project, explicitClipIds]);
  const selectedClipIds = useMemo(
    () => getLinkedTimelineSelection(project, explicitClipIds, linkedSelection),
    [project, explicitClipIds, linkedSelection],
  );
  const editableSelection = useMemo(
    () => getEditableTimelineSelection(project, explicitClipIds, linkedSelection),
    [project, explicitClipIds, linkedSelection],
  );
  const editableClipIds = editableSelection.ids;
  const splittableSelectedClipIds = useTimelineStore(useShallow(state =>
    getSplittableTimelineItemIds(project, editableClipIds, state.playheadPosition),
  ));

  const { getTitleEngine, getGraphicsEngine } = useEngineStore();
  const titleEngine = getTitleEngine();
  const allTextClips = useMemo(() => {
    return titleEngine?.getAllTextClips() ?? [];
  }, [titleEngine, project.modifiedAt]);

  // Essential Graphics: a graphic's member layers are drawn as ONE bar per graphic.
  const graphicInstances = project.graphicInstances;
  const graphicMemberIds = useMemo(
    () => graphicMemberClipIds({ graphicInstances, settings: project.settings } as Project),
    [graphicInstances, project.settings],
  );
  const graphicsByTrack = useMemo(() => {
    const byTrack = new Map<string, Array<{ instance: GraphicInstance; anchorId: string }>>();
    for (const instance of graphicInstances ?? []) {
      const [anchorId] = expectedMemberIds(instance, project.settings);
      if (!anchorId) continue;
      const list = byTrack.get(instance.trackId);
      if (list) list.push({ instance, anchorId });
      else byTrack.set(instance.trackId, [{ instance, anchorId }]);
    }
    return byTrack;
  }, [graphicInstances, project.settings]);

  const textClipsByTrack = useMemo(
    () =>
      new Map(tracks.map((track) => [
        track.id,
        allTextClips.filter((clip) => clip.trackId === track.id && !graphicMemberIds.has(clip.id)),
      ])),
    [allTextClips, tracks, graphicMemberIds],
  );

  const graphicsEngine = getGraphicsEngine();
  const allShapeClips = useMemo(() => {
    const shapes = graphicsEngine?.getAllShapeClips() ?? [];
    const svgs = graphicsEngine?.getAllSVGClips() ?? [];
    const stickers = graphicsEngine?.getAllStickerClips() ?? [];
    return [...shapes, ...svgs, ...stickers];
  }, [graphicsEngine, project.modifiedAt]);

  const shapeClipsByTrack = useMemo(
    () =>
      new Map(tracks.map((track) => [
        track.id,
        allShapeClips.filter((clip) => clip.trackId === track.id && !graphicMemberIds.has(clip.id)),
      ])),
    [allShapeClips, tracks, graphicMemberIds],
  );
  const [isBoxSelecting, setIsBoxSelecting] = React.useState(false);
  const [selectionBox, setSelectionBox] = React.useState<{
    startX: number;
    startY: number;
    currentX: number;
    currentY: number;
    additive: boolean;
  } | null>(null);

  // Per-lane selection with stable identities: selecting a clip must only
  // re-render the lane(s) whose selected set changed, not every TrackLane.
  const laneSelectionRef = useRef(new Map<string, string[]>());
  const laneSelectedIds = useMemo(() => {
    const owner = new Map<string, string>();
    for (const track of tracks) for (const clip of track.clips) owner.set(clip.id, track.id);
    for (const clip of allTextClips) owner.set(clip.id, clip.trackId);
    for (const clip of allShapeClips) owner.set(clip.id, clip.trackId);
    const next = new Map<string, string[]>();
    for (const id of selectedClipIds) {
      const trackId = owner.get(id);
      if (!trackId) continue;
      const ids = next.get(trackId);
      if (ids) ids.push(id);
      else next.set(trackId, [id]);
    }
    const previous = laneSelectionRef.current;
    for (const [trackId, ids] of next) {
      const before = previous.get(trackId);
      if (before && before.length === ids.length && before.every((id, i) => id === ids[i])) {
        next.set(trackId, before);
      }
    }
    laneSelectionRef.current = next;
    return next;
  }, [selectedClipIds, tracks, allTextClips, allShapeClips]);
  const timelineDuration = useMemo(() => {
    let maxEnd = 0;
    for (const track of tracks) {
      for (const clip of track.clips) {
        const end = clip.startTime + clip.duration;
        if (end > maxEnd) maxEnd = end;
      }
    }
    for (const clip of [...allTextClips, ...allShapeClips]) {
      maxEnd = Math.max(maxEnd, clip.startTime + clip.duration);
    }
    return Math.max(maxEnd, 60); // Minimum 60 seconds
  }, [tracks, allTextClips, allShapeClips]);

  // Le temps du transport se met à jour sans re-rendre la timeline : un
  // re-rendu à chaque déplacement de la tête de lecture casserait le budget
  // de rendus (la tête de lecture seule doit se re-rendre).
  useEffect(() => {
    const updateTime = () => {
      const el = timeRef.current;
      if (el) el.textContent = `${formatClipchampTime(useTimelineStore.getState().playheadPosition)} / ${formatClipchampTime(timelineDuration)}`;
    };
    updateTime();
    return useTimelineStore.subscribe((state, prev) => {
      if (state.playheadPosition !== prev.playheadPosition) updateTime();
    });
  }, [timelineDuration]);

  const playheadSnapPoints = useMemo(() => {
    const points = new Set<number>();
    for (const track of tracks) {
      for (const clip of track.clips) {
        points.add(clip.startTime);
        points.add(clip.startTime + clip.duration);
      }
    }
    for (const clip of [...allTextClips, ...allShapeClips]) {
      points.add(clip.startTime);
      points.add(clip.startTime + clip.duration);
    }
    return Array.from(points).sort((a, b) => a - b);
  }, [tracks, allTextClips, allShapeClips]);

  const totalTracksHeight = useMemo(() => {
    let height = 0;
    for (const track of tracks) {
      height += getRowHeight(track.id, track.type, track.name);
    }
    return height;
  }, [tracks, getRowHeight, trackHeights]);

  // A commit replaces `tracks`, but the heights rarely change: keep the previous Map when every
  // entry is equal so memoised clips (which receive it as a prop) do not all re-render.
  const previousTrackHeightsRef = useRef<Map<string, number>>(new Map());
  const trackHeightsMap = useMemo(() => {
    const map = new Map<string, number>();
    for (const track of tracks) {
      map.set(track.id, getTrackHeight(track.id, track.type, track.name));
    }
    const previous = previousTrackHeightsRef.current;
    if (previous.size === map.size && [...map].every(([id, height]) => previous.get(id) === height)) {
      return previous;
    }
    previousTrackHeightsRef.current = map;
    return map;
  }, [tracks, getTrackHeight, trackHeights]);

  // Row heights include expanded automation lanes; clip drag maps the pointer to a track with these.
  // Kept stable across commits like trackHeightsMap, or every memoised clip re-renders on each edit.
  const previousRowHeightsRef = useRef<Map<string, number>>(new Map());
  const rowHeightsMap = useMemo(() => {
    const map = new Map<string, number>();
    for (const track of tracks) map.set(track.id, getRowHeight(track.id, track.type, track.name));
    const previous = previousRowHeightsRef.current;
    if (previous.size === map.size && [...map].every(([id, height]) => previous.get(id) === height)) {
      return previous;
    }
    previousRowHeightsRef.current = map;
    return map;
  }, [tracks, getRowHeight, trackHeights]);

  useEffect(() => {
    const el = tracksRef.current;
    if (!el) return;
    const onWheel = (e: WheelEvent) => {
      if (e.ctrlKey || e.metaKey) {
        e.preventDefault();
        const rect = el.getBoundingClientRect();
        const pointerX = e.clientX - rect.left;
        const { pixelsPerSecond: pps, setZoom: applyZoom } =
          useTimelineStore.getState();
        const inset = phone ? el.clientWidth / 2 : 0;
        const timeAtCursor = (pointerX + el.scrollLeft - inset) / pps;
        const factor = e.deltaY < 0 ? 1.12 : 1 / 1.12;
        const next = Math.max(
          ZOOM_PRESETS.MIN,
          Math.min(ZOOM_PRESETS.MAX, pps * factor),
        );
        if (next === pps) return;
        applyZoom(next);
        requestAnimationFrame(() => {
          el.scrollLeft = phone
            ? useTimelineStore.getState().playheadPosition * next
            : Math.max(0, timeAtCursor * next - pointerX);
        });
      } else if (e.shiftKey && e.deltaY !== 0) {
        e.preventDefault();
        el.scrollLeft += e.deltaY;
      }
    };
    el.addEventListener("wheel", onWheel, { passive: false });
    return () => el.removeEventListener("wheel", onWheel);
  }, [phone]);

  const handleTrackDragStart = useCallback(
    (e: React.DragEvent, trackId: string) => {
      e.dataTransfer.setData("trackId", trackId);
      e.dataTransfer.effectAllowed = "move";
      trackDragPointerYRef.current = e.clientY;
      setDraggedTrackId(trackId);
      startTrackDragAutoScroll();
    },
    [startTrackDragAutoScroll],
  );

  const handleTrackDragOver = useCallback((e: React.DragEvent) => {
    e.preventDefault();
    e.dataTransfer.dropEffect = "move";
    trackDragPointerYRef.current = e.clientY;
  }, []);

  // Read at drop time so the callback (a prop of every lane grip) keeps one identity across edits.
  const tracksRef2 = useRef(tracks);
  tracksRef2.current = tracks;
  const handleTrackDrop = useCallback(
    async (e: React.DragEvent, targetTrackId: string) => {
      e.preventDefault();
      const sourceTrackId = e.dataTransfer.getData("trackId");
      stopTrackDrag();

      if (sourceTrackId && sourceTrackId !== targetTrackId) {
        const targetIndex = tracksRef2.current.findIndex((t) => t.id === targetTrackId);
        if (targetIndex !== -1) {
          await reorderTrack(sourceTrackId, targetIndex);
        }
      }
    },
    [reorderTrack, stopTrackDrag],
  );

  useEffect(() => {
    if (!containerRef.current) return;

    const measure = () => {
      const element = containerRef.current;
      if (element && element.clientWidth > 0) setViewportDimensions(Math.max(1, element.clientWidth), element.clientHeight);
    };
    measure();
    const observer = new ResizeObserver(measure);

    observer.observe(containerRef.current);
    return () => observer.disconnect();
  }, [setViewportDimensions]);

  // Latest sources for the selection handler, read at click time: depending on `tracks` here would
  // hand every memoised clip a new `onSelect` on each commit and re-render them all.
  const selectionSourcesRef = useRef({ tracks, allTextClips, allShapeClips });
  selectionSourcesRef.current = { tracks, allTextClips, allShapeClips };
  const handleSelectClip = useCallback(
    (clipId: string, addToSelection: boolean) => {
      // Track Select tools: a click selects a range of the timeline, and
      // Shift limits it to the clicked track instead of extending the selection.
      const direction = trackSelectDirection(useEditorWorkspaceStore.getState().timelineTool);
      if (direction) {
        applyTrackSelect(clipId, direction, addToSelection);
        return;
      }
      const { tracks, allTextClips, allShapeClips } = selectionSourcesRef.current;
      const isTextClip = allTextClips.some((tc) => tc.id === clipId);
      if (isTextClip) {
        const textClip = allTextClips.find((tc) => tc.id === clipId);
        select(
          { type: "text-clip", id: clipId, trackId: textClip?.trackId },
          addToSelection,
        );
        return;
      }
      const isShapeClip = allShapeClips.some((sc) => sc.id === clipId);
      if (isShapeClip) {
        const shapeClip = allShapeClips.find((sc) => sc.id === clipId);
        select(
          { type: "shape-clip", id: clipId, trackId: shapeClip?.trackId },
          addToSelection,
        );
        return;
      }

      let trackId: string | undefined;
      for (const track of tracks) {
        if (track.clips.some((c) => c.id === clipId)) {
          trackId = track.id;
          break;
        }
      }
      select({ type: "clip", id: clipId, trackId }, addToSelection);
    },
    [select],
  );

  const handleSelectTransition = useCallback(
    (transitionId: string, trackId: string) => {
      select({ type: "transition", id: transitionId, trackId });
    },
    [select],
  );

  const selectedTransitionId =
    selectedItems.find((item) => item.type === "transition")?.id ?? null;

  const [selectedKeyframeIds, setSelectedKeyframeIds] = useState<string[]>([]);

  const handleKeyframeSelect = useCallback(
    (keyframeId: string, addToSelection: boolean) => {
      if (addToSelection) {
        setSelectedKeyframeIds((prev) =>
          prev.includes(keyframeId)
            ? prev.filter((id) => id !== keyframeId)
            : [...prev, keyframeId]
        );
      } else {
        setSelectedKeyframeIds([keyframeId]);
      }
    },
    []
  );

  const handleKeyframeMove = useCallback(
    (keyframeId: string, newTime: number) => {
      for (const track of tracks) {
        for (const clip of track.clips) {
          const keyframe = clip.keyframes?.find((kf) => kf.id === keyframeId);
          if (keyframe) {
            const updatedKeyframes = clip.keyframes?.map((kf) =>
              kf.id === keyframeId ? { ...kf, time: Math.max(0, newTime) } : kf
            );
            if (updatedKeyframes) {
              updateClipKeyframes(clip.id, updatedKeyframes);
            }
            return;
          }
        }
      }
    },
    [tracks, updateClipKeyframes]
  );

  const handleKeyframeDelete = useCallback(
    (keyframeId: string) => {
      for (const track of tracks) {
        for (const clip of track.clips) {
          const keyframe = clip.keyframes?.find((kf) => kf.id === keyframeId);
          if (keyframe) {
            const updatedKeyframes = clip.keyframes?.filter(
              (kf) => kf.id !== keyframeId
            );
            if (updatedKeyframes) {
              updateClipKeyframes(clip.id, updatedKeyframes);
            }
            setSelectedKeyframeIds((prev) =>
              prev.filter((id) => id !== keyframeId)
            );
            return;
          }
        }
      }
    },
    [tracks, updateClipKeyframes]
  );

  const handleSplit = useCallback(async () => {
    await editTimelineSelection(explicitClipIds, "split", useTimelineStore.getState().playheadPosition);
  }, [explicitClipIds]);

  const handleGoToStart = useCallback(() => {
    const timeline = useTimelineStore.getState();
    timeline.pause();
    timeline.seekToStart();
    timeline.scrollToPlayhead();
  }, []);

  const handleBackgroundClick = useCallback(() => {
    if (suppressNextBackgroundClickRef.current) {
      suppressNextBackgroundClickRef.current = false;
      return;
    }
    clearSelection();
  }, [clearSelection]);

  const handleBoxSelectionStart = useCallback(
    (e: React.MouseEvent) => {
      if (e.button !== 0) return;
      if (phone || (e.target as HTMLElement).closest("[data-timeline-clip]")) return;

      const rect = tracksRef.current?.getBoundingClientRect();
      if (!rect) return;

      // Convert viewport coordinates to timeline coordinates by accounting for scroll position
      const x = e.clientX - rect.left + scrollX;
      const y = e.clientY - rect.top + scrollY;

      setIsBoxSelecting(true);
      setSelectionBox({
        startX: x,
        startY: y,
        currentX: x,
        currentY: y,
        additive: e.shiftKey || e.metaKey || e.ctrlKey,
      });
    },
    [phone, scrollX, scrollY],
  );

  const handleBoxSelectionMove = useCallback(
    (e: React.MouseEvent) => {
      if (!isBoxSelecting || !selectionBox) return;

      const rect = tracksRef.current?.getBoundingClientRect();
      if (!rect) return;

      const x = e.clientX - rect.left + scrollX;
      const y = e.clientY - rect.top + scrollY;

      setSelectionBox({
        ...selectionBox,
        currentX: x,
        currentY: y,
      });
    },
    [isBoxSelecting, selectionBox, scrollX, scrollY],
  );

  const handleBoxSelectionEnd = useCallback(() => {
    if (!isBoxSelecting || !selectionBox) {
      setIsBoxSelecting(false);
      setSelectionBox(null);
      return;
    }

    // Convert pixel coordinates to timeline time using current zoom level
    const minX = Math.min(selectionBox.startX, selectionBox.currentX);
    const maxX = Math.max(selectionBox.startX, selectionBox.currentX);
    const minTime = minX / pixelsPerSecond;
    const maxTime = maxX / pixelsPerSecond;
    const isMarqueeGesture =
      Math.abs(selectionBox.currentX - selectionBox.startX) > 3 ||
      Math.abs(selectionBox.currentY - selectionBox.startY) > 3;
    if (isMarqueeGesture) {
      suppressNextBackgroundClickRef.current = true;
    }

    const marqueeItems = getTimelineMarqueeSelection(
      project,
      {
        minTime,
        maxTime,
        minY: Math.min(selectionBox.startY, selectionBox.currentY),
        maxY: Math.max(selectionBox.startY, selectionBox.currentY),
      },
      getRowHeight,
    );

    if (selectionBox.additive) {
      const merged = [...selectedItems];
      for (const item of marqueeItems) {
        if (!merged.some((selected) => selected.id === item.id)) {
          merged.push(item);
        }
      }
      selectMultiple(merged);
    } else if (marqueeItems.length > 0) {
      selectMultiple(marqueeItems);
    } else {
      clearSelection();
    }

    setIsBoxSelecting(false);
    setSelectionBox(null);
  }, [
    isBoxSelecting,
    selectionBox,
    pixelsPerSecond,
    project,
    getRowHeight,
    selectMultiple,
    selectedItems,
    clearSelection,
  ]);

  useEffect(() => {
    if (!isBoxSelecting) return;

    const handleMouseUp = () => handleBoxSelectionEnd();
    document.addEventListener("mouseup", handleMouseUp);
    return () => document.removeEventListener("mouseup", handleMouseUp);
  }, [isBoxSelecting, handleBoxSelectionEnd]);

  const handleDropMedia = useCallback(
    async (trackId: string, mediaId: string, startTime: number) => {
      const result = await useProjectStore
        .getState()
        .placeMediaClip(mediaId, trackId || undefined, startTime);
      if (!result.success && result.error?.code === "INCOMPATIBLE_TYPE") {
        toast.error(
          translateNow(result.error.message),
          translateNow("Audio tracks only accept sound."),
        );
      }
    },
    [],
  );

  const moveQueue = useRef(Promise.resolve());
  const handleMoveClip = useCallback(
    (clipId: string, newStartTime: number, targetTrackId?: string) => {
      moveQueue.current = moveQueue.current.then(async () => {
        if (await moveLinkedTimelineClips(clipId, newStartTime, targetTrackId)) return;
        const store = useProjectStore.getState();
        const sourceClip = store.getClip(clipId);
        const isOverlay = Boolean(
          store.getTextClip(clipId) || store.getShapeClip(clipId) ||
          store.getSVGClip(clipId) || store.getStickerClip(clipId),
        );
        const result = targetTrackId
          ? await store.moveTimelineItem(clipId, newStartTime, targetTrackId)
          : isOverlay
            ? { success: !!store.updateOverlayClipTiming(clipId, { startTime: newStartTime }) }
            : await store.moveClip(clipId, newStartTime);
        if (result.success && sourceClip) {
          moveLinkedCaptions(useProjectStore.getState(), sourceClip, newStartTime);
        }
      }).catch((error: unknown) => {
        toast.error(translateNow("Move failed"), error instanceof Error ? error.message : translateNow("Please try again."));
      });
      return moveQueue.current;
    },
    [],
  );

  const [snapIndicatorTime, setSnapIndicatorTime] = React.useState<
    number | null
  >(null);

  const handleSnapIndicator = useCallback((time: number | null) => {
    setSnapIndicatorTime(time);
  }, []);

  const handleTrimTextClip = useCallback(
    (clipId: string, edge: "left" | "right", newTime: number) => {
      const store = useProjectStore.getState();
      const textClip = store.getTextClip(clipId);
      if (!textClip) return;
      const newDuration =
        edge === "left"
          ? Math.max(0.1, textClip.startTime + textClip.duration - newTime)
          : Math.max(0.1, newTime - textClip.startTime);
      store.updateOverlayClipTiming(clipId, {
        ...(edge === "left" ? { startTime: newTime } : {}),
        duration: newDuration,
      });
    },
    [],
  );

  const handleMoveTextClip = useCallback(
    async (clipId: string, newStartTime: number, targetTrackId?: string) => {
      await handleMoveClip(clipId, Math.max(0, newStartTime), targetTrackId);
    },
    [handleMoveClip],
  );

  const handleTrimShapeClip = useCallback(
    (clipId: string, edge: "left" | "right", newTime: number) => {
      const store = useProjectStore.getState();
      const graphicClip =
        store.getShapeClip(clipId) ||
        store.getSVGClip(clipId) ||
        store.getStickerClip(clipId);
      if (!graphicClip) return;
      const newDuration =
        edge === "left"
          ? Math.max(
              0.1,
              graphicClip.startTime + graphicClip.duration - newTime,
            )
          : Math.max(0.1, newTime - graphicClip.startTime);

      store.updateOverlayClipTiming(clipId, {
        ...(edge === "left" ? { startTime: newTime } : {}),
        duration: newDuration,
      });
    },
    [],
  );

  const trimQueue = useRef(Promise.resolve());
  const handleTrimClip = useCallback((clipId: string, edge: "left" | "right", newTime: number) => {
    trimQueue.current = trimQueue.current.then(() => trimLinkedTimelineClips(clipId, edge, newTime))
      .catch((error: unknown) => { toast.error(translateNow("Trim failed"), error instanceof Error ? error.message : translateNow("Please try again.")); });
    return trimQueue.current;
  }, []);

  const visualOrderTracks = useMemo(() => tracks, [tracks]);
  // Keep each stored row height intact; its last two pixels form the authored
  // boundary between visual and audio sections.
  const audioDividerTrackIds = useMemo(() => new Set(tracks.filter((track, index) => track.type !== "audio" && tracks[index + 1]?.type === "audio").map(track => track.id)), [tracks]);
  const isPlaying = playbackState === "playing";
  const transportDisabled = !(timelineDuration > 0) || Boolean(playbackLockedReason);

  // Façon Clipchamp : une seule rangée fine au-dessus de la règle — ciseaux
  // à gauche, transport au centre (précédent, annuler, rétablir,
  // lecture/pause, temps en minutes:secondes). Les outils avancés restent
  // accessibles par leurs raccourcis clavier (B, R, Y…) et le menu
  // contextuel ; l'aimant reste toujours activé, sans bouton.
  const timelineHeader = (
    <div className="workspace-timeline-header">
      <div className="workspace-timeline-header-side">
        <TLTool title={t("Split (S)")} onClick={handleSplit} disabled={splittableSelectedClipIds.length === 0}>
          <Scissors size={16} aria-hidden />
        </TLTool>
      </div>
      <div className="workspace-timeline-transport">
        <TLTool title={t("Go to start (Home)")} onClick={handleGoToStart} disabled={transportDisabled}>
          <PreviewTransportIcon name="start" />
        </TLTool>
        <TLTool onClick={undo} disabled={!canUndo()} title={t("Undo (⌘Z)")}>
          <Undo2 size={16} aria-hidden />
        </TLTool>
        <TLTool onClick={redo} disabled={!canRedo()} title={t("Redo (⇧⌘Z)")}>
          <Redo2 size={16} aria-hidden />
        </TLTool>
        <TLTool
          onClick={togglePlayback}
          disabled={transportDisabled}
          title={isPlaying ? t("Pause") : t("Play")}
        >
          {isPlaying ? <Pause size={16} fill="currentColor" aria-hidden /> : <PreviewTransportIcon name="play" size={16} />}
        </TLTool>
        <span ref={timeRef} className="workspace-timeline-time tabular-nums" aria-label={t("Playhead time")}>
          {formatClipchampTime(useTimelineStore.getState().playheadPosition)} / {formatClipchampTime(timelineDuration)}
        </span>
      </div>
      <div className="workspace-timeline-header-side" />
    </div>
  );

  // Façon Clipchamp : le zoom vit en bas à droite de la timeline — 4 petites
  // icônes (arrière, avant, ajuster à la fenêtre, plein écran). Le « + »
  // discret ajoute une piste en bas de la liste, comme avant.
  const timelineFooter = (
    <div className="workspace-timeline-footer">
      <ShadcnButton variant="ghost" size="sm"
        type="button"
        onClick={() => addTrack("video", undefined, { mode: "standard" })}
        className="flex h-7 items-center justify-center gap-1.5 rounded-[7px] border border-dashed border-border-strong px-2.5 text-fg-muted hover:text-fg-2 hover:border-fg-3 transition-colors"
        aria-label={t("Add track")}
      >
        <Plus size={16} aria-hidden />
      </ShadcnButton>
      <div className="workspace-timeline-zoom-controls">
        <TLTool onClick={zoomOut} title={t("Zoom out")}>
          <ZoomOut size={16} aria-hidden />
        </TLTool>
        <TLTool onClick={zoomIn} title={t("Zoom in")}>
          <ZoomIn size={16} aria-hidden />
        </TLTool>
        <TLTool onClick={() => zoomToFit(timelineDuration)} title={t("Fit timeline")}>
          <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden><path d="M5 4v16M19 4v16M8 12h8M11 9l-3 3 3 3M13 9l3 3-3 3" /></svg>
        </TLTool>
        <TLTool
          onClick={toggleTimelineMaximized}
          active={timelineMaximized}
          title={timelineMaximized ? t("Restore layout") : t("Maximize timeline (more room)")}
        >
          {timelineMaximized ? <Minimize2 size={16} aria-hidden /> : <Maximize2 size={16} aria-hidden />}
        </TLTool>
      </div>
    </div>
  );

  return (
    <div
      data-tour="timeline"
      data-phone-timeline={phone || undefined}
      className="h-full bg-tl-bg flex flex-col min-h-0 relative overflow-hidden"
    >
      {/* ── Timeline header façon Clipchamp : ciseaux + transport ── */}
      {phone ? <ShadcnPopover open={phoneOptionsOpen} onOpenChange={setPhoneOptionsOpen}>
        <PopoverTrigger asChild><ShadcnButton type="button" variant="ghost" size="icon" className="mobile-timeline-add" aria-label={t("Add media or open timeline tools")}><Plus size={20} aria-hidden /></ShadcnButton></PopoverTrigger>
        <PopoverContent side="bottom" align="end" className="mobile-timeline-options">
          {onOpenMedia && <ShadcnButton type="button" variant="secondary" className="mobile-timeline-import" onClick={() => { setPhoneOptionsOpen(false); useEditorWorkspaceStore.getState().setSection("media"); onOpenMedia(); }}><Plus size={16} aria-hidden />{t("Add media")}</ShadcnButton>}
          <TimelineRangeActions duration={project.timeline.duration} frameRate={project.settings.frameRate} />
          {timelineHeader}
        </PopoverContent>
      </ShadcnPopover> : timelineHeader}

      <div
        ref={containerRef}
        className="workspace-timeline-content flex-1 flex flex-col overflow-hidden relative"
        onClick={handleBackgroundClick}
      >
        <div className="workspace-timeline-ruler-row flex shrink-0">
          <div className="flex-1 overflow-hidden relative bg-bg-1">
            <div
              style={{
                width: `${timelineDuration * pixelsPerSecond}px`,
                transform: `translateX(${-scrollX}px)`,
              }}
            >
              <RenderStatusBar pixelsPerSecond={pixelsPerSecond} width={timelineDuration * pixelsPerSecond} />
              <TimeRuler
                duration={timelineDuration}
                phone={phone}
                rangeDuration={project.timeline.duration}
                frameRate={project.settings.frameRate}
                pixelsPerSecond={pixelsPerSecond}
                scrollX={scrollX}
                viewportWidth={viewportWidth}
                snapPoints={playheadSnapPoints}
                markers={project.timeline.markers}
                selectedMarkerId={selectedMarkerId}
                onCreateRangeMarker={(start, end) => { void addRangeMarker(start, end); }}
                onMarkerSelect={setSelectedMarkerId}
                onMarkerEdit={editMarker}
                onMarkerRemove={removeMarker}
                onMarkerUpdate={updateMarker}
                onSeek={(time) => {
                  const bridge = getPlaybackBridge();
                  bridge.scrubTo(time);
                }}
                onScrubStart={() => {
                  const bridge = getPlaybackBridge();
                  bridge.startScrubbing();
                }}
                onScrubEnd={() => {
                  const bridge = getPlaybackBridge();
                  bridge.endScrubbing();
                }}
              />
            </div>
          </div>
        </div>

        <div className="flex-1 flex overflow-hidden">
          <div
            ref={tracksRef}
            data-testid="timeline-tracks-scroll"
            data-timeline-tool={tool}
            {...navTools.handlers}
            className="workspace-timeline-scroll flex-1 bg-background relative overflow-auto custom-scrollbar"
            onScroll={(e) => {
              setScrollX(e.currentTarget.scrollLeft);
              onPhoneScroll(e.currentTarget.scrollLeft);
              const nextScrollTop = e.currentTarget.scrollTop;
              setScrollY(nextScrollTop);
            }}
            onMouseDown={handleBoxSelectionStart}
            onMouseMove={handleBoxSelectionMove}
            onDragOver={(e) => {
              e.preventDefault();
              if (draggedTrackId) {
                e.dataTransfer.dropEffect = "move";
                trackDragPointerYRef.current = e.clientY;
                return;
              }
              e.dataTransfer.dropEffect = "copy";
              const element = tracksRef.current;
              if (!element) return;
              const rect = element.getBoundingClientRect();
              const edgeSize = 56;
              const maxStep = 24;
              const horizontal =
                e.clientX < rect.left + edgeSize
                  ? -maxStep * (1 - (e.clientX - rect.left) / edgeSize)
                  : e.clientX > rect.right - edgeSize
                    ? maxStep * (1 - (rect.right - e.clientX) / edgeSize)
                    : 0;
              const vertical =
                e.clientY < rect.top + edgeSize
                  ? -maxStep * (1 - (e.clientY - rect.top) / edgeSize)
                  : e.clientY > rect.bottom - edgeSize
                    ? maxStep * (1 - (rect.bottom - e.clientY) / edgeSize)
                    : 0;
              if (horizontal || vertical) {
                element.scrollBy({ left: horizontal, top: vertical });
              }
            }}
            onDrop={async (e) => {
              e.preventDefault();

              const rect = tracksRef.current?.getBoundingClientRect();
              if (!rect) return;
              const x = e.clientX - rect.left + (tracksRef.current?.scrollLeft ?? 0) - timelineInset;
              const playheadPosition = useTimelineStore.getState().playheadPosition;
              const rawTime = Math.max(0, x / pixelsPerSecond);

              const allClips = getTimelineItemRanges(project);
              let snappedTime = rawTime;
              if (snapSettings.enabled) {
                const threshold = snapSettings.snapThreshold / pixelsPerSecond;
                let bestDist = Infinity;
                for (const clip of allClips) {
                  const clipEnd = clip.startTime + clip.duration;
                  const distToEnd = Math.abs(rawTime - clipEnd);
                  const distToStart = Math.abs(rawTime - clip.startTime);
                  if (distToEnd < threshold && distToEnd < bestDist) {
                    bestDist = distToEnd;
                    snappedTime = clipEnd;
                  }
                  if (distToStart < threshold && distToStart < bestDist) {
                    bestDist = distToStart;
                    snappedTime = clip.startTime;
                  }
                }
                if (snapSettings.snapToPlayhead) {
                  const distToPlayhead = Math.abs(rawTime - playheadPosition);
                  if (distToPlayhead < threshold && distToPlayhead < bestDist) {
                    snappedTime = playheadPosition;
                  }
                }
              }

              // External OS file drop (e.g. from Windows Explorer)
              if (e.dataTransfer.files && e.dataTransfer.files.length > 0) {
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
                        await placeMediaClip(newItem.id, undefined, snappedTime);
                        const track = useProjectStore
                          .getState()
                          .project.timeline.tracks.find(t =>
                            t.clips.some(c => c.mediaId === newItem.id)
                          );
                        if (track) {
                          toast.success(t("Added to {name}", { name: track.name }), file.name);
                        }
                      }
                    }
                  } catch (err) {
                    console.error("[Timeline] External file drop failed:", err);
                  }
                }
                return;
              }

              // Internal drag: Mon média, stock bank, disk browser, sequences.
              const payload = readTimelineDrop(e.dataTransfer) ?? readDropFromDragStore();
              if (!payload) return;
              if ("sequenceId" in payload) {
                void placeSequenceOnTimeline(payload.sequenceId, undefined, snappedTime);
                return;
              }
              if ("mediaId" in payload) {
                // Source-monitor drags only land on a track lane.
                if (payload.sourceMonitor === true) return;
                handleDropMedia("", payload.mediaId, snappedTime);
                return;
              }
              // Stock and disk drops: the file is imported first, then placed
              // where it lands, like an external file drop.
              try {
                const mediaId = await mediaIdForTimelineDrop(payload);
                if (!mediaId) return;
                handleDropMedia("", mediaId, snappedTime);
                const name =
                  "stock" in payload
                    ? payload.stock.item.title
                    : payload.browserEntry.name;
                const track = useProjectStore
                  .getState()
                  .project.timeline.tracks.find((t) =>
                    t.clips.some((c) => c.mediaId === mediaId),
                  );
                if (track) {
                  toast.success(t("Added to {name}", { name: track.name }), name);
                }
              } catch (err) {
                console.error("[Timeline] Stock or browser drop failed:", err);
              }
            }}
          >
            {project.timeline.duration === 0 && <div className="workspace-timeline-empty" aria-hidden="true"><MediaLibraryIcon name="stock-start" /><strong>{t("Drag clips here to start your sequence")}</strong><span>{t("Or use + on anything in the media bin · Press")} {keyboardShortcuts.formatShortcut("playback.markLoopStart") || keyboardShortcuts.formatShortcut("file.import")} {t("to import")}</span></div>}
            <div
              style={{ width: `${timelineDuration * pixelsPerSecond + timelineInset * 2}px`, paddingLeft: timelineInset, paddingRight: timelineInset }}
              className="workspace-timeline-lanes min-w-full min-h-full relative"
            >

              {navTools.zoomBand ? (
                <div
                  data-testid="timeline-zoom-band"
                  aria-hidden="true"
                  className="pointer-events-none absolute top-0 bottom-0 z-40 border-x border-accent bg-accent/15"
                  style={{ left: navTools.zoomBand.left + timelineInset, width: navTools.zoomBand.width }}
                />
              ) : null}
              {visualOrderTracks.map((track) => (
                <Fragment key={track.id}>
                <TrackLane
                  track={track}
                  phone={phone}
                  audioDivider={audioDividerTrackIds.has(track.id)}
                  phoneTrackScale={phoneTrackScale}
                  trackTopInset={phone ? 6 : 0}
                  allTracks={visualOrderTracks}
                  pixelsPerSecond={pixelsPerSecond}
                  selectedClipIds={laneSelectedIds.get(track.id) ?? NO_SELECTED_CLIPS}
                  textClips={textClipsByTrack.get(track.id)!}
                  shapeClips={shapeClipsByTrack.get(track.id)!}
                  graphics={graphicsByTrack.get(track.id) ?? NO_GRAPHICS}
                  trackHeights={trackHeightsMap}
                  rowHeights={rowHeightsMap}
                  timelineRef={tracksRef}
                  onSelectClip={handleSelectClip}
                  onDropMedia={handleDropMedia}
                  onMoveClip={handleMoveClip}
                  onSnapIndicator={handleSnapIndicator}
                  onTrimClip={handleTrimClip}
                  onTrimTextClip={handleTrimTextClip}
                  onMoveTextClip={handleMoveTextClip}
                  onTrimShapeClip={handleTrimShapeClip}
                  scrollX={Math.floor((phone ? phoneDecorationScroll(scrollX) : scrollX) / LANE_SCROLL_BUCKET) * LANE_SCROLL_BUCKET}
                  trackHeight={getTrackHeight(track.id, track.type, track.name)}
                  onResizeTrack={setTrackHeightById}
                  draggedTrackId={draggedTrackId}
                  onTrackDragStart={handleTrackDragStart}
                  onTrackDragOver={handleTrackDragOver}
                  onTrackDrop={handleTrackDrop}
                  onTrackDragEnd={stopTrackDrag}
                  onKeyframeSelect={handleKeyframeSelect}
                  onKeyframeMove={handleKeyframeMove}
                  onKeyframeDelete={handleKeyframeDelete}
                  selectedKeyframeIds={selectedKeyframeIds}
                  onSelectTransition={handleSelectTransition}
                  selectedTransitionId={selectedTransitionId}
                />
                {!phone && automationLaneTracks[track.id] ? (
                  <TrackAutomationRows track={track} pixelsPerSecond={pixelsPerSecond} width={Math.max(1, timelineDuration * pixelsPerSecond)} />
                ) : null}
                </Fragment>
              ))}

              <div
                aria-hidden="true"
                style={{ height: ADD_TRACK_ROW_HEIGHT }}
              />

              <BeatMarkerOverlay
                pixelsPerSecond={pixelsPerSecond}
                scrollX={scrollX}
                viewportWidth={viewportWidth}
                totalHeight={totalTracksHeight}
                originX={timelineInset}
              />

              {project.timeline.markers.map((marker) => (
                <MarkerIndicator
                  key={marker.id}
                  marker={marker}
                  pixelsPerSecond={pixelsPerSecond}
                  scrollX={-timelineInset}
                  selected={selectedMarkerId === marker.id}
                  frameRate={project.settings.frameRate}
                  onSeek={(time) => {
                    const bridge = getPlaybackBridge();
                    bridge.scrubTo(time);
                  }}
                  onSelect={setSelectedMarkerId}
                  onEdit={editMarker}
                  onRemove={removeMarker}
                  onUpdate={updateMarker}
                />
              ))}

              {snapIndicatorTime !== null && (
                <div
                  className="absolute top-0 bottom-0 w-px bg-yellow-400 z-30 pointer-events-none"
                  style={{ left: `${snapIndicatorTime * pixelsPerSecond + timelineInset}px` }}
                >
                  <div className="absolute -top-1 left-1/2 -translate-x-1/2 w-2 h-2 bg-yellow-400 rounded-full" />
                </div>
              )}

              {isBoxSelecting && selectionBox && (
                <div
                  className="absolute border-2 border-primary bg-primary/10 pointer-events-none z-40"
                  style={{
                    left:
                      Math.min(selectionBox.startX, selectionBox.currentX) + timelineInset,
                    top:
                      Math.min(selectionBox.startY, selectionBox.currentY),
                    width: Math.abs(
                      selectionBox.currentX - selectionBox.startX,
                    ),
                    height: Math.abs(
                      selectionBox.currentY - selectionBox.startY,
                    ),
                  }}
                />
              )}
            </div>
          </div>
        </div>

        {!phone && timelineFooter}
        {!phone && <RemotePlayheads pixelsPerSecond={pixelsPerSecond} scrollX={scrollX} headerOffset={0} />}
        <Playhead
          pixelsPerSecond={pixelsPerSecond}
          scrollX={scrollX}
          headerOffset={0}
          phone={phone}
          phoneHeight={Math.max(166, totalTracksHeight + 6)}
        />
      </div>
      {phone && project.timeline.duration > 0 && selectedClipIds.length === 0 && <div className="mobile-timeline-hint" style={{ top: Math.max(200, totalTracksHeight + 40) }}>{t("Tap a clip to edit it · Pinch to zoom")}</div>}
      {!compact && <StereoOutputMeters />}
    </div>
  );
};
