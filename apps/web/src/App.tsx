import {
  useEffect,
  useCallback,
  useRef,
  useState,
  lazy,
  Suspense,
} from "react";
import { ToastContainer } from "./components/Toast";
import { MobileBlocker } from "./components/MobileBlocker";
import { WelcomeScreen } from "./components/welcome";
import { useUIStore } from "./stores/ui-store";
import { useProjectStore } from "./stores/project-store";
import { useOnboardingStore } from "./stores/onboarding-store";
import { isDesktopRuntime } from "./components/onboarding/shell/useOnboardingGate";
import { useRouter } from "./hooks/use-router";
import { useCollabInvite } from "./hooks/useCollabInvite";
import { useProjectRecovery } from "./hooks/useProjectRecovery";
import { SOCIAL_MEDIA_PRESETS, type MediaItem, type Project, type SocialMediaCategory } from "@openreel/core";

import { getLoadedEditor, loadEditorModule } from "./editor-loader";
import { keyboardShortcuts } from "./services/keyboard-shortcuts";
import { createEditorProject } from "./services/project-creation";
import { toast } from "./stores/notification-store";
import { useSceneDetectionDialogStore } from "./stores/scene-detection-dialog-store";
import { translateNow } from "@openreel/i18n/translate";
import { isScribeEmbedded } from "./scribe-embed";
import { createScribePackage, importScribePackage, resolveScribePackageMedia } from "./services/scribe-package";
import { ScribeMediaUploadQueue } from "./services/scribe-media-upload";
import {
  cacheScribeMediaBlob,
  cacheScribeMediaBlobs,
  dropScribeMediaBlob,
  restoreScribeMediaBlobs,
} from "./services/scribe-media-cache";

// Génération IA retirée (refonte Clipchamp : pas d'IA du tout) : le poller
// KieAI n'est plus monté.

const LazyEditorInterface = lazy(() =>
  loadEditorModule().then((m) => ({ default: m.EditorInterface })),
);
/** Renders synchronously when the chunk is already loaded (see editor-loader). */
const EditorInterface: React.FC = () => {
  const Loaded = getLoadedEditor();
  return Loaded ? <Loaded /> : <LazyEditorInterface />;
};
// Only shown when crash-recovery saves exist; pulls Collapsible (framer-motion), so keep it off the startup entry.
const RecoveryDialog = lazy(() =>
  import("./components/welcome/RecoveryDialog").then((m) => ({
    default: m.RecoveryDialog,
  })),
);
const ScriptViewDialog = lazy(() =>
  import("./components/editor/ScriptViewDialog").then((m) => ({
    default: m.ScriptViewDialog,
  })),
);
const SceneDetectionDialog = lazy(() =>
  import("./components/editor/SceneDetectionDialog").then((m) => ({
    default: m.SceneDetectionDialog,
  })),
);
const SearchModal = lazy(() =>
  import("./components/editor/SearchModal").then((m) => ({
    default: m.SearchModal,
  })),
);
const SharePage = lazy(() =>
  import("./pages/SharePage").then((m) => ({ default: m.SharePage })),
);
const SCRIBE_EMBEDDED = isScribeEmbedded();

const LoadingSpinner: React.FC<{ message: string }> = ({ message }) => (
  <div className="h-screen w-screen bg-background flex flex-col items-center justify-center">
    <div className="w-10 h-10 border-2 border-primary border-t-transparent rounded-full animate-spin mb-3" />
    <span className="font-normal text-sm text-text-secondary">{message}</span>
  </div>
);

const loadingMessage = (french: string, english: string) =>
  SCRIBE_EMBEDDED ? french : english;

const PRESET_DIMENSIONS: Record<string, SocialMediaCategory> = {
  "1080x1920": "tiktok",
  "1920x1080": "youtube-video",
  "1080x1080": "instagram-post",
  "720x1280": "instagram-stories",
  "1280x720": "youtube-video",
};

type ScribeReference = { scope: "me" | "shared"; path: string };
type ScribeMessage = { type?: string; project?: Project | null; name?: string; mediaId?: string; path?: string; url?: string; blob?: Blob; kind?: "video" | "audio" | "image"; size?: number; reference?: ScribeReference; requestId?: string; removed?: { mediaId?: string; name?: string; scribeFile?: string }[] };

