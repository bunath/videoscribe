import {
  useState,
  useCallback,
  useEffect,
  useRef,
  lazy,
  Suspense,
} from "react";
import { Plus } from "@/icons/lucide-compat";
import { Button } from "@openreel/ui";
import { cn } from "@openreel/ui";

import { useProjectStore } from "../../stores/project-store";
import { createEditorProject } from "../../services/project-creation";
import { useUIStore } from "../../stores/ui-store";
import { SOCIAL_MEDIA_PRESETS } from "@openreel/core";
import { useRouter } from "../../hooks/use-router";
import { useEditorPreload } from "../../hooks/useEditorPreload";
import { useAnalytics, AnalyticsEvents } from "../../hooks/useAnalytics";
import { usePhoneEditor } from "../../hooks/usePhoneEditor";
import { useOnboardingStore } from "../../stores/onboarding-store";
import { isDesktopRuntime } from "../onboarding/shell/useOnboardingGate";
import { withUserProjectCreation } from "../onboarding/shell/project-intent";
import { useT } from "@openreel/i18n/react";
import { RecentProjects } from "./RecentProjects";

const isDesktop =
  typeof window !== "undefined" && window.openreel?.platform === "desktop";

const MobileProjectHome = lazy(() =>
  import("./MobileProjectHome").then((module) => ({
    default: module.MobileProjectHome,
  })),
);

const LoadingView = () => {
  const t = useT();
  return (
    <div role="status" className="p-6 text-center text-fg-2">
      {t("Loading…")}
    </div>
  );
};

// The single "Créer une vidéo" button creates a project with the default
// (horizontal 16:9) format. The format can be changed later in the editor.
const DEFAULT_PRESET = SOCIAL_MEDIA_PRESETS["youtube-video"];

const OpenReelLogo: React.FC<{ className?: string }> = ({ className = "" }) => (
  <svg
    viewBox="0 0 490 490"
    fill="none"
    xmlns="http://www.w3.org/2000/svg"
    className={className}
  >
    <path
      d="M245 24.5C123.223 24.5 24.5 123.223 24.5 245s98.723 220.5 220.5 220.5 220.5-98.723 220.5-220.5S366.777 24.5 245 24.5Z"
      stroke="currentColor"
      strokeWidth="30.625"
    />
    <g>
      <path
        d="M245 98v73.5"
        stroke="currentColor"
        strokeWidth="24.5"
        strokeLinecap="round"
      />
      <path
        d="M392 245h-73.5"
        stroke="currentColor"
        strokeWidth="24.5"
        strokeLinecap="round"
      />
      <path
        d="M245 392v-73.5"
        stroke="currentColor"
        strokeWidth="24.5"
        strokeLinecap="round"
      />
      <path
        d="M98 245h73.5"
        stroke="currentColor"
        strokeWidth="24.5"
        strokeLinecap="round"
      />
      <path
        d="m348.941 141.059-51.965 51.965"
        stroke="currentColor"
        strokeWidth="24.5"
        strokeLinecap="round"
      />
      <path
        d="m348.941 348.941-51.965-51.965"
        stroke="currentColor"
        strokeWidth="24.5"
        strokeLinecap="round"
      />
      <path
        d="m141.059 348.941 51.965-51.965"
        stroke="currentColor"
        strokeWidth="24.5"
        strokeLinecap="round"
      />
      <path
        d="m141.059 141.059 51.965 51.965"
        stroke="currentColor"
        strokeWidth="24.5"
        strokeLinecap="round"
      />
    </g>
    <path
      d="M294 245a49 49 0 0 1-49 49 49 49 0 0 1-49-49 49 49 0 0 1 98 0"
      fill="currentColor"
    />
  </svg>
);

interface WelcomeScreenProps {
  // Kept for App.tsx compatibility. Both values now render the same simple
  // home: "templates" no longer shows a template gallery, "recent" no longer
  // shows a separate view — recent projects are listed on the home itself.
  initialTab?: "templates" | "recent";
}

