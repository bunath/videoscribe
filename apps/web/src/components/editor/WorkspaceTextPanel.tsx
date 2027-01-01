import { useEffect, useMemo, useState } from "react";
import {
  Button,
  ScrollArea,
} from "@openreel/ui";
import { BookmarkPlus, Trash2 } from "lucide-react";
import { toast } from "../../stores/notification-store";
import type { TextAnimation, TextStyle } from "@openreel/core";
import { useProjectStore } from "../../stores/project-store";
import { useTimelineStore } from "../../stores/timeline-store";
import { useUIStore } from "../../stores/ui-store";
import { useEditorWorkspaceStore } from "../../stores/editor-workspace-store";
import { insertTimelineOverlay } from "../../stores/project/insert-timeline-overlay";
import { WorkspaceTabs, workspaceTabPanel } from "./WorkspacePrimitives";
import { CaptionWorkspace } from "./CaptionWorkspace";
import { CaptionQcPanel } from "./CaptionQcPanel";
import { usePhoneEditor } from "../../hooks/usePhoneEditor";
import { TextPresetPreview, type PreviewLine } from "./TextPresetPreview";
import {
  addLowerThird,
  LOWER_THIRD_PRESETS,
  type LowerThirdPresetId,
} from "../../services/lower-third-presets";
import { useT } from "@openreel/i18n/react";
import { translateNow } from "@openreel/i18n/translate";
import { beginPointerDrop } from "./pointer-drop";
import { consumeSuppressPointerDragClick } from "./media-pointer-drag";