function inspectLinkedMedia(url: string, type: "video" | "audio" | "image"): Promise<{ duration: number; width: number; height: number }> {
  return new Promise((resolve) => {
    const timeout = window.setTimeout(() => resolve({ duration: 0, width: 0, height: 0 }), 8_000);
    if (type === "image") {
      const image = new Image();
      image.crossOrigin = "anonymous";
      image.onload = () => { window.clearTimeout(timeout); resolve({ duration: 5, width: image.naturalWidth, height: image.naturalHeight }); };
      image.onerror = () => { window.clearTimeout(timeout); resolve({ duration: 5, width: 0, height: 0 }); };
      image.src = url;
      return;
    }
    const media = document.createElement(type === "audio" ? "audio" : "video");
    media.crossOrigin = "anonymous";
    media.preload = "metadata";
    media.onloadedmetadata = () => {
      window.clearTimeout(timeout);
      resolve({ duration: Number.isFinite(media.duration) ? media.duration : 0, width: "videoWidth" in media ? media.videoWidth : 0, height: "videoHeight" in media ? media.videoHeight : 0 });
      media.removeAttribute("src");
      media.load();
    };
    media.onerror = () => { window.clearTimeout(timeout); resolve({ duration: 0, width: 0, height: 0 }); };
    media.src = url;
  });
}

function sendToScribe(message: Record<string, unknown>) {
  if (SCRIBE_EMBEDDED && window.parent !== window) window.parent.postMessage(message, window.location.origin);
}

function scribeProjectSnapshot(project: Project): Project {
  // Keep the project file small and portable: media bytes and machine-local
  // object URLs are stored by Scribe as separate assets.
  const snapshot = JSON.parse(JSON.stringify(project, (key, value: unknown) =>
    ["blob", "fileHandle", "thumbnailUrl", "waveformData", "filmstripThumbnails", "originalUrl"].includes(key)
      ? undefined
      : value,
  )) as Project;
  for (const item of snapshot.mediaLibrary.items) {
    if (item.sourceFile?.path) {
      Object.assign(item, { sourceFile: Object.fromEntries(Object.entries(item.sourceFile).filter(([key]) => key !== "path")) });
    }
    if (item.nativeSource) {
      Object.assign(item, { nativeSource: Object.fromEntries(Object.entries(item.nativeSource).filter(([key]) => key !== "path")) });
    }
  }
  return snapshot;
}

