import { formatFrameTimecode } from "../../utils/frame-timecode";
import { clipSourceTimecodeRange } from "../../services/source-timecode";
import { WorkspaceTabs, workspaceTabPanel } from "./WorkspacePrimitives";
import React, {
  useCallback,
  useDeferredValue,
  useEffect,
  useMemo,
  useRef,
  useSyncExternalStore,
  useState,
} from "react";
import { useShallow } from "zustand/react/shallow";
import { useProjectStore } from "../../stores/project-store";
import { useUIStore, type SelectionItem } from "../../stores/ui-store";
import { isClipDragActive, subscribeClipDragActivity } from "./timeline/clip-drag-activity";
import { InspectorSelectionProvider } from "./inspector/shell/InspectorSelection";
import { useEngineStore } from "../../stores/engine-store";
import type { Transform, EditingTemplatePrimitive } from "@openreel/core";
import {
  getProjectClipCapabilities,
} from "@openreel/core";
import { mergeEditingTemplateControlValues } from "./panels/EditingTemplateControls";
import { toast } from "../../stores/notification-store";
import { ScrollArea } from "@openreel/ui";
import {
  getTabIdsForClipType,
  getInspectorTabOptions,
  getInspectorTabForSection,
  ANIMATION_SECTION_IDS,
  EFFECT_SECTION_IDS,
  type InspectorClipType,
} from "./inspector/clip-tabs.config";
import { InspectorClipHeader } from "./inspector/shell/InspectorClipHeader";
import { InspectorTabErrorBoundary } from "./inspector/shell/InspectorTabErrorBoundary";
import { InspectorSection } from "./inspector/shell/InspectorSection";
import { TransformTab } from "./inspector/tabs/TransformTab";
import {
  AnimateTab,
  AudioTab,
  ColorTab,
  EffectsTab,
  GraphicInspector,
  MultiClipInspector,
  SpeedTab,
  StyleTab,
  TransitionInspector,
  prefetchInspectorPanels,
} from "./inspector/lazy-inspector-panels";
import { useInspectorNavigationStore } from "../../stores/inspector-navigation-store";
import { getTrackBadge } from "./timeline/track-badge";
import { resetClipTransform } from "../../services/reset-clip-transform";
import { selectedGraphicInstance } from "../../services/graphic-commands";
import { linkedInstanceOfBakedClip } from "@openreel/core";
import { lazyWithRetry } from "./inspector/lazy-retry";
import { useT } from "@openreel/i18n/react";
import { translateNow } from "@openreel/i18n/translate";
import { Info, MousePointer2 } from "@/icons/lucide-compat";

const SubtitleInspector = lazyWithRetry(() =>
  import("./inspector/SubtitleInspector").then((module) => ({ default: module.SubtitleInspector })),
);

// Initialize engines as singletons

const EmptyState: React.FC = () => {
  const t = useT();
  return (
    <div className="workspace-inspector-empty">
      <div className="workspace-inspector-empty-icon" aria-hidden="true">
        <MousePointer2 size={28} />
      </div>
      <h2>{t("Nothing selected")}</h2>
      <p>{t("Select a clip, title or transition to edit it here.")}</p>
      <div className="workspace-inspector-tip">
        <Info size={16} aria-hidden="true" />
        <p>{t("Tip: add text, transitions or music from the left panel to customize your video.")}</p>
        <button
          type="button"
          className="workspace-inspector-tip-link"
          onClick={() => window.dispatchEvent(new CustomEvent("openreel:show-shortcuts"))}
        >
          {t("Learn more")} <span aria-hidden="true">›</span>
        </button>
      </div>
    </div>
  );
};

interface InspectorPanelBodyProps {
  selectedItems: SelectionItem[];
}

