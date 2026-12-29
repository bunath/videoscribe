import { useLatch } from "./use-latch";
import { usePhoneEditor } from "../../hooks/usePhoneEditor";
import { MobileEditorHeader } from "./mobile/MobileEditorHeader";
import "./mobile/mobile-editor.css";
import { useAIConnectionStore } from "../../stores/ai-connection-store";
import { useEditorWorkspaceStore } from "../../stores/editor-workspace-store";
import { DesktopExportButton } from "../../desktop/editor/DesktopExportButton";
import { WindowControls } from "../../desktop/shell/WindowControls";
import { Button as ShadcnButton, DropdownMenu, DropdownMenuCheckboxItem, DropdownMenuContent, DropdownMenuLabel, DropdownMenuTrigger, Input } from "@openreel/ui";
import { EditorHeaderIcon } from "./EditorHeaderIcon";
import { EditorExportControl } from "./EditorExportControl";
import { getQuickExportPresets, type QuickExportPresetId, type QuickVideoExportSettings } from "../../services/quick-export-presets";
import { cacheScribeMediaForExport, type ScribeExportMediaCache } from "../../services/scribe-export-media";
import { WorkspaceSaveStatus } from "./WorkspaceSaveStatus";
import { EditorMenuBar } from "./EditorMenuBar";
import React, { lazy, Suspense, useCallback, useState, useEffect, useMemo, useRef } from "react";
import { X, ChevronDown, Share2, Pencil } from "@/icons/lucide-compat";
import { useProjectStore } from "../../stores/project-store";
import { useUIStore } from "../../stores/ui-store";
import { useTimelineStore } from "../../stores/timeline-store";
import {
  projectForSequence,
  trackHasAudioItems,
  type VideoExportSettings,
} from "@openreel/core";
import { ExportQueueButton, ExportQueuePanel } from "./ExportQueuePanel";
import { addDialogExportToQueue, isExportQueueBusy } from "../../stores/export-queue-store";
import { getUseExportPreviews } from "../../services/export-queue/export-queue-activity";
import { deriveSourceExportMatch } from "../../services/export-source-match";
import { useExportRunner, extForFormat, exportFilename, type ExportDeliveryMode } from "../../services/export-runner";
import { formatBytes } from "../../services/video-compressor";
import { HistoryPanel } from "./inspector/HistoryPanel";
import { CollaboratorAvatars } from "./CollaboratorAvatars";
import { connectionOf, useCollabStore } from "../../services/collab/collab-store";
import { useSettingsStore } from "../../stores/settings-store";
import { toast } from "../../stores/notification-store";
import { useAnalytics, AnalyticsEvents } from "../../hooks/useAnalytics";
import { useT } from "@openreel/i18n/react";
import { translateNow } from "@openreel/i18n/translate";
import { isScribeEmbedded } from "../../scribe-embed";

// Dialogs that only open on demand stay out of the editor chunk (bundle-budgets.json).
// Settings (API keys, MCP, watch folders, render cache) is not a first-paint feature: its chunk loads the first time it opens.
const SettingsDialog = lazy(() => import("./settings/SettingsDialog").then((m) => ({ default: m.SettingsDialog })));
const AIConnectionDialog = lazy(() => import("./chat/AIConnectionDialog").then((m) => ({ default: m.AIConnectionDialog })));
const CompressDialog = lazy(() => import("./CompressDialog").then((m) => ({ default: m.CompressDialog })));
const CollaborationDialog = lazy(() => import("./CollaborationDialog").then((m) => ({ default: m.CollaborationDialog })));
const ExportDialog = lazy(() => import("./ExportDialog").then((m) => ({ default: m.ExportDialog })));
const ScreenRecorder = lazy(() => import("./ScreenRecorder").then((m) => ({ default: m.ScreenRecorder })));
const ProjectPackageDialog = lazy(() => import("./ProjectPackageDialog").then((m) => ({ default: m.ProjectPackageDialog })));
const SCRIBE_STUDENT_MODE = isScribeEmbedded();