type TitlePreset = { name: string; text: string; style: Partial<TextStyle>; animation?: TextAnimation };
const scribeAnimatedTitles: TitlePreset[] = [
  {
    name: "Machine à écrire", text: "Une histoire commence", style: { fontSize: 64, fontWeight: 800, color: "#ffffff", strokeWidth: 0 },
    animation: { preset: "typewriter", params: { easing: "linear" }, inDuration: 1.1, outDuration: 0.3, unit: "character", stagger: 0.025, out: { preset: "fade", params: { easing: "ease-in" }, unit: "word", stagger: 0 } },
  },
  {
    name: "Rebond", text: "À toi de jouer !", style: { fontSize: 74, fontWeight: 800, color: "#d8ff75", strokeWidth: 0 },
    animation: { preset: "bounce", params: { easing: "easeOutBounce", bounceHeight: 34, bounceCount: 2 }, inDuration: 0.8, outDuration: 0.35, unit: "word", stagger: 0.1, out: { preset: "fade", params: { easing: "ease-in" }, unit: "word", stagger: 0 } },
  },
  {
    name: "Bandeau infos", text: "INFO DU JOUR", style: { fontSize: 46, fontWeight: 800, color: "#ffffff", backgroundColor: "#e84444", strokeWidth: 0, textAlign: "left" },
    animation: { preset: "slide-left", params: { easing: "easeOutCubic", slideDistance: 0.45 }, inDuration: 0.55, outDuration: 0.3, unit: "line", stagger: 0, out: { preset: "slide-right", params: { easing: "easeInCubic", slideDistance: 0.35 }, unit: "line", stagger: 0 } },
  },
  {
    name: "Glissement latéral", text: "Un nouveau chapitre", style: { fontSize: 62, fontWeight: 700, color: "#a9d1ff", strokeWidth: 0 },
    animation: { preset: "slide-right", params: { easing: "easeOutCubic", slideDistance: 0.5 }, inDuration: 0.7, outDuration: 0.35, unit: "word", stagger: 0.08, out: { preset: "fade", params: { easing: "ease-in" }, unit: "word", stagger: 0 } },
  },
  {
    name: "Sous-titres animés", text: "Chaque mot prend sa place", style: { fontSize: 54, fontWeight: 700, color: "#fff3b0", strokeWidth: 0 },
    animation: { preset: "word-by-word", params: { easing: "easeOutCubic", wordDelay: 0.1 }, inDuration: 0.85, outDuration: 0.3, unit: "word", stagger: 0.1, out: { preset: "fade", params: { easing: "ease-in" }, unit: "word", stagger: 0 } },
  },
];
const referenceTitles: TitlePreset[] = [
  {
    name: "Bold Title",
    text: "Your Title",
    style: {
      fontSize: 96,
      fontWeight: 800,
      color: "#fff6e6",
      strokeWidth: 0,
      letterSpacing: -2,
    },
  },
  {
    name: "Chapter One",
    text: "Chapter One",
    style: {
      fontFamily: "Fraunces",
      fontSize: 88,
      fontWeight: 600,
      color: "#f2e6d0",
      strokeWidth: 0,
    },
  },
  {
    name: "Minimal",
    text: "MINIMAL",
    style: {
      fontSize: 56,
      fontWeight: 600,
      letterSpacing: 12,
      color: "#e6e7eb",
      strokeWidth: 0,
    },
  },
  {
    name: "Breaking",
    text: "BREAKING",
    style: {
      fontFamily: "Space Grotesk",
      fontSize: 72,
      fontWeight: 700,
      backgroundColor: "#f5d547",
      color: "#111111",
      strokeWidth: 0,
    },
  },
];
export function WorkspaceTextPanel({
  presets,
  defaultStyle,
}: {
  presets: readonly { name: string; text: string; style: Partial<TextStyle> }[];
  defaultStyle: Partial<TextStyle>;
}) {
  const t = useT();
  const tab = useEditorWorkspaceStore((s) => s.textSource);
  const setTab = useEditorWorkspaceStore((s) => s.setTextSource);
  const [showAll, setShowAll] = useState(false);
  const phone = usePhoneEditor();
  const mobileCaptionsOpen = useEditorWorkspaceStore(s => s.mobileCaptionsOpen);
  const [captionMounted, setCaptionMounted] = useState(tab === "captions" || mobileCaptionsOpen);
  useEffect(() => { if (tab === "captions" || mobileCaptionsOpen) setCaptionMounted(true); }, [tab, mobileCaptionsOpen]);
  const [language, setLanguage] = useState("en");
  const [captionStyle, setCaptionStyle] = useState("pop-words");
  const [addingLowerThird, setAddingLowerThird] = useState(false);
  const projectId = useProjectStore((s) => s.project.id);
  const selected = useUIStore((s) => s.selectedItems);
  const selectedTextId = selected.find((s) => s.type === "text-clip")?.id;
  const selectedText = useProjectStore((s) => selectedTextId ? s.project.textClips?.find(
    (clip) => clip.id === selectedTextId,
  ) : undefined);
  const allTitles: TitlePreset[] = [...referenceTitles, ...presets];
  // Tous les titres sont proposés, animés compris (ex. « Machine à écrire »).
  // « Voir tout » étend la liste des fixes.
  const staticTitles = showAll ? allTitles : referenceTitles;
  const visibleTitles = [...scribeAnimatedTitles, ...staticTitles];
  const add = async (text: string, style: Partial<TextStyle>, animation?: TextAnimation) => {
    const time = useTimelineStore.getState().playheadPosition;
    const created = await insertTimelineOverlay(time, 5, (trackId) =>
      useProjectStore.getState().createTextClip(trackId, time, text, 5, style),
    );
    if (created) {
      if (animation) useProjectStore.getState().updateTextAnimation(created.id, animation);
      useUIStore.getState().select({
        type: "text-clip",
        id: created.id,
        trackId: created.trackId,
      });
    }
  };
  const addLowerThirdPreset = async (presetId: LowerThirdPresetId) => {
    setAddingLowerThird(true);
    try {
      const [primary] = await addLowerThird(
        presetId,
        useTimelineStore.getState().playheadPosition,
      );
      useUIStore.getState().select({ type: "text-clip", ...primary });
    } catch (error) {
      toast.error(
        translateNow("Could not add lower third"),
        error instanceof Error ? error.message : translateNow("Try again."),
      );
    } finally {
      setAddingLowerThird(false);
    }
  };
  return (
    <div className="workspace-text-panel flex flex-col min-h-0 h-full">
      <WorkspaceTabs
        label="Text sections"
        value={tab}
        onChange={value => { setTab(value); if (phone && value === "captions") useEditorWorkspaceStore.getState().setMobileCaptionsOpen(true); }}
        options={[
          { value: "text", label: "Text" },
          { value: "captions", label: "Captions" },
          { value: "qc", label: <span title={t("Caption QC: reading speed, rows, durations, gaps")}>QC</span> },
          { value: "saved", label: "Saved styles" },
        ]}
      />
      <ScrollArea
        {...workspaceTabPanel("Text sections", tab === "captions" ? "text" : tab)}
        className="workspace-text-library flex-1 min-h-0"
        hidden={tab === "captions" || tab === "qc"}
      >
        <div className={tab === "saved" ? "px-2.5 pt-2.5 pb-1.5" : `workspace-text-gallery${showAll ? " is-expanded" : ""}`}>
          {tab === "saved" ? (
            <SavedTextStyles onAdd={add} starters={presets} />
          ) : (
            <>
              <Button
                variant="secondary"
                className="workspace-add-text"
                aria-label={t("Add plain text")}
                onClick={() => {
                  void add("New Title", defaultStyle);
                }}
              >
                <span className="workspace-add-text-icon" aria-hidden="true">T</span>
                <span className="workspace-add-text-label">{t("Add plain text")}</span>
                <span className="workspace-add-text-shortcut" aria-hidden="true">T</span>
              </Button>
              <div className="workspace-library-label">
                <span>TITLES</span>
                <Button variant="ghost" onClick={() => setShowAll(!showAll)}>
                  {showAll ? t("Show less") : t("See all")}
                </Button>
              </div>
              <div className="workspace-title-grid">
                {visibleTitles.map((preset) => (
                  <Button
                    key={preset.name}
                    aria-label={preset.name}
                    aria-pressed={selectedText?.text === preset.text}
                    variant="outline"
                    onPointerDown={(e) => {
                      if (e.button !== 0) return;
                      beginPointerDrop(
                        { kind: "text", text: preset.text, style: preset.style, animation: preset.animation },
                        e.clientX,
                        e.clientY,
                        e.pointerId,
                      );
                    }}
                    onClick={() => {
                      if (consumeSuppressPointerDragClick()) return;
                      void add(preset.text, preset.style, preset.animation);
                    }}
                    data-scribe-animation={preset.animation?.preset}
                    className={`workspace-title-preset preset-${preset.name.toLowerCase().replaceAll(" ", "-")}`}
                  >
                    <TitlePresetCard preset={preset} />
                  </Button>
                ))}
              </div>
              <div className="workspace-library-label">
                <span>LOWER THIRDS</span>
              </div>
              <div className="workspace-title-grid">
                {LOWER_THIRD_PRESETS.map((preset) => (
                  <Button
                    key={preset.name}
                    variant="outline"
                    className={`workspace-lower-third ${preset.id === "label" ? "is-label" : ""}`}
                    disabled={addingLowerThird}
                    onClick={() => {
                      void addLowerThirdPreset(preset.id);
                    }}
                    aria-label={preset.name}
                  >
                    <LowerThirdCard preset={preset} />
                  </Button>
                ))}
              </div>
            </>
          )}
        </div>
      </ScrollArea>
      {tab === "qc" && <CaptionQcPanel />}
      {(captionMounted || tab === "captions" || mobileCaptionsOpen) && <CaptionWorkspace key={projectId} active={tab === "captions"} language={language} onLanguageChange={setLanguage} style={captionStyle} onStyleChange={setCaptionStyle}/>}
    </div>
  );
}