const InspectorPanelBody = React.memo(function InspectorPanelBody({ selectedItems }: InspectorPanelBodyProps) {
  const t = useT();
  // Stores
  const {
    getClip,
    getClipTransition,
    updateClipTransition,
    removeClipTransition,
    getSubtitle,
    getEditingTemplate,
    updateEditingTemplateApplication,
    removeEditingTemplateApplication,
  } = useProjectStore(
    useShallow((state) => ({
      getClip: state.getClip,
      getClipTransition: state.getClipTransition,
      updateClipTransition: state.updateClipTransition,
      removeClipTransition: state.removeClipTransition,
      getSubtitle: state.getSubtitle,
      getEditingTemplate: state.getEditingTemplate,
      updateEditingTemplateApplication: state.updateEditingTemplateApplication,
      removeEditingTemplateApplication: state.removeEditingTemplateApplication,
    })),
  );
  const project = useProjectStore((state) => state.project);
  const clearSelection = useUIStore((state) => state.clearSelection);
  const selectedClipIds = useMemo(
    () =>
      selectedItems
        .filter(
          (item) =>
            item.type === "clip" ||
            item.type === "text-clip" ||
            item.type === "shape-clip",
        )
        .map((item) => item.id),
    [selectedItems],
  );
  const getTitleEngine = useEngineStore((state) => state.getTitleEngine);
  const getGraphicsEngine = useEngineStore((state) => state.getGraphicsEngine);

  const [expandedRecipeApplicationId, setExpandedRecipeApplicationId] =
    useState<string | null>(null);
  const [recipeControlValues, setRecipeControlValues] = useState<
    Record<string, Record<string, EditingTemplatePrimitive>>
  >({});
  const selectionScope = JSON.stringify([project.id, selectedClipIds]);
  const navigationOwner = useRef(selectionScope);

  useEffect(() => {
    setExpandedRecipeApplicationId(null);
    if (navigationOwner.current !== selectionScope) {
      navigationOwner.current = selectionScope;
      useInspectorNavigationStore.getState().clearRequest();
    }
  }, [selectionScope]);

  // Check if a subtitle is selected
  const selectedSubtitleId = useMemo(() => {
    const subtitleSelection = selectedItems.find(
      (item) => item.type === "subtitle",
    );
    return subtitleSelection?.id || null;
  }, [selectedItems]);

  const selectedSubtitle = useMemo(() => {
    if (!selectedSubtitleId) return null;
    return getSubtitle(selectedSubtitleId) || null;
  }, [selectedSubtitleId, getSubtitle, project.timeline.subtitles]);

  const selectedTransitionId = useMemo(() => {
    return selectedItems.find((item) => item.type === "transition")?.id ?? null;
  }, [selectedItems]);

  const selectedTransition = useMemo(() => {
    if (!selectedTransitionId) return null;
    return getClipTransition(selectedTransitionId) ?? null;
  }, [selectedTransitionId, getClipTransition, project.modifiedAt]);

  const transitionClipA = useMemo(
    () =>
      selectedTransition ? (getClip(selectedTransition.clipAId) ?? null) : null,
    [selectedTransition, getClip, project.modifiedAt],
  );
  const transitionClipB = useMemo(
    () =>
      selectedTransition?.clipBId
        ? (getClip(selectedTransition.clipBId) ?? null)
        : null,
    [selectedTransition, getClip, project.modifiedAt],
  );

  const selectedTimelineClip = useMemo(() => {
    if (selectedClipIds.length !== 1) return null;
    return getClip(selectedClipIds[0]) || null;
  }, [getClip, project, selectedClipIds]);

  // Get selected clip (check regular clips, text clips, and shape clips)
  const selectedClip = useMemo(() => {
    if (selectedClipIds.length !== 1) return null;
    const clipId = selectedClipIds[0];
    const titleEngine = getTitleEngine();
    const textClip = project.textClips?.find(clip => clip.id === clipId) ?? titleEngine?.getTextClip(clipId);
    if (textClip) {
      return {
        id: textClip.id,
        mediaId: `text-${textClip.id}`,
        startTime: textClip.startTime,
        duration: textClip.duration,
        inPoint: 0,
        outPoint: textClip.duration,
        transform: textClip.transform || {
          position: { x: 0, y: 0 },
          scale: { x: 1, y: 1 },
          rotation: 0,
          anchor: { x: 0.5, y: 0.5 },
          opacity: 1,
        },
        effects: textClip.effects ?? [],
        text: textClip.text,
        trackId: textClip.trackId,
      };
    }
    const graphicsEngine = getGraphicsEngine();
    const shapeClip = project.shapeClips?.find(clip => clip.id === clipId) ?? graphicsEngine?.getShapeClip(clipId);
    if (shapeClip) {
      return {
        id: shapeClip.id,
        mediaId: `shape-${shapeClip.id}`,
        startTime: shapeClip.startTime,
        duration: shapeClip.duration,
        inPoint: 0,
        outPoint: shapeClip.duration,
        transform: shapeClip.transform || {
          position: { x: 0, y: 0 },
          scale: { x: 1, y: 1 },
          rotation: 0,
          anchor: { x: 0.5, y: 0.5 },
          opacity: 1,
        },
        effects: shapeClip.effects ?? [],
        shapeType: shapeClip.shapeType,
        trackId: shapeClip.trackId,
      };
    }
    const svgClip = project.svgClips?.find(clip => clip.id === clipId) ?? graphicsEngine?.getSVGClip(clipId);
    if (svgClip) {
      return {
        id: svgClip.id,
        mediaId: `svg-${svgClip.id}`,
        startTime: svgClip.startTime,
        duration: svgClip.duration,
        inPoint: 0,
        outPoint: svgClip.duration,
        transform: svgClip.transform || {
          position: { x: 0, y: 0 },
          scale: { x: 1, y: 1 },
          rotation: 0,
          anchor: { x: 0.5, y: 0.5 },
          opacity: 1,
        },
        effects: svgClip.effects ?? [],
        svgContent: svgClip.svgContent,
        trackId: svgClip.trackId,
      };
    }
    const stickerClip = project.stickerClips?.find(clip => clip.id === clipId) ?? graphicsEngine?.getStickerClip(clipId);
    if (stickerClip) {
      return {
        id: stickerClip.id,
        mediaId: `sticker-${stickerClip.id}`,
        startTime: stickerClip.startTime,
        duration: stickerClip.duration,
        inPoint: 0,
        outPoint: stickerClip.duration,
        transform: stickerClip.transform || {
          position: { x: 0, y: 0 },
          scale: { x: 1, y: 1 },
          rotation: 0,
          anchor: { x: 0.5, y: 0.5 },
          opacity: 1,
        },
        effects: stickerClip.effects ?? [],
        imageUrl: stickerClip.imageUrl,
        trackId: stickerClip.trackId,
      };
    }
    return getClip(clipId) ?? null;
  }, [
    selectedClipIds,
    getClip,
    getTitleEngine,
    getGraphicsEngine,
    project,
  ]);

  const clipId = selectedClip?.id || "";

  // Get updateClipTransform from store
  const updateClipTransform = useProjectStore(
    (state) => state.updateClipTransform,
  );
  const updateTextTransform = useProjectStore(
    (state) => state.updateTextTransform,
  );
  const updateShapeTransform = useProjectStore(
    (state) => state.updateShapeTransform,
  );

  // Transform handlers
  const handleTransformChange = useCallback(
    (changes: Partial<Transform>) => {
      if (!selectedClip) return;
      const titleEngine = getTitleEngine();
      const graphicsEngine = getGraphicsEngine();
      if (titleEngine?.getTextClip(selectedClip.id)) {
        updateTextTransform(selectedClip.id, changes);
        return;
      }
      if (
        graphicsEngine?.getShapeClip(selectedClip.id) ||
        graphicsEngine?.getSVGClip(selectedClip.id) ||
        graphicsEngine?.getStickerClip(selectedClip.id)
      ) {
        updateShapeTransform(selectedClip.id, changes);
        return;
      }
      void updateClipTransform(selectedClip.id, changes);
    },
    [
      getGraphicsEngine,
      getTitleEngine,
      selectedClip,
      updateClipTransform,
      updateShapeTransform,
      updateTextTransform,
    ],
  );

  // Default transform
  const defaultTransform: Transform = {
    position: { x: 0, y: 0 },
    scale: { x: 1, y: 1 },
    rotation: 0,
    opacity: 1,
    anchor: { x: 0.5, y: 0.5 },
    borderRadius: 0,
  };
  const transform = selectedClip?.transform || defaultTransform;

  /** Detect clip type from the selected item itself, not its owning track. */
  const clipType = useMemo(() => {
    if (!selectedClip) return null;

    // Check mediaId prefix first for text, shape, and SVG clips (they may not be in timeline tracks)
    if (selectedClip.mediaId.startsWith("text-")) {
      return "text";
    }

    if (selectedClip.mediaId.startsWith("shape-")) {
      return "shape";
    }

    if (selectedClip.mediaId.startsWith("svg-")) {
      return "svg";
    }

    if (
      selectedClip.mediaId.startsWith("sticker-") ||
      selectedClip.mediaId.startsWith("emoji-")
    ) {
      return "sticker";
    }

    const mediaItem = project.mediaLibrary.items.find(
      (item) => item.id === selectedClip.mediaId,
    );

    if (mediaItem?.type === "audio") {
      return "audio";
    }

    if (mediaItem?.type === "image") {
      return "image";
    }

    return "video";
  }, [selectedClip, project.mediaLibrary.items]);

  /**
   * Determine which sections to show based on clip type
   */
  const showVideoEffects =
    clipType === "video" ||
    clipType === "image" ||
    clipType === "text" ||
    clipType === "shape" ||
    clipType === "svg" ||
    clipType === "sticker";
  const showColorGrading = clipType === "video" || clipType === "image";
  const selectedMediaCapabilities = selectedTimelineClip
    ? getProjectClipCapabilities(project, selectedTimelineClip) : { visual: false, audio: false };
  const showAudioEffects =
    clipType === "audio" || selectedMediaCapabilities.audio;
  const showTextSection = clipType === "text";
  const showShapeSection = clipType === "shape";
  const showSVGSection = clipType === "svg";
  const selectedNoiseReductionEffect = selectedTimelineClip?.audioEffects?.find(
    (effect) => effect.type === "noiseReduction",
  );
  const noiseReductionSectionTitle = selectedNoiseReductionEffect
    ? selectedNoiseReductionEffect.enabled
      ? "Background Noise Removal (Active)"
      : "Background Noise Removal (Configured)"
    : "Background Noise Removal";
  const appliedEditingTemplates =
    selectedTimelineClip?.metadata?.appliedTemplates || [];
  const handleRecipeControlChange = useCallback(
    (
      applicationId: string,
      controlId: string,
      value: EditingTemplatePrimitive,
    ) => {
      setRecipeControlValues((current) => ({
        ...current,
        [applicationId]: {
          ...(current[applicationId] || {}),
          [controlId]: value,
        },
      }));
    },
    [],
  );
  const handleToggleRecipeControls = useCallback(
    (
      applicationId: string,
      templateId: string,
      controlValues?: Record<string, unknown>,
    ) => {
      const template = getEditingTemplate(templateId);
      if (!template || !template.controls || template.controls.length === 0) {
        return;
      }

      setExpandedRecipeApplicationId((current) =>
        current === applicationId ? null : applicationId,
      );
      setRecipeControlValues((current) =>
        current[applicationId]
          ? current
          : {
              ...current,
              [applicationId]: mergeEditingTemplateControlValues(
                template,
                controlValues,
              ),
            },
      );
    },
    [getEditingTemplate],
  );
  const handleResetRecipeControls = useCallback(
    (
      applicationId: string,
      templateId: string,
      controlValues?: Record<string, unknown>,
    ) => {
      const template = getEditingTemplate(templateId);
      if (!template) {
        return;
      }

      setRecipeControlValues((current) => ({
        ...current,
        [applicationId]: mergeEditingTemplateControlValues(
          template,
          controlValues,
        ),
      }));
    },
    [getEditingTemplate],
  );
  const handleUpdateRecipeControls = useCallback(
    (
      applicationId: string,
      templateId: string,
      controlValues?: Record<string, unknown>,
    ) => {
      if (!selectedTimelineClip) {
        return;
      }

      const template = getEditingTemplate(templateId);
      if (!template) {
        toast.error(
          translateNow("Recipe unavailable"),
          translateNow("This recipe definition is no longer available."),
        );
        return;
      }

      const nextControlValues =
        recipeControlValues[applicationId] ||
        mergeEditingTemplateControlValues(template, controlValues);
      const updated = updateEditingTemplateApplication(
        selectedTimelineClip.id,
        applicationId,
        nextControlValues,
      );

      if (!updated) {
        toast.error(
          translateNow("Could not update recipe"),
          translateNow("The recipe controls could not be saved for this clip."),
        );
        return;
      }

      toast.success(
        translateNow("Recipe updated"),
        translateNow("{name} was updated on this clip.", { name: String(template.name) }),
      );
    },
    [
      getEditingTemplate,
      recipeControlValues,
      selectedTimelineClip,
      updateEditingTemplateApplication,
    ],
  );
  const showVideoControls = clipType === "video" || clipType === "image";
  const showTransformControls =
    clipType === "video" ||
    clipType === "image" ||
    clipType === "text" ||
    clipType === "shape" ||
    clipType === "svg" ||
    clipType === "sticker";

  const tabIds = useMemo(
    () => getTabIdsForClipType(clipType as InspectorClipType | null),
    [clipType],
  );

  const requestedSection = useInspectorNavigationStore((s) => s.request);
  const inspectorTabs = useMemo(() => getInspectorTabOptions(clipType as InspectorClipType | null), [clipType]);
  const inspectorScope = `${project.id}:${clipType ?? "none"}:${clipId}`;
  const [inspectorTabState, setInspectorTabState] = useState({ scope: "", value: "transform", effectsVisited: false });
  const selectInspectorTab = useCallback((value: string) => {
    setInspectorTabState(previous => ({ scope: inspectorScope, value,
      effectsVisited: value === "effects" || (previous.scope === inspectorScope && previous.effectsVisited) }));
  }, [inspectorScope]);
  useEffect(() => {
    setInspectorTabState(previous => previous.scope === inspectorScope ? previous
      : { scope: inspectorScope, value: inspectorTabs[0]?.value ?? "transform", effectsVisited: false });
  }, [inspectorScope, inspectorTabs]);
  useEffect(() => {
    if (!requestedSection || requestedSection.clipId !== clipId
      || useInspectorNavigationStore.getState().request !== requestedSection) return;
    const tab = getInspectorTabForSection(clipType as InspectorClipType | null, requestedSection.sectionId);
    if (tab) selectInspectorTab(tab);
  }, [requestedSection, clipId, clipType, selectInspectorTab]);
  const visibleInspectorTab = inspectorTabState.scope === inspectorScope && inspectorTabs.some(tab => tab.value === inspectorTabState.value)
    ? inspectorTabState.value : inspectorTabs[0]?.value ?? "transform";
  // Tab panels mount on first visit and stay mounted (their open sections and drafts survive a tab switch). Mounting
  // every panel with the selection made selecting a clip one ~30 ms commit (and a forced style recalc) at 400 clips.
  const mountedTabsRef = useRef<{ key: string; tabs: Set<string> }>({ key: "", tabs: new Set() });
  const mountedKey = `${project.id}:${clipId}:${inspectorScope}`;
  if (mountedTabsRef.current.key !== mountedKey) mountedTabsRef.current = { key: mountedKey, tabs: new Set() };
  mountedTabsRef.current.tabs.add(visibleInspectorTab);
  const tabMounted = (tab: string): boolean => mountedTabsRef.current.tabs.has(tab);
  const hasEffectsTab = inspectorTabs.some(tab => tab.value === "effects");
  const mountGraphicEffects = !hasEffectsTab || visibleInspectorTab === "effects"
    || (inspectorTabState.scope === inspectorScope && inspectorTabState.effectsVisited);

  const effectsControls = tabIds.includes("effects") ? (
    <div
      className="workspace-inspector-effects-group"
      hidden={visibleInspectorTab !== (hasEffectsTab ? "effects" : "transform")}
    >
      <InspectorSection
        defaultOpen={hasEffectsTab}
        title={t("Effects · {value}", { value: (selectedClip?.effects?.length ?? 0) + (selectedTimelineClip?.colorGrading?.lut ? 1 : 0) })}
        sectionId="effects-overview"
        sectionIds={[...EFFECT_SECTION_IDS, ...(showVideoControls ? ANIMATION_SECTION_IDS : [])]}
      >
        <EffectsTab
          clipId={clipId}
          clipType={clipType}
          selectedClip={selectedClip}
          selectedTimelineClip={selectedTimelineClip}
          showVideoControls={showVideoControls}
          showVideoEffects={showVideoEffects}
          showTextSection={showTextSection}
          appliedEditingTemplates={appliedEditingTemplates}
          getEditingTemplate={getEditingTemplate}
          removeEditingTemplateApplication={
            removeEditingTemplateApplication
          }
          expandedRecipeApplicationId={
            expandedRecipeApplicationId
          }
          setExpandedRecipeApplicationId={
            setExpandedRecipeApplicationId
          }
          recipeControlValues={recipeControlValues}
          setRecipeControlValues={setRecipeControlValues}
          handleRecipeControlChange={handleRecipeControlChange}
          handleToggleRecipeControls={handleToggleRecipeControls}
          handleResetRecipeControls={handleResetRecipeControls}
          handleUpdateRecipeControls={handleUpdateRecipeControls}
        />
        {showVideoControls && tabIds.includes("animate") && (
          <div
            hidden={
              !(
                visibleInspectorTab === "animate" ||
                visibleInspectorTab === "transform"
              )
            }
          >
            <AnimateTab
              clipId={clipId}
              clipType={clipType}
              showTextSection={showTextSection}
            />
          </div>
        )}
      </InspectorSection>
    </div>
  ) : null;

  // Essential Graphics: a selected graphic shows only the controls its author exposed.
  const graphicInstance =
    project.graphicInstances?.length && selectedClipIds.length > 0
      ? selectedGraphicInstance(project, selectedClipIds) ??
        // A rendered linked composition is an ordinary media clip; its inspector offers Restore Unrendered.
        selectedClipIds.map((id) => linkedInstanceOfBakedClip(project, id)).find((instance) => instance !== undefined)
      : undefined;
  if (graphicInstance) {
    return (
      <div data-tour="inspector" data-clip-type="graphic" className="w-full min-w-0 bg-bg-1 flex flex-col h-full overflow-hidden">
        <ScrollArea className="flex-1 min-h-0">
          <GraphicInspector key={graphicInstance.id} instance={graphicInstance} />
        </ScrollArea>
      </div>
    );
  }

  return (
    <div
      data-tour="inspector"
      data-clip-type={clipType ?? undefined}
      className="w-full min-w-0 bg-bg-1 flex flex-col h-full overflow-hidden"
    >
      {selectedTransition ? <h2 className="workspace-transition-heading">{t("Transition")}</h2> : selectedClip && (
        <WorkspaceTabs
          label="Inspector sections"
          value={visibleInspectorTab}
          onChange={selectInspectorTab}
          options={inspectorTabs}
        />
      )}
      {selectedClip && tabIds.length > 0 && (
        <InspectorClipHeader
          name={
            project.mediaLibrary.items.find(
              (m) => m.id === selectedClip.mediaId,
            )?.name ??
            (typeof selectedTimelineClip?.metadata?.compoundClipName === "string" ? selectedTimelineClip.metadata.compoundClipName : undefined) ??
            (clipType === "text"
              ? `Title · ${useProjectStore.getState().getTextClip(clipId)?.text ?? "Text"}`
              : clipType
                ? clipType.charAt(0).toUpperCase() + clipType.slice(1)
                : "Clip")
          }
          durationSeconds={selectedClip.duration}
          typeLabel={clipType ?? "clip"}
          trackBadge={getTrackBadge(project.timeline.tracks, selectedClip.trackId)}
          thumbnailUrl={
            project.mediaLibrary.items.find(
              (m) => m.id === selectedClip.mediaId,
            )?.thumbnailUrl
          }
          timeRange={`${formatFrameTimecode(selectedClip.startTime ?? 0, project.settings.frameRate)} → ${formatFrameTimecode((selectedClip.startTime ?? 0) + selectedClip.duration, project.settings.frameRate)}`}
          sourceRange={clipSourceTimecodeRange(project.mediaLibrary.items.find((m) => m.id === selectedClip.mediaId), selectedClip)}
          onReset={clipType === "text" || clipType === "audio" ? undefined : () => { void resetClipTransform(selectedClip.id); }}
        />
      )}

      <ScrollArea className={`flex-1 min-h-0 ${selectedTransition ? "workspace-transition-scroll" : ""}`}>
        <div
          {...(selectedClip
            ? workspaceTabPanel("Inspector sections", visibleInspectorTab)
            : {})}
          className="workspace-inspector-content"
        >
          {selectedClipIds.length > 1 ? (
            <MultiClipInspector clipIds={selectedClipIds} />
          ) : selectedClip ? (
            <InspectorTabErrorBoundary key={`${project.id}:${clipId}`}>
              <div className="workspace-inspector-tab-stack" data-clip-type={clipType}>
                {tabIds.includes("transform") && (
                  <div
                    className="workspace-inspector-transform-group"
                    hidden={!(visibleInspectorTab === "transform")}
                  >
                    {tabMounted("transform") && (
                      <TransformTab
                        clipId={clipId}
                        clipType={clipType}
                        selectedClip={selectedClip}
                        showTransformControls={showTransformControls}
                        showVideoControls={showVideoControls}
                        transform={transform}
                        canvasWidth={project.settings.width}
                        canvasHeight={project.settings.height}
                        handleTransformChange={handleTransformChange}
                        afterPrimary={effectsControls}
                      />
                    )}
                  </div>
                )}

                {tabIds.includes("style") && (
                  <div
                    hidden={
                      visibleInspectorTab !== "style"
                    }
                  >
                    {tabMounted("style") && (
                      <StyleTab
                        clipId={clipId}
                        showTextSection={showTextSection}
                        showShapeSection={showShapeSection}
                        showSVGSection={showSVGSection}
                      />
                    )}
                  </div>
                )}

                {tabIds.includes("color") && (
                  <div hidden={!(visibleInspectorTab === "color")}>
                    {tabMounted("color") && (
                      <ColorTab
                        clipId={clipId}
                        showColorGrading={showColorGrading}
                      />
                    )}
                  </div>
                )}

                {!showVideoControls && mountGraphicEffects && effectsControls}

                {tabIds.includes("audio") && (
                  <div hidden={!(visibleInspectorTab === "audio")}>
                    {tabMounted("audio") && (
                      <AudioTab
                        clipId={clipId}
                        clipType={clipType}
                        showAudioEffects={showAudioEffects}
                        noiseReductionSectionTitle={noiseReductionSectionTitle}
                        selectedNoiseReductionEffect={
                          selectedNoiseReductionEffect
                        }
                      />
                    )}
                  </div>
                )}

                {tabIds.includes("speed") && (
                  <div hidden={!(visibleInspectorTab === "speed")}>
                    {tabMounted("speed") && (
                      <SpeedTab
                        showVideoControls={showVideoControls}
                        showSpeedControls={showVideoControls || clipType === "audio"}
                        selectedClip={selectedClip}
                      />
                    )}
                  </div>
                )}

                {!showVideoControls && tabIds.includes("animate") && (
                  <div
                    hidden={
                      visibleInspectorTab !== "animate"
                    }
                  >
                    {tabMounted("animate") && (
                      <AnimateTab
                        clipId={clipId}
                        clipType={clipType}
                        showTextSection={showTextSection}
                      />
                    )}
                  </div>
                )}
              </div>
            </InspectorTabErrorBoundary>
          ) : selectedTransition && transitionClipA ? (
            <TransitionInspector
              clipA={transitionClipA}
              clipB={transitionClipB ?? undefined}
              edge={selectedTransition.edge}
              transition={selectedTransition}
              onTransitionUpdate={(id, updates) => {
                void updateClipTransition(id, updates);
              }}
              onTransitionRemove={(id) => {
                void removeClipTransition(id);
                clearSelection();
              }}
            />
          ) : selectedSubtitle ? (
            <React.Suspense fallback={null}>
              <SubtitleInspector key={selectedSubtitle.id} subtitle={selectedSubtitle} />
            </React.Suspense>
          ) : (
            <EmptyState />
          )}
        </div>
      </ScrollArea>
    </div>
  );
});

export const InspectorPanel: React.FC = () => {
  useEffect(() => {
    prefetchInspectorPanels();
  }, []);
  // Deferred: the timeline paints the new selection first, the (large) inspector tree follows
  // in a low-priority pass that React can interrupt if another click arrives. The tree lives in a
  // memoised body fed the deferred value, so the urgent selection render stops at this shell
  // instead of re-running the whole inspector against the previous selection.
  const liveSelection = useUIStore((state) => state.selectedItems);
  // While a clip is being dragged the inspector keeps what it showed; it catches up just after the drop.
  const dragging = useSyncExternalStore(subscribeClipDragActivity, isClipDragActive, () => false);
  const heldSelection = useRef(liveSelection);
  if (!dragging) heldSelection.current = liveSelection;
  const selectedItems = useDeferredValue(heldSelection.current);
  return (
    <InspectorSelectionProvider value={selectedItems}>
      <InspectorPanelBody selectedItems={selectedItems} />
    </InspectorSelectionProvider>
  );
};