// Façon Clipchamp : le bouton Taille change le format du projet via le
// mécanisme existant updateSettings (une seule étape d'annulation, les
// graphiques sont mis à l'échelle). Mêmes presets que le menu « Aspect ratio »
// de l'aperçu, plus le 2:3 (1000×1500, preset Pinterest).
const SIZE_PRESETS: Array<{ label: string; width: number; height: number }> = [
  { label: "16:9", width: 1920, height: 1080 },
  { label: "9:16", width: 1080, height: 1920 },
  { label: "1:1", width: 1080, height: 1080 },
  { label: "4:5", width: 1080, height: 1350 },
  { label: "4:3", width: 1440, height: 1080 },
  { label: "21:9", width: 2560, height: 1080 },
  { label: "2:3", width: 1000, height: 1500 },
];


export const Toolbar: React.FC = () => {
  const t = useT();
  const [scribeExportOpen, setScribeExportOpen] = useState(false);
  const scribeExportOpenRef = useRef(false);
  useEffect(() => {
    scribeExportOpenRef.current = scribeExportOpen;
  }, [scribeExportOpen]);
  const [scribeMediaPreparation, setScribeMediaPreparation] = useState<{ percent: number; currentName: string; currentBytes: number; totalBytes: number } | null>(null);
  const [scribeExportError, setScribeExportError] = useState("");
  const [pendingScribeExportHeight, setPendingScribeExportHeight] = useState<480 | 720 | 1080 | null>(null);
  const scribeExportMediaCache = useRef<ScribeExportMediaCache | null>(null);
  const phone = usePhoneEditor();
  const isDesktop = typeof window !== "undefined" && window.openreel?.platform === "desktop";
  const nativePlatform = /Mac/i.test(navigator.platform) ? "darwin" : /Win/i.test(navigator.platform) ? "win32" : "linux";
  const project = useProjectStore((state) => state.project);
  const updateSettings = useProjectStore((state) => state.updateSettings);
  const handleSizeChange = useCallback((preset: { label: string; width: number; height: number }) => {
    if (preset.width === project.settings.width && preset.height === project.settings.height) return;
    if (useUIStore.getState().exportState.isExporting) return;
    void updateSettings({ width: preset.width, height: preset.height });
  }, [project.settings.width, project.settings.height, updateSettings]);
  const loopStart = useTimelineStore((state) => state.loopStart);
  const loopEnd = useTimelineStore((state) => state.loopEnd);
  const renameProject = useProjectStore((state) => state.renameProject);
  const setGlobalExportState = useUIStore((state) => state.setExportState);
  const activeModal = useUIStore((state) => state.activeModal);
  const closeModal = useUIStore((state) => state.closeModal);
  const isExportDialogOpen = activeModal === "export";
  const openExportDialog = useCallback(() => {
    if (useUIStore.getState().exportState.isExporting) return;
    if (SCRIBE_STUDENT_MODE) { setScribeExportOpen(true); return; }
    if (window.openreel?.platform === "desktop") window.dispatchEvent(new CustomEvent("openreel:menu:export"));
    else useUIStore.getState().openModal("export");
  }, []);
  const aiMode = useUIStore((s) => s.panels.agentChat?.visible ?? false);
  const [isCompressOpen, setIsCompressOpen] = useState(false);
  // Dialogs are fetched the first time they open and then stay mounted so their close animation still plays.
  const aiConnectionOpen = useEditorWorkspaceStore((s) => s.aiConnectionOpen);
  const collabOpen = useCollabStore((s) => s.dialogOpen);
  const aiConnectionLatched = useLatch(aiConnectionOpen);
  const compressLatched = useLatch(isCompressOpen);
  const collabLatched = useLatch(collabOpen);
  const settingsLatched = useLatch(useSettingsStore((state) => state.settingsOpen));
  const [isShareOpen, setIsShareOpen] = useState(false);
  const collabConnection = useCollabStore((state) => connectionOf(state.snapshot));
  const openCollabDialog = useCollabStore((state) => state.openDialog);
  const importMedia = useProjectStore((state) => state.importMedia);
  // Export renders the chosen sequence (default: the active one) as if it were open.
  const exportSequenceId = useUIStore((state) => state.exportSequenceId);
  const exportProject = useMemo(
    () => (exportSequenceId && exportSequenceId !== project.activeSequenceId ? projectForSequence(project, exportSequenceId) ?? project : project),
    [project, exportSequenceId],
  );
  useEffect(() => {
    if (exportSequenceId && !project.sequences?.some((sequence) => sequence.id === exportSequenceId)) useUIStore.getState().setExportSequenceId(null);
  }, [project.sequences, exportSequenceId]);
  const sourceMatch = useMemo(() => deriveSourceExportMatch(exportProject), [exportProject]);
  const projectHasAudio = useMemo(
    () => exportProject.timeline.tracks.some((track) => trackHasAudioItems(exportProject, track.id)),
    [exportProject],
  );
  const hasTimelineContent = (exportProject.timeline?.duration ?? 0) > 0;
  // The chosen sequence only lasts for one export: opening the dialog or switching tabs starts over.
  useEffect(() => {
    useUIStore.getState().setExportSequenceId(null);
  }, [project.activeSequenceId, isExportDialogOpen]);
  const { track } = useAnalytics();

  // Local editable project name (committed onBlur / Enter)
  const [projectNameDraft, setProjectNameDraft] = useState(project.name);
  const projectNameInputRef = useRef<HTMLInputElement>(null);
  const cancelProjectNameCommit = useRef(false);
  useEffect(() => {
    setProjectNameDraft(project.name);
  }, [project.name]);

  const commitProjectName = useCallback(() => {
    if (cancelProjectNameCommit.current) {
      cancelProjectNameCommit.current = false;
      return;
    }
    const next = projectNameDraft.trim();
    if (next && next !== project.name) {
      void renameProject(next);
    } else {
      setProjectNameDraft(project.name);
    }
  }, [projectNameDraft, project.name, renameProject]);

  const handleExported = useCallback(
    (videoSettings: Partial<VideoExportSettings>) => {
      track(AnalyticsEvents.PROJECT_EXPORTED, {
        format: videoSettings.format ?? "mp4",
        codec: videoSettings.codec ?? "h264",
        width: videoSettings.width ?? project.settings.width,
        height: videoSettings.height ?? project.settings.height,
        frameRate: videoSettings.frameRate ?? project.settings.frameRate,
        duration: project.timeline?.duration ?? 0,
      });
    },
    [project, track],
  );

  const {
    state: exportState,
    runExport,
    runAudioExport,
    showSavePicker,
    markComplete,
    beginExport,
    finishExportSoon,
    failExport,
    cancel: handleCancelExport,
    resetError,
    downloadExport,
    resetExport,
  } = useExportRunner({ project: exportProject, onExported: handleExported });

  useEffect(() => {
    setGlobalExportState({
      isExporting: exportState.isExporting,
      progress: exportState.progress,
      phase: exportState.phase,
    });
  }, [exportState.isExporting, exportState.progress, exportState.phase, setGlobalExportState]);

  const handleQuickExport = useCallback(async (id: QuickExportPresetId) => {
    if (!hasTimelineContent || useUIStore.getState().exportState.isExporting) return;
    if (isDesktop) {
      window.dispatchEvent(new CustomEvent("openreel:menu:quick-export", { detail: { preset: id } }));
      return;
    }
    const preset = getQuickExportPresets(exportProject.settings).find(entry => entry.id === id);
    if (!preset) return;
    try {
      const ext = preset.kind === "audio" ? preset.extension : extForFormat(preset.settings.format ?? "mp4", preset.settings.codec);
      const writable = await showSavePicker(exportFilename(project.name, ext), ext, { delivery: "download" });
      beginExport(writable);
      if (preset.kind === "audio") {
        await runAudioExport(preset.settings, writable);
        markComplete();
        track(AnalyticsEvents.PROJECT_EXPORTED, { format: preset.extension, duration: project.timeline.duration });
      } else {
        await runExport(preset.settings, ext, writable);
      }
      finishExportSoon();
    } catch (error) {
      failExport(error);
    }
  }, [hasTimelineContent, isDesktop, project, exportProject.settings, showSavePicker, beginExport, runAudioExport, markComplete, track, runExport, finishExportSoon, failExport]);

  const releaseScribeExportMedia = useCallback(async () => {
    const cache = scribeExportMediaCache.current;
    if (!cache) return;
    scribeExportMediaCache.current = null;
    const cachedIds = new Set(cache.files.keys());
    useProjectStore.setState((current) => ({
      project: {
        ...current.project,
        mediaLibrary: {
          ...current.project.mediaLibrary,
          items: current.project.mediaLibrary.items.map((item) => cachedIds.has(item.id)
            ? { ...item, blob: null, fileHandle: null }
            : item),
        },
      },
    }));
    await cache.cleanup();
  }, []);

  const runScribeQuickExport = useCallback(async (maxHeight: 480 | 720 | 1080) => {
    if (!hasTimelineContent || useUIStore.getState().exportState.isExporting) return;
    const source = exportProject.settings;
    const scale = Math.min(1, maxHeight / source.height);
    const even = (value: number) => Math.max(2, Math.floor(value / 2) * 2);
    const settings: QuickVideoExportSettings = {
      width: even(source.width * scale), height: even(source.height * scale),
      frameRate: source.frameRate, format: "mp4", codec: "h264",
      bitrate: maxHeight === 480 ? 2500 : maxHeight === 720 ? 5500 : 12000,
      quality: maxHeight === 480 ? 72 : maxHeight === 720 ? 82 : 90,
    };
    try {
      const writable = await showSavePicker(exportFilename(project.name, "mp4"), "mp4", { delivery: isDesktop ? "file" : "download" });
      beginExport(writable);
      await runExport(settings, "mp4", writable);
      // The dialog stays open: the finished export is offered for PC download
      // from here, and closing the dialog resets the export state. When the
      // dialog was closed during the export, fall back to the timed reset.
      if (!scribeExportOpenRef.current) finishExportSoon();
    } catch (error) {
      setScribeExportError(error instanceof Error ? error.message : String(error));
      failExport(error);
    } finally {
      await releaseScribeExportMedia();
      setScribeMediaPreparation(null);
    }
  }, [hasTimelineContent, exportProject.settings, project.name, showSavePicker, isDesktop, beginExport, runExport, finishExportSoon, failExport, releaseScribeExportMedia]);

  const closeScribeExportDialog = useCallback(() => {
    resetExport();
    setScribeExportOpen(false);
    setScribeExportError("");
  }, [resetExport]);

  const handleScribeQuickExport = useCallback(async (maxHeight: 480 | 720 | 1080) => {
    if (!hasTimelineContent || useUIStore.getState().exportState.isExporting || scribeMediaPreparation || pendingScribeExportHeight !== null) return;
    setScribeExportError("");
    const usedMediaIds = new Set(exportProject.timeline.tracks.flatMap((track) => track.clips.map((clip) => clip.mediaId)));
    const usedMedia = exportProject.mediaLibrary.items.filter((item) => usedMediaIds.has(item.id));
    const toCache = usedMedia.filter((item) => !item.blob && item.originalUrl);
    const unavailable = usedMedia.filter((item) => !item.blob && !item.originalUrl);
    if (unavailable.length) {
      setScribeExportError(`Média indisponible : ${unavailable.map((item) => item.name).slice(0, 3).join(", ")}.`);
      return;
    }
    if (!toCache.length) { void runScribeQuickExport(maxHeight); return; }
    if (scribeExportMediaCache.current) {
      setScribeExportError("Un transfert média est déjà en cours.");
      return;
    }

    const totalBytes = toCache.reduce((sum, item) => sum + (item.metadata.fileSize || 0), 0);
    setScribeMediaPreparation({ percent: 0, currentName: toCache[0].name, currentBytes: 0, totalBytes });
    try {
      const cache = await cacheScribeMediaForExport(toCache.map((item) => ({
        id: item.id,
        name: item.name,
        url: item.originalUrl!,
        size: item.metadata.fileSize,
      })), (progress) => {
        setScribeMediaPreparation({
          percent: progress.totalBytes > 0 ? Math.min(100, Math.floor(progress.doneBytes / progress.totalBytes * 100)) : 0,
          currentName: progress.currentName,
          currentBytes: progress.currentBytes,
          totalBytes: progress.totalBytes,
        });
      });
      scribeExportMediaCache.current = cache;
      useProjectStore.setState((current) => ({
        project: {
          ...current.project,
          mediaLibrary: {
            ...current.project.mediaLibrary,
            items: current.project.mediaLibrary.items.map((item) => cache.files.has(item.id)
              ? { ...item, blob: cache.files.get(item.id)!, fileHandle: null, isPlaceholder: false }
              : item),
          },
        },
      }));
      setPendingScribeExportHeight(maxHeight);
    } catch (error) {
      setScribeExportError(error instanceof Error ? error.message : String(error));
      setScribeMediaPreparation(null);
    }
  }, [hasTimelineContent, scribeMediaPreparation, pendingScribeExportHeight, exportProject.timeline.tracks, exportProject.mediaLibrary.items, runScribeQuickExport]);

  useEffect(() => {
    if (pendingScribeExportHeight === null || !scribeExportMediaCache.current) return;
    const ready = [...scribeExportMediaCache.current.files].every(([id, file]) =>
      project.mediaLibrary.items.some((item) => item.id === id && item.blob === file),
    );
    if (!ready) return;
    const height = pendingScribeExportHeight;
    setPendingScribeExportHeight(null);
    void runScribeQuickExport(height);
  }, [pendingScribeExportHeight, project, runScribeQuickExport]);

  const handleCustomExport = useCallback(
    async (settings: VideoExportSettings, delivery: ExportDeliveryMode = window.openreel?.platform === "desktop" ? "file" : "download") => {
      closeModal();
      if (!hasTimelineContent) return;
      // The encoder is busy with a queued job: line this export up behind it.
      if (isExportQueueBusy()) {
        addDialogExportToQueue(settings, { presetLabel: "Custom", usePreviews: getUseExportPreviews(), sequenceId: exportSequenceId });
        return;
      }

      try {
        const ext = extForFormat(settings.format);
        const writable = await showSavePicker(exportFilename(project.name, ext), ext, { delivery });

        beginExport(writable);

        const needsUpscaling =
          settings.width > exportProject.settings.width ||
          settings.height > exportProject.settings.height;

        const exportSettings: Partial<VideoExportSettings> = {
          ...settings,
          upscaling:
            settings.upscaling?.enabled && needsUpscaling
              ? settings.upscaling
              : undefined,
        };

        await runExport(exportSettings, ext, writable);

        track(AnalyticsEvents.PROJECT_EXPORTED, {
          format: settings.format,
          codec: settings.codec,
          width: settings.width,
          height: settings.height,
          frameRate: settings.frameRate,
          duration: project.timeline?.duration ?? 0,
          exportType: "custom",
          upscaling: settings.upscaling?.enabled ?? false,
        });

        finishExportSoon();
      } catch (error) {
        failExport(error);
      } finally {
        useUIStore.getState().setExportSequenceId(null);
      }
    },
    [project, exportProject, exportSequenceId, hasTimelineContent, closeModal, track, runExport, showSavePicker, beginExport, finishExportSoon, failExport],
  );


  const handleRecordingComplete = useCallback(
    async (screenBlob: Blob, webcamBlob?: Blob) => {
      if (!screenBlob || screenBlob.size === 0) {
        toast.error(
          translateNow("Recording failed"),
          translateNow("No video data was captured. Please try again."),
        );
        return;
      }

      const timestamp = new Date()
        .toISOString()
        .slice(0, 19)
        .replace(/[:-]/g, "");
      let importCount = 0;
      const errors: string[] = [];

      const screenFile = new File([screenBlob], `Screen_${timestamp}.webm`, {
        type: screenBlob.type || "video/webm",
      });
      const screenResult = await importMedia(screenFile, undefined, { recordedTake: "screen" });
      if (screenResult.success) {
        importCount++;
      } else {
        errors.push(
          screenResult.error?.message || "Failed to import screen recording",
        );
      }

      if (webcamBlob && webcamBlob.size > 0) {
        const webcamFile = new File([webcamBlob], `Webcam_${timestamp}.webm`, {
          type: webcamBlob.type || "video/webm",
        });
        const webcamResult = await importMedia(webcamFile, undefined, { recordedTake: "webcam" });
        if (webcamResult.success) {
          importCount++;
        } else {
          errors.push(
            webcamResult.error?.message || "Failed to import webcam recording",
          );
        }
      }

      if (importCount > 0) {
        toast.success(
          translateNow(importCount === 1 ? "{count} recording imported!" : "{count} recordings imported!", { count: importCount }),
          webcamBlob && webcamBlob.size > 0
            ? translateNow("Screen and webcam added to assets. Use the timeline to composite them.")
            : translateNow("Screen recording added to assets."),
        );
      } else if (errors.length > 0) {
        toast.error(translateNow("Import failed"), errors.join(". "));
      }
    },
    [importMedia],
  );

  return (
    <header data-scribe-student={SCRIBE_STUDENT_MODE ? "true" : undefined} className={`${phone ? "mobile-editor-header" : "workspace-topbar flex items-center border-b border-border bg-bg-1"} shrink-0 z-30 relative ${isDesktop ? `workspace-native-${nativePlatform}` : ""}`} style={isDesktop ? { WebkitAppRegion: "drag" } as React.CSSProperties : undefined}>
      {aiConnectionLatched && (
        <Suspense fallback={null}>
          <AIConnectionDialog />
        </Suspense>
      )}
      {phone ? <MobileEditorHeader
        onAI={() => useUIStore.getState().setPanelVisible("agentChat", true)}
        onExport={() => { if (exportState.isExporting) handleCancelExport(); else { if (exportState.error) resetError(); openExportDialog(); } }}
        exportLabel={exportState.isExporting ? `${Math.round(exportState.progress)}%` : exportState.error ? "Retry" : exportState.complete ? "Saved" : "Export"}
        exportDisabled={exportState.complete}
        exportControl={isDesktop ? <span className="mobile-native-export"><DesktopExportButton compact /></span> : <EditorExportControl
          state={exportState} disabled={false} compact onOpen={openExportDialog} onCancel={handleCancelExport} onDismissError={resetError} />}
        menu={<EditorMenuBar onExport={openExportDialog} onQuickExport={handleQuickExport} onCompress={() => setIsCompressOpen(true)}/>}
      /> : <>{/* Façon Clipchamp : pas de logo dans la barre du haut, juste le
          nom du projet (avec crayon pour renommer et nuage de sauvegarde),
          puis Taille / Partager / Exporter. */}
      <div className="workspace-project">
        <Input ref={projectNameInputRef} aria-label={t("Project name")} value={projectNameDraft} onChange={(e) => setProjectNameDraft(e.target.value)}
          onBlur={commitProjectName}
          onKeyDown={(e) => { if (e.key === "Enter") e.currentTarget.blur(); else if (e.key === "Escape") { cancelProjectNameCommit.current = true; setProjectNameDraft(project.name); e.currentTarget.blur(); } }} />
        <ShadcnButton variant="ghost" size="icon-sm" type="button" aria-label={t("Rename project")} title={t("Rename project")} onClick={() => { projectNameInputRef.current?.focus(); projectNameInputRef.current?.select(); }}><Pencil size={14} aria-hidden /></ShadcnButton>
        <WorkspaceSaveStatus compact />
      </div>
      <div className="workspace-actions">
        {!SCRIBE_STUDENT_MODE && <div role="group" aria-label={t("Editing mode")} className="workspace-mode">
          <ShadcnButton variant="ghost" aria-pressed={!aiMode} onClick={() => useUIStore.getState().setPanelVisible("agentChat", false)}>{t("Manual")}</ShadcnButton>
          <ShadcnButton variant="ghost" aria-pressed={aiMode} onClick={() => { const c = useAIConnectionStore.getState(); if (!c.model.trim() || (!c.apiKey && c.provider !== "compatible")) useEditorWorkspaceStore.getState().setAIConnectionOpen(true); else useUIStore.getState().setPanelVisible("agentChat", true); }}><EditorHeaderIcon kind="ai" /> {t("AI assist")}</ShadcnButton>
        </div>}
        {/* Annuler/rétablir façon Clipchamp : dans l'en-tête de la timeline,
            pas dans la barre du haut. */}
        {!SCRIBE_STUDENT_MODE && <ExportQueueButton className="workspace-queue h-7 w-7 text-fg-2" />}
        {!SCRIBE_STUDENT_MODE && <CollaboratorAvatars compact />}
        {!SCRIBE_STUDENT_MODE && <ShadcnButton variant="ghost" className="workspace-collab" data-testid="collab-button" data-connection={collabConnection} aria-label={t("Collaborate")} title={t("Edit this project with other people")} onClick={openCollabDialog}>
          {collabConnection === "off" ? t("Collaborate") : collabConnection === "live" ? t("Live") : collabConnection === "offline" ? t("Offline") : t("Joining…")}
        </ShadcnButton>}
        {!SCRIBE_STUDENT_MODE && <ShadcnButton variant="secondary" className="workspace-share bg-bg-1 border-border rounded-lg" title={t("Back up or package this project")} aria-label={t("Project backup")} onClick={() => setIsShareOpen(true)}>{t("Backup")}</ShadcnButton>}
        {/* Taille façon Clipchamp : choix du format du projet (16:9 par défaut). */}
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <ShadcnButton variant="secondary" type="button" data-testid="toolbar-size-button" className="workspace-share bg-bg-1 border-border rounded-lg" aria-label={t("Size")} title={t("Project format")}>{t("Size")} <ChevronDown size={14} aria-hidden /></ShadcnButton>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end" className="w-[220px]">
            <DropdownMenuLabel>{t("Project format")}</DropdownMenuLabel>
            {SIZE_PRESETS.map((preset) => (
              <DropdownMenuCheckboxItem
                key={preset.label}
                checked={preset.width === project.settings.width && preset.height === project.settings.height}
                onCheckedChange={() => handleSizeChange(preset)}
              >
                {t(preset.label)} · {preset.width}×{preset.height}
              </DropdownMenuCheckboxItem>
            ))}
          </DropdownMenuContent>
        </DropdownMenu>
        {/* Partager façon Clipchamp. Il n'existe pas d'action de partage vidéo côté
            éditeur : le partage de la vidéo se fait dans Scribe, après l'export.
            Ce bouton partage le projet lui-même, sous forme de paquet portable
            (.oreelpack) à envoyer à quelqu'un — l'action la plus proche qui
            existe (même dialogue que « Backup » hors Scribe). */}
        {SCRIBE_STUDENT_MODE && <ShadcnButton variant="secondary" type="button" data-testid="toolbar-share-button" className="workspace-share bg-bg-1 border-border rounded-lg" aria-label={t("Share")} title={t("Share this project")} onClick={() => setIsShareOpen(true)}><Share2 size={14} aria-hidden /> {t("Share")}</ShadcnButton>}
        {/* Export */}
        {isDesktop ? <DesktopExportButton /> : <EditorExportControl
          state={exportState} disabled={false} onOpen={openExportDialog}
          onCancel={handleCancelExport} onDismissError={resetError} />}
      </div>

      {isDesktop && <WindowControls platform={nativePlatform} />}
      </>}
      {/* ─── Auxiliary popups & dialogs ───────────────────────── */}
      {compressLatched && (
        <Suspense fallback={null}>
          <CompressDialog
            isOpen={isCompressOpen}
            onClose={() => setIsCompressOpen(false)}
          />
        </Suspense>
      )}
      <Suspense fallback={null}>
      <ExportDialog
        isOpen={isExportDialogOpen}
        onClose={closeModal}
        onExport={handleCustomExport}
        onExportAudio={(id) => { void handleQuickExport(id); }}
        onAddToQueue={(settings, meta) => { addDialogExportToQueue(settings, { ...meta, sequenceId: exportSequenceId }); }}
        duration={exportProject.timeline?.duration ?? 0}
        projectWidth={exportProject.settings?.width ?? 1920}
        projectHeight={exportProject.settings?.height ?? 1080}
        frameRate={exportProject.settings?.frameRate ?? 30}
        sourceMatch={sourceMatch}
        hasAudio={projectHasAudio}
        markedRange={loopEnd > loopStart && exportProject === project ? { startTime: loopStart, endTime: loopEnd } : null}
      />
      </Suspense>

      {SCRIBE_STUDENT_MODE && scribeExportOpen && (
        <div className="scribe-video-export-backdrop" onMouseDown={(event) => { if (event.target === event.currentTarget && !scribeMediaPreparation && pendingScribeExportHeight === null) closeScribeExportDialog(); }}>
          <section className="scribe-video-export-dialog" role="dialog" aria-modal="true" aria-labelledby="scribe-video-export-title">
            <div className="scribe-video-export-heading">
              <span className="scribe-video-export-kicker">SCRIBE · MONTAGE</span>
              <h2 id="scribe-video-export-title">Exporter la vidéo</h2>
              <p>Choisis une qualité MP4. L’export respecte le format de ton projet.</p>
            </div>
            <div className="scribe-video-export-options">
              {([
                [480, "480p", "Brouillon léger", "Rapide à partager"],
                [720, "720p", "HD", "Bon équilibre qualité / poids"],
                [1080, "1080p", "Full HD", "Meilleure qualité"],
              ] as const).map(([height, title, detail, note]) => (
                <ShadcnButton key={height} variant="outline" disabled={!hasTimelineContent || exportState.isExporting || !!scribeMediaPreparation || pendingScribeExportHeight !== null}
                  className="scribe-video-export-option" onClick={() => { void handleScribeQuickExport(height); }}>
                  <strong>{title}</strong><span>{detail}</span><small>{note}</small>
                </ShadcnButton>
              ))}
            </div>
            {scribeMediaPreparation && <div className="scribe-video-export-preparation" role="status">
              <div><span>Préparation locale · {scribeMediaPreparation.percent}%</span><strong>{scribeMediaPreparation.currentName}</strong></div>
              <div className="scribe-video-export-progress-track"><i style={{ width: `${scribeMediaPreparation.percent}%` }} /></div>
              <small>{Math.round(scribeMediaPreparation.currentBytes / 1024 / 1024)} Mio reçus pour ce média · {Math.round(scribeMediaPreparation.totalBytes / 1024 / 1024)} Mio au total. Le transfert reste sur ce poste.</small>
            </div>}
            {pendingScribeExportHeight !== null && <p className="scribe-video-export-progress" role="status">Préparation de la timeline pour l’export…</p>}
            {exportState.isExporting && <p className="scribe-video-export-progress" role="status">Export MP4 vers le dossier Scribe · {Math.round(exportState.progress)} %</p>}
            {exportState.complete && exportState.downloadable && (
              <div className="scribe-video-export-success" role="status">
                <strong>Vidéo enregistrée dans Scribe.</strong>
                <p>{exportState.downloadable.filename} · {formatBytes(exportState.downloadable.size)}</p>
                <ShadcnButton onClick={() => { void downloadExport(); }}>Télécharger sur mon PC</ShadcnButton>
                {exportState.downloadError && <p className="scribe-video-export-error" role="alert">{exportState.downloadError}</p>}
              </div>
            )}
            {exportState.complete && exportState.downloadedFilename && (
              <p className="scribe-video-export-progress" role="status">Téléchargement lancé : {exportState.downloadedFilename}</p>
            )}
            {scribeExportError && <p className="scribe-video-export-error" role="alert">{scribeExportError}</p>}
            {!hasTimelineContent && <p className="scribe-video-export-progress">Ajoute d’abord un média ou un titre sur la timeline.</p>}
            <div className="scribe-video-export-footer">
              <ShadcnButton variant="ghost" disabled={!!scribeMediaPreparation || pendingScribeExportHeight !== null} onClick={() => closeScribeExportDialog()}>Fermer</ShadcnButton>
              <ShadcnButton variant="ghost" disabled={!!scribeMediaPreparation || pendingScribeExportHeight !== null} onClick={() => { closeScribeExportDialog(); useUIStore.getState().openModal("export"); }}>Options avancées</ShadcnButton>
            </div>
          </section>
        </div>
      )}

      <ExportQueuePanel />

      <Suspense fallback={null}>
        <ScreenRecorder
          isOpen={activeModal === "recorder"}
          onClose={closeModal}
          onRecordingComplete={handleRecordingComplete}
        />
      </Suspense>

      {settingsLatched && (
        <Suspense fallback={null}>
          <SettingsDialog />
        </Suspense>
      )}
      {collabLatched && (
        <Suspense fallback={null}>
          <CollaborationDialog />
        </Suspense>
      )}
      {isShareOpen && (
        <Suspense fallback={null}>
          <ProjectPackageDialog onClose={() => setIsShareOpen(false)} />
        </Suspense>
      )}

      {activeModal === "history" && (
        <>
          <div
            className="fixed inset-0 bg-black/20 z-40"
            onClick={closeModal}
          />
          <div className="fixed top-topbar right-0 bottom-0 w-80 bg-bg-1 border-l border-border z-50 shadow-lg animate-in slide-in-from-right duration-200">
            <div className="flex items-center justify-between p-3 border-b border-border">
              <span className="font-bold text-sm text-fg">
                {t("Action history")}
              </span>
              <ShadcnButton variant="ghost" size="icon-sm" onClick={closeModal} type="button" aria-label={t("Close action history")} title={t("Close action history")} className="inline-flex shrink-0 items-center justify-center outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:pointer-events-none disabled:opacity-50 h-7 w-7 bg-transparent p-1.5 rounded hover:bg-hover text-fg-3 hover:text-fg transition-colors">
                {<X size={14} aria-hidden />}
              </ShadcnButton>
            </div>
            <div className="h-[calc(100%-49px)]">
              <HistoryPanel />
            </div>
          </div>
        </>
      )}
    </header>
  );
};