const TitlePresetCard = ({ preset }: { preset: TitlePreset }) => {
  const lines = useMemo<PreviewLine[]>(
    () => [{ text: preset.text, style: preset.style, x: 0.5, y: 0.5 }],
    [preset],
  );
  return <TextPresetPreview lines={lines} className={`workspace-preset-canvas scribe-title-preview scribe-title-preview-${preset.animation?.preset ?? "static"}`} />;
};

const LowerThirdCard = ({ preset }: { preset: (typeof LOWER_THIRD_PRESETS)[number] }) => {
  const lines = useMemo<PreviewLine[]>(
    () => [
      { text: preset.text, style: { ...preset.style, fontFamily: "Inter", strokeWidth: 0, letterSpacing: 0 }, x: 0.08, y: 0.7, align: "left", boost: 5 },
      { text: preset.subtitle, style: { ...preset.subtitleStyle, fontFamily: "Inter", strokeWidth: 0, letterSpacing: 0 }, x: 0.08, y: 0.84, align: "left", boost: 5 },
    ],
    [preset],
  );
  return <TextPresetPreview lines={lines} />;
};
/** True when a CSS hex colour is too dark to read on the dark panel. */
function isDarkColor(color: string | undefined): boolean {
  const match = /^#([0-9a-f]{6})$/i.exec(color ?? "");
  if (!match) return false;
  const value = parseInt(match[1], 16);
  const luminance = 0.2126 * ((value >> 16) & 255) + 0.7152 * ((value >> 8) & 255) + 0.0722 * (value & 255);
  return luminance < 70;
}