export const WelcomeScreen: React.FC<WelcomeScreenProps> = ({ initialTab }) => {
  const t = useT();
  const phone = usePhoneEditor();
  const skipWelcomeScreen = useUIStore((state) => state.skipWelcomeScreen);
  const { navigate } = useRouter();
  const { track } = useAnalytics();

  const [creating, setCreating] = useState(false),
    [creationError, setCreationError] = useState<string | null>(null);
  const creation = useRef<AbortController | null>(null);
  useEffect(() => () => creation.current?.abort(), []);

  useEditorPreload(true);

  const handleCreateProject = useCallback(async () => {
    if (creation.current) return;
    const controller = new AbortController();
    creation.current = controller;
    setCreating(true);
    setCreationError(null);
    const preset = DEFAULT_PRESET;
    try {
      const created = await withUserProjectCreation(() =>
        createEditorProject({
          name: "New Horizontal Video",
          settings: {
            width: preset.width,
            height: preset.height,
            frameRate: preset.frameRate,
          },
          signal: controller.signal,
        }),
      );
      if (useProjectStore.getState().project.id !== created.id) return;
      // The format is already chosen: keep EmptyProjectStart from asking again (spec 3.4).
      // Creating a project is the strongest "I know what I want" signal: retire onboarding, but
      // only now that a project exists (a failed or aborted creation keeps onboarding).
      if (isDesktopRuntime()) {
        const onboarding = useOnboardingStore.getState();
        onboarding.skip("format");
        onboarding.markFormatChosen(created.id);
      }
      track(AnalyticsEvents.PROJECT_CREATED, {
        preset: "youtube-video",
        width: preset.width,
        height: preset.height,
        frameRate: preset.frameRate ?? 30,
        source: "quick_start",
      });
      navigate("editor");
    } catch (reason) {
      if (!controller.signal.aborted)
        setCreationError(
          reason instanceof Error
            ? reason.message
            : "Could not create project. Try again.",
        );
    } finally {
      if (creation.current === controller) creation.current = null;
      if (!controller.signal.aborted) setCreating(false);
    }
  }, [navigate, track]);

  const handleProjectSelected = useCallback(() => {
    navigate("editor");
  }, [navigate]);

  useEffect(() => {
    if (skipWelcomeScreen && !initialTab) {
      navigate("editor");
    }
  }, [skipWelcomeScreen, initialTab, navigate]);

  if (phone)
    return (
      <Suspense fallback={<LoadingView />}>
        <MobileProjectHome initialTab={initialTab} />
      </Suspense>
    );

  // Clipchamp-style simple home: one big "Créer une vidéo" button and the
  // recent projects list. No templates, no AI creation, no easy edits, no
  // cloud storage indicator.
  return (
    <div className="fixed inset-0 z-50 bg-bg overflow-hidden">
      <div className="absolute inset-0 bg-[radial-gradient(ellipse_at_top,color-mix(in_srgb,var(--accent)_7%,transparent),transparent_60%)]" />
      <div className="absolute inset-0 bg-[radial-gradient(ellipse_at_bottom_right,color-mix(in_srgb,var(--accent)_4%,transparent),transparent_50%)]" />

      <div data-testid="welcome-scroller" className="relative h-full overflow-y-auto">
        <div className="flex min-h-full flex-col items-center px-6 py-4">
          <div className="my-auto w-full max-w-5xl">
            <div className="flex flex-col items-center text-center mb-10">
              <div className="flex items-center gap-3 mb-6">
                <div className="text-accent w-12 h-12">
                  <OpenReelLogo className="w-full h-full" />
                </div>
                <span className="font-semibold text-xl text-fg tracking-tight">
                  Open Reel Video
                </span>
              </div>

              <span className="font-bold text-fg tracking-tight text-4xl sm:text-5xl mb-3">
                {t("From idea to export.")}
              </span>
              <span className="font-normal text-fg-2 text-xl mb-8">
                {isDesktop ? t("On your desktop.") : t("In your browser.")}
              </span>

              <Button
                onClick={handleCreateProject}
                type="button"
                aria-label={t("Create a video")}
                disabled={creating}
                className={cn(
                  "inline-flex items-center justify-center gap-2 rounded-xl font-semibold text-accent-fg",
                  "bg-accent hover:bg-accent-strong shadow-lg shadow-accent/25",
                  "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent",
                  "disabled:cursor-not-allowed disabled:opacity-50",
                  "h-14 px-8 text-base",
                )}
              >
                <Plus size={20} aria-hidden />
                {t("Create a video")}
              </Button>

              {creating && (
                <p role="status" className="mt-4 text-center text-xs text-fg-3">
                  {t("Saving current work and creating project...")}
                </p>
              )}
              {creationError && (
                <p role="alert" className="mt-4 text-center text-xs text-red-400">
                  {creationError}
                </p>
              )}
            </div>

            <RecentProjects onProjectSelected={handleProjectSelected} />
          </div>
        </div>
      </div>
    </div>
  );
};