function App() {
  const activeModal = useUIStore((state) => state.activeModal);
  const closeModal = useUIStore((state) => state.closeModal);
  const skipWelcomeScreen = useUIStore((state) => state.skipWelcomeScreen);
  const openSearchModal = useUIStore((state) => state.openModal);
  const sceneDetectionClipId = useSceneDetectionDialogStore((state) => state.clipId);
  const [hasOpenedScriptView, setHasOpenedScriptView] = useState(false);
  const [isRecovering, setIsRecovering] = useState(false);
  const createNewProject = useProjectStore((state) => state.createNewProject);
  const hasOpenProject = useProjectStore((state) => state.hasOpenProject);
  const { isChecking, showDialog, availableSaves, recover, dismiss, clearAll } =
    useProjectRecovery(!SCRIBE_EMBEDDED);

  const { route, params, navigate, parsedDimensions, fps } = useRouter();
  const hasHandledNewRoute = useRef(false);
  const handledNewKey = useRef<string | null>(null);
  const newRequestId = useRef(0);
  const mounted = useRef(true);
  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);
  useCollabInvite();
  useEffect(() => {
    if (!SCRIBE_EMBEDDED || window.parent === window) return;
    let active = true;
    let dirtyTimer: number | undefined;
    let loadedProjectId: string | null = null;
    const mediaUploadQueue = new ScribeMediaUploadQueue(
      (item) => sendToScribe({ type: "SCRIBE_MEDIA", mediaId: item.id, name: item.name, blob: item.blob }),
      () => flushMediaUploads(),
    );
    // Background upload of local media blobs to Scribe. Runs apart from the
    // timeline snapshot: a pending or failed upload never blocks the save.
    function flushMediaUploads(): void {
      if (!active || !loadedProjectId) return;
      const current = useProjectStore.getState().project;
      if (current.id !== loadedProjectId) return;
      mediaUploadQueue.flush(
        current.mediaLibrary.items.filter((item): item is MediaItem & { blob: Blob } => item.blob instanceof Blob && !item.scribeFile),
      );
    }
    const requestedMedia = new Set<string>();
    const previousMedia = new Map<string, { name: string; scribeFile?: string }>();

    // Cache local des médias : un projet rouvert sur ce PC relit ses médias
    // depuis le magasin local au lieu de tout retélécharger depuis Scribe.
    // La restauration tourne une fois par projet chargé, depuis la
    // souscription au projet : loadProject peut rejouer après le chargement
    // des moteurs, donc une restauration lancée juste après SCRIBE_LOAD
    // pourrait tourner sur le projet encore ouvert. La fusion a lieu dans la
    // mise à jour d'état, donc un blob rattaché entre-temps (réponse URL
    // cloud) n'est jamais perdu.
    let cacheRestoredProjectId: string | null = null;
    // Restauration du cache en cours : la demande cloud attend qu'elle se
    // termine, sinon le retéléchargement gagne la course contre la lecture
    // IndexedDB et le cache ne sert jamais.
    let mediaCacheRestore: Promise<void> | null = null;
    const restoreProjectMediaFromCache = async (projectId: string) => {
      const current = useProjectStore.getState().project;
      if (current.id !== projectId) return;
      const restored = await restoreScribeMediaBlobs(projectId, current.mediaLibrary.items);
      if (!active || useProjectStore.getState().project.id !== projectId || restored === current.mediaLibrary.items) return;
      const byId = new Map(restored.map((item) => [item.id, item]));
      useProjectStore.setState((state) => {
        let changed = false;
        const items = state.project.mediaLibrary.items.map((item) => {
          const hit = byId.get(item.id);
          if (!hit || item.blob instanceof Blob || !(hit.blob instanceof Blob)) return item;
          changed = true;
          return { ...item, blob: hit.blob, isPlaceholder: false };
        });
        if (!changed) return state;
        return { project: { ...state.project, mediaLibrary: { ...state.project.mediaLibrary, items } } };
      });
    };

    // Signale à Scribe les médias retirés de la bibliothèque : Scribe
    // propose alors de retirer aussi leur fichier du dossier du projet.
    // Ne signale rien au chargement (tout le projet change) : la carte est
    // réinitialisée à chaque SCRIBE_LOAD.
    const reportRemovedMedia = () => {
      if (!active || !loadedProjectId) return;
      const current = useProjectStore.getState().project;
      if (current.id !== loadedProjectId) return;
      const currentIds = new Set(current.mediaLibrary.items.map((item) => item.id));
      const removed = [...previousMedia.entries()]
        .filter(([id]) => !currentIds.has(id))
        .map(([id, info]) => ({ mediaId: id, name: info.name, ...(info.scribeFile ? { scribeFile: info.scribeFile } : {}) }));
      previousMedia.clear();
      for (const item of current.mediaLibrary.items) previousMedia.set(item.id, { name: item.name, scribeFile: item.scribeFile });
      if (removed.length) {
        sendToScribe({ type: "SCRIBE_MEDIA_REMOVED", removed });
        for (const entry of removed) void dropScribeMediaBlob(entry.mediaId);
      }
    };

    // Timeline only. Media uploads run through the background queue
    // (flushMediaUploads), so a pending or failed upload never delays the save.
    const sendSnapshot = () => {
      if (!active || !loadedProjectId) return;
      const current = useProjectStore.getState();
      if (current.project.id !== loadedProjectId) return;
      try {
        sendToScribe({ type: "SCRIBE_DIRTY", project: scribeProjectSnapshot(current.getFullProject()) });
      } catch (error) {
        console.error("Could not serialize Scribe video project", error);
      }
    };

    const requestProjectMedia = async (project: Project, refresh = false) => {
      if (!active || project.id !== loadedProjectId) return;
      if (mediaCacheRestore && cacheRestoredProjectId === project.id) {
        await mediaCacheRestore.catch(() => undefined);
        if (!active || project.id !== loadedProjectId) return;
      }
      // Relire le projet courant : la restauration vient peut-être d'y
      // rattacher des blobs, et la demande ne doit porter que sur les
      // médias encore sans blob.
      const current = useProjectStore.getState().project;
      if (current.id !== project.id) return;
      for (const item of current.mediaLibrary.items) {
        if (item.blob instanceof Blob) continue;
        if ((!item.scribeFile && !item.scribeReference) || (requestedMedia.has(item.id) && !refresh)) continue;
        requestedMedia.add(item.id);
        sendToScribe({ type: "SCRIBE_MEDIA_REQUEST", mediaId: item.id, ...(item.scribeFile ? { path: item.scribeFile } : { reference: item.scribeReference }) });
      }
    };

    const onMessage = (event: MessageEvent<ScribeMessage>) => {
      if (event.source !== window.parent || event.origin !== window.location.origin) return;
      const message = event.data;
      if (!message || typeof message.type !== "string") return;

      if (message.type === "SCRIBE_LOAD") {
        window.clearInterval(readyTimer);
        mediaUploadQueue.reset();
        requestedMedia.clear();
        cacheRestoredProjectId = null;
        mediaCacheRestore = null;
        if (message.project) {
          loadedProjectId = message.project.id;
          useProjectStore.getState().loadProject(message.project);
          void requestProjectMedia(useProjectStore.getState().project);
        } else {
          loadedProjectId = null;
          createNewProject(message.name || "Nouveau montage Scribe");
          loadedProjectId = useProjectStore.getState().project.id;
        }
        previousMedia.clear();
        for (const item of useProjectStore.getState().project.mediaLibrary.items) previousMedia.set(item.id, { name: item.name, scribeFile: item.scribeFile });
        navigate("editor");
        window.setTimeout(sendSnapshot, 500);
        return;
      }

      if (message.type === "SCRIBE_ADD_CLOUD_MEDIA" && message.kind && message.name && message.url && message.reference) {
        const mediaKind = message.kind;
        const mediaName = message.name;
        const mediaSize = Number(message.size || 0);
        let linkedUrl: URL;
        try { linkedUrl = new URL(message.url); } catch { return; }
        if ((linkedUrl.protocol !== "https:" && linkedUrl.protocol !== "http:") || !message.reference.path || !loadedProjectId) return;
        const reference = { scope: message.reference.scope, path: message.reference.path } as ScribeReference;
        const mediaId = message.mediaId || crypto.randomUUID();
        const currentProjectId = loadedProjectId;
        void inspectLinkedMedia(linkedUrl.toString(), mediaKind).then((dimensions) => {
          const current = useProjectStore.getState();
          if (!active || current.project.id !== currentProjectId || current.project.mediaLibrary.items.some((item) => item.scribeReference?.scope === reference.scope && item.scribeReference.path === reference.path)) return;
          const item: MediaItem = {
            id: mediaId,
            name: mediaName,
            type: mediaKind,
            fileHandle: null,
            blob: null,
            metadata: {
              duration: dimensions.duration,
              width: dimensions.width,
              height: dimensions.height,
              frameRate: 0,
              codec: "",
              sampleRate: 0,
              channels: 0,
              fileSize: mediaSize,
              hasVideo: mediaKind === "video" || mediaKind === "image",
              hasAudio: mediaKind === "audio",
            },
            thumbnailUrl: mediaKind === "image" ? linkedUrl.toString() : null,
            waveformData: null,
            originalUrl: linkedUrl.toString(),
            scribeReference: reference,
            isPlaceholder: false,
            sourceFile: { name: mediaName, size: mediaSize, lastModified: 0 },
            importedAt: Date.now(),
          };
          useProjectStore.setState({ project: { ...current.project, mediaLibrary: { ...current.project.mediaLibrary, items: [...current.project.mediaLibrary.items, item] }, modifiedAt: Date.now() } });
        });
        return;
      }

      if (message.type === "SCRIBE_SAVE") {
        sendSnapshot();
        sendToScribe({ type: "SCRIBE_SAVED" });
        return;
      }

      if (message.type === "SCRIBE_MEDIA_SAVED" && message.mediaId && message.path) {
        mediaUploadQueue.markSaved(message.mediaId);
        useProjectStore.setState((current) => ({
          project: {
            ...current.project,
            mediaLibrary: {
              ...current.project.mediaLibrary,
              items: current.project.mediaLibrary.items.map((item) => item.id === message.mediaId
                ? { ...item, scribeFile: message.path }
                : item),
            },
          },
        }));
        sendSnapshot();
        return;
      }

      if (message.type === "SCRIBE_MEDIA_ERROR" && message.mediaId) {
        mediaUploadQueue.markError(message.mediaId);
        return;
      }

      if (message.type === "SCRIBE_PACKAGE_EXPORT" && message.requestId) {
        const requestId = message.requestId;
        void (async () => {
          try {
            const blob = await createScribePackage(useProjectStore.getState().getFullProject());
            sendToScribe({ type: "SCRIBE_PACKAGE_EXPORTED", requestId, blob });
          } catch (error) {
            const detail = error instanceof Error ? error.message : String(error);
            const relink = /Relink “(.+?)”/.exec(detail)?.[1];
            sendToScribe({
              type: "SCRIBE_PACKAGE_ERROR",
              requestId,
              message: relink
                ? `Média manquant : ${relink}. Réimporte-le avant d'exporter le projet.`
                : `Export du projet impossible : ${detail}`,
            });
          }
        })();
        return;
      }

      if (message.type === "SCRIBE_PACKAGE_IMPORT" && message.requestId && message.blob instanceof Blob) {
        const requestId = message.requestId;
        void (async () => {
          try {
            const project = await importScribePackage(message.blob!);
            loadedProjectId = project.id;
            mediaUploadQueue.reset();
            requestedMedia.clear();
            previousMedia.clear();
            useProjectStore.getState().loadProject(project);
            void cacheScribeMediaBlobs(project.id, project.mediaLibrary.items);
            for (const item of project.mediaLibrary.items) previousMedia.set(item.id, { name: item.name, scribeFile: item.scribeFile });
            sendToScribe({ type: "SCRIBE_PACKAGE_IMPORTED", requestId });
            window.setTimeout(sendSnapshot, 500);
          } catch (error) {
            sendToScribe({ type: "SCRIBE_PACKAGE_ERROR", requestId, message: `Import du projet impossible : ${error instanceof Error ? error.message : String(error)}` });
          }
        })();
        return;
      }

      if (message.type === "SCRIBE_MEDIA_URL" && message.mediaId && typeof message.url === "string") {
        let validUrl: URL;
        try { validUrl = new URL(message.url); } catch { return; }
        if (validUrl.protocol !== "https:" && validUrl.protocol !== "http:") return;
        const mediaId = message.mediaId;
        const url = validUrl.toString();
        // Record the URL now; the bytes are fetched below. The placeholder
        // flag only clears once the blob is attached, so a failed download
        // leaves the media relinkable instead of looking available with no
        // blob. The blob itself is never cleared here: a media that already
        // has one keeps it.
        useProjectStore.setState((current) => ({
          project: {
            ...current.project,
            mediaLibrary: {
              ...current.project.mediaLibrary,
              items: current.project.mediaLibrary.items.map((item) => item.id === mediaId
                ? { ...item, originalUrl: url }
                : item),
            },
          },
        }));
        // The preview decodes from the blob, never from the URL: fetch the
        // bytes now, like the export does (resolveScribePackageMedia).
        // Without this, a project reopened from Scribe never previews its
        // media: the blob is lost on save, and only the URL comes back.
        void (async () => {
          const item = useProjectStore.getState().project.mediaLibrary.items.find((entry) => entry.id === mediaId);
          if (!item || item.blob instanceof Blob) return;
          const blob = await resolveScribePackageMedia({ ...item, originalUrl: url });
          if (!blob) {
            console.warn(`[Scribe] Média introuvable : ${item.name} (${url})`);
            return;
          }
          if (!active) return;
          void cacheScribeMediaBlob(useProjectStore.getState().project.id, item, blob);
          useProjectStore.setState((current) => ({
            project: {
              ...current.project,
              mediaLibrary: {
                ...current.project.mediaLibrary,
                items: current.project.mediaLibrary.items.map((entry) => entry.id === mediaId && !(entry.blob instanceof Blob)
                  ? { ...entry, blob, isPlaceholder: false }
                  : entry),
              },
            },
          }));
        })();
      }
    };

    const unsubscribe = useProjectStore.subscribe((state, previous) => {
      if (state.project === previous.project) return;
      if (loadedProjectId && state.project.id === loadedProjectId) {
        if (cacheRestoredProjectId !== loadedProjectId) {
          cacheRestoredProjectId = loadedProjectId;
          mediaCacheRestore = restoreProjectMediaFromCache(loadedProjectId).catch(() => undefined);
        }
        void requestProjectMedia(state.project);
        reportRemovedMedia();
        flushMediaUploads();
        window.clearTimeout(dirtyTimer);
        dirtyTimer = window.setTimeout(sendSnapshot, 350);
      }
    });
    const readyTimer = window.setInterval(() => sendToScribe({ type: "SCRIBE_READY" }), 500);
    const mediaRefreshTimer = window.setInterval(() => {
      const current = useProjectStore.getState().project;
      if (loadedProjectId && current.id === loadedProjectId) void requestProjectMedia(current, true);
    }, 10 * 60 * 1000);
    window.addEventListener("message", onMessage);
    sendToScribe({ type: "SCRIBE_READY" });

    return () => {
      active = false;
      window.clearTimeout(dirtyTimer);
      window.clearInterval(readyTimer);
      window.clearInterval(mediaRefreshTimer);
      mediaUploadQueue.dispose();
      unsubscribe();
      window.removeEventListener("message", onMessage);
    };
  }, [createNewProject, navigate]);
  // Help > "Welcome & Setup" re-opens the welcome screen even when it is skipped on startup.
  const onboardingBandOpen = useOnboardingStore((state) => state.bandOpen === true);
  const showWelcome =
    !SCRIBE_EMBEDDED && (
      route === "templates" ||
      route === "recent" ||
      (route === "welcome" && (!skipWelcomeScreen || onboardingBandOpen))
    );
  const isSharePage = route === "share" && params.shareId;

  useEffect(() => {
    if (activeModal === "scriptView") setHasOpenedScriptView(true);
  }, [activeModal]);

  useEffect(() => {
    if (route !== "new") {
      hasHandledNewRoute.current = false;
      handledNewKey.current = null;
      newRequestId.current++;
      return;
    }
    const key = JSON.stringify(params);
    if (
      (hasHandledNewRoute.current && handledNewKey.current === key) ||
      isChecking ||
      showDialog ||
      isRecovering
    )
      return;

    if (route === "new") {
      hasHandledNewRoute.current = true;
      handledNewKey.current = key;
      const request = ++newRequestId.current;
      const requestedHash = window.location.hash;

      let projectName = "New Project";
      let width = 1920;
      let height = 1080;
      let frameRate = fps;

      if (params.preset) {
        const presetKey = params.preset as SocialMediaCategory;
        const preset = SOCIAL_MEDIA_PRESETS[presetKey];
        if (preset) {
          width = preset.width;
          height = preset.height;
          frameRate = params.fps ? fps : preset.frameRate || fps;
          projectName = `New ${presetKey.charAt(0).toUpperCase() + presetKey.slice(1).replace(/-/g, " ")} Project`;
        }
      } else if (parsedDimensions) {
        width = parsedDimensions.width;
        height = parsedDimensions.height;

        const dimensionKey = `${width}x${height}`;
        const matchingPreset = PRESET_DIMENSIONS[dimensionKey];
        if (matchingPreset) {
          const preset = SOCIAL_MEDIA_PRESETS[matchingPreset];
          frameRate = params.fps ? fps : preset.frameRate || fps;
        }

        const aspectRatio = width / height;
        if (aspectRatio < 1) {
          projectName = "New Vertical Video";
        } else if (aspectRatio > 1) {
          projectName = "New Horizontal Video";
        } else {
          projectName = "New Square Video";
        }
      }

      void (async () => {
        try {
          await createEditorProject({
            name: projectName,
            settings: { width, height, frameRate },
            isCurrent: () =>
              mounted.current &&
              request === newRequestId.current &&
              window.location.hash === requestedHash,
          });
          if (
            !mounted.current ||
            request !== newRequestId.current ||
            window.location.hash !== requestedHash
          )
            return;
          // The New project flow finished: retire onboarding now, not before it could be cancelled.
          if (isDesktopRuntime()) useOnboardingStore.getState().skip("user");
          navigate("editor");
        } catch (error) {
          if (
            !mounted.current ||
            request !== newRequestId.current ||
            window.location.hash !== requestedHash
          )
            return;
          toast.error(
            translateNow("Could not create project"),
            error instanceof Error
              ? error.message
              : translateNow("Your current project is still open. Please try again."),
          );
          navigate(
            useProjectStore.getState().hasOpenProject ? "editor" : "welcome",
          );
        }
      })();
    }
  }, [
    route,
    params,
    parsedDimensions,
    fps,
    createNewProject,
    navigate,
    isChecking,
    showDialog,
    isRecovering,
  ]);

  useEffect(() => {
    // Recovery owns the choice until it settles. A bare editor URL still needs
    // a real project for autosave and preview-proxy lifecycle subscriptions.
    if (
      showWelcome ||
      isSharePage ||
      route === "new" ||
      isChecking ||
      showDialog ||
      isRecovering ||
      hasOpenProject
    )
      return;
    createNewProject("New Project");
  }, [
    showWelcome,
    isSharePage,
    route,
    isChecking,
    showDialog,
    isRecovering,
    hasOpenProject,
    createNewProject,
  ]);

  const handleKeyDown = useCallback(
    (e: KeyboardEvent) => {
      if (e.defaultPrevented) return;
      const controlOwnsEscape =
        e.target instanceof Element &&
        e.target.closest(
          "input, textarea, select, [contenteditable], [role=dialog], [role=menu], [role=listbox]",
        );
      if (e.key === "Escape" && route !== "editor" && !showWelcome && !isSharePage && !controlOwnsEscape) {
        navigate("editor");
      }
      if (keyboardShortcuts.isSearchPaletteEvent(e)) {
        e.preventDefault();
        openSearchModal("search");
      }
    },
    [route, showWelcome, isSharePage, navigate, openSearchModal],
  );

  useEffect(() => {
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [handleKeyDown]);

  const initialTab =
    route === "templates"
      ? "templates"
      : route === "recent"
        ? "recent"
        : undefined;

  return (
    <div className="h-screen h-[100dvh] w-screen bg-background text-text-primary overflow-hidden">
      <MobileBlocker />
      {isSharePage ? (
        <Suspense
          fallback={<LoadingSpinner message={loadingMessage("Ouverture de la vidéo partagée…", "Loading shared video...")} />}
        >
          <SharePage shareId={params.shareId!} />
        </Suspense>
      ) : showWelcome ? (
        <WelcomeScreen initialTab={initialTab} />
      ) : !hasOpenProject ? (
        <LoadingSpinner
          message={
            isChecking
              ? loadingMessage("Vérification du projet vidéo…", "Checking for saved projects...")
              : showDialog
                ? loadingMessage("Choisis un projet ou démarre un nouveau montage…", "Choose a saved project or start fresh...")
                : loadingMessage("Ouverture du projet vidéo…", "Opening project...")
          }
        />
      ) : (
        <Suspense fallback={<LoadingSpinner message={loadingMessage("Chargement du montage vidéo…", "Loading editor...")} />}>
          <EditorInterface />
        </Suspense>
      )}
      <ToastContainer />
      <Suspense fallback={null}>
        {(hasOpenedScriptView || activeModal === "scriptView") && (
          <ScriptViewDialog
            isOpen={activeModal === "scriptView"}
            onClose={closeModal}
          />
        )}
        {hasOpenProject && sceneDetectionClipId !== null && (
          <SceneDetectionDialog />
        )}
        {activeModal === "search" && (
          <SearchModal isOpen onClose={closeModal} />
        )}
      </Suspense>
      {showDialog && availableSaves.length > 0 && (
        <Suspense fallback={null}>
          <RecoveryDialog
            saves={availableSaves}
            onRecover={async (saveId) => {
              // Loading a snapshot updates the store before the hash navigation
              // settles. Claim this /new visit so it cannot replace the snapshot.
              hasHandledNewRoute.current = true;
              handledNewKey.current = JSON.stringify(params);
              newRequestId.current++;
              setIsRecovering(true);
              let success = false;
              try {
                success = await recover(saveId);
                if (success) navigate("editor");
                return success;
              } finally {
                if (!success) hasHandledNewRoute.current = false;
                setIsRecovering(false);
              }
            }}
            onDismiss={dismiss}
            onClearAll={clearAll}
          />
        </Suspense>
      )}
    </div>
  );
}

export default App;