function SavedTextStyles({
  onAdd,
  starters = [],
}: {
  onAdd: (text: string, style: Partial<TextStyle>) => Promise<void>;
  starters?: readonly TitlePreset[];
}) {
  const t = useT();
  const selected = useUIStore((s) => s.selectedItems);
  const id = selected.find((s) => s.type === "text-clip")?.id;
  const clip = useProjectStore((s) =>
    id ? s.project.textClips?.find((c) => c.id === id) ?? s.getTextClip(id) : undefined,
  );
  const [visibleCount, setVisibleCount] = useState(20);
  const [styles, setStyles] = useState<TitlePreset[]>(() => {
    try {
      const value: unknown = JSON.parse(
        localStorage.getItem("openreel-saved-text-styles") ?? "[]",
      );
      return Array.isArray(value)
        ? value
            .filter(
              (entry): entry is TitlePreset =>
                !!entry &&
                typeof entry.name === "string" &&
                typeof entry.text === "string" &&
                !!entry.style &&
                typeof entry.style === "object",
            )
        : [];
    } catch {
      return [];
    }
  });
  const save = (next: TitlePreset[]) => {
    try {
      localStorage.setItem("openreel-saved-text-styles", JSON.stringify(next));
      setStyles(next);
    } catch {
      toast.error(translateNow("Could not save style"), translateNow("Local storage is unavailable."));
    }
  };
  return (
    <div className="workspace-saved-text-styles">
      <Button
        variant="secondary"
        className="w-full h-8 text-xs"
        disabled={!clip}
        onClick={() => {
          if (clip)
            save([
              ...styles,
              {
                name: clip.text.slice(0, 40) || "Text style",
                text: clip.text,
                style: clip.style,
              },
            ]);
        }}
      >
        <BookmarkPlus size={14} />
        {t("Save selected text style")}
      </Button>
      {!clip && (
        <p className="text-[11px] text-fg-muted mt-2">
          {t("Select a title on the timeline to save its style.")}
        </p>
      )}
      {styles.length === 0 && (
        <div className="mt-3" data-testid="saved-styles-empty">
          <p className="text-[11px] text-fg-muted">
            {t("Styles you save appear here. Until then, start from one of these.")}
          </p>
          <div className="workspace-library-label">
            <span>STARTER STYLES</span>
          </div>
          <div className="grid grid-cols-2 gap-2">
            {starters.slice(0, 6).map((preset) => (
              <Button
                key={preset.name}
                variant="outline"
                aria-label={t("Add {name}", { name: preset.name })}
                className={`workspace-title-preset min-w-0 ${isDarkColor(preset.style.color) ? "bg-fg/90" : ""}`}
                onClick={() => void onAdd(preset.text, preset.style)}
              >
                <span
                  className="truncate"
                  style={{
                    fontFamily: preset.style.fontFamily,
                    fontWeight: preset.style.fontWeight,
                    fontStyle: preset.style.fontStyle,
                    color: preset.style.color,
                  }}
                >
                  {preset.name}
                </span>
              </Button>
            ))}
          </div>
        </div>
      )}
      {styles.slice(-visibleCount).reverse().map((preset, i) => (
        <div key={styles.length - 1 - i} className="flex gap-1 mt-3">
          <Button
            variant="outline"
            className="workspace-title-preset flex-1 min-w-0"
            onClick={() => void onAdd(preset.text, preset.style)}
          >
            <span
              style={{
                fontFamily: preset.style.fontFamily,
                fontWeight: preset.style.fontWeight,
              }}
            >
              {preset.name}
            </span>
          </Button>
          <Button
            variant="ghost"
            size="icon-sm"
            aria-label={t("Delete saved style {name}", { name: preset.name })}
            onClick={() => save(styles.filter((_, j) => styles.length - 1 - i !== j))}
          >
            <Trash2 size={12} />
          </Button>
        </div>
      ))}
      {styles.length > visibleCount && (
        <Button
          variant="secondary"
          className="w-full h-8 text-xs mt-3"
          onClick={() => setVisibleCount((count) => count + 20)}
        >
          {t("Load more styles")}
        </Button>
      )}
    </div>
  );
}
