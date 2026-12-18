import {
  Film,
  Music2,
  Type,
  PanelsTopLeft,
  Shapes,
  FolderSearch,
} from "lucide-react";
import {
  Button,
  Tooltip,
  TooltipContent,
  TooltipProvider,
  TooltipTrigger,
} from "@openreel/ui";
import { useUIStore } from "../../stores/ui-store";
import {
  useEditorWorkspaceStore,
  type AssetSection,
} from "../../stores/editor-workspace-store";
import { useT } from "@openreel/i18n/react";

/**
 * Barre verticale gauche façon Clipchamp : six entrées seulement.
 * Pas de Modèles, pas d'IA, pas d'effets/filtres, pas de réglages ici.
 * "Bibliothèque de contenu" regroupe les médias de stock (vidéos, images,
 * musique, formes, GIPHY...) comme dans Clipchamp.
 */
const tools = [
  ["media", "My media", Film],
  ["content", "Content library", FolderSearch],
  ["text", "Text", Type],
  ["transitions", "Transitions", PanelsTopLeft],
  ["audio", "Music", Music2],
  ["graphics", "Graphics", Shapes],
] as const;

export function EditorActionRail() {
  const t = useT();
  const section = useEditorWorkspaceStore((s) => s.section);
  const setSection = useEditorWorkspaceStore((s) => s.setSection);
  const chatVisible = useUIStore((s) => s.panels.agentChat?.visible ?? false);
  const choose = (value: AssetSection) => {
    setSection(value);
    useUIStore.getState().setPanelVisible("agentChat", false);
  };
  const railButton = (
    label: string,
    active: boolean,
    onClick: () => void,
    icon: React.ReactNode,
  ) => (
    <Tooltip key={label}>
      <TooltipTrigger asChild>
        <Button
          variant="ghost"
          size="icon"
          aria-label={t(label)}
          aria-pressed={active}
          className={`workspace-rail-button ${active ? "is-active bg-accent-soft text-accent" : "hover:bg-hover"}`}
          style={{ width: 60, height: "auto", minHeight: 54, padding: "6px 2px", display: "flex", flexDirection: "column", gap: 3 }}
          onClick={onClick}
        >
          {icon}
          <span className="text-[9px] font-normal leading-[1.15] text-center">{t(label)}</span>
        </Button>
      </TooltipTrigger>
      <TooltipContent side="right">{t(label)}</TooltipContent>
    </Tooltip>
  );
  return (
    <TooltipProvider delayDuration={350}>
      <nav
        data-tour="toolbar"
        aria-label={t("Editor tools")}
        className="workspace-rail"
        style={{ width: 72 }}
      >
        <div className="workspace-rail-scroll" data-testid="workspace-rail-scroll">
        {tools.map(([value, label, Icon]) =>
          railButton(
            label,
            !chatVisible && section === value,
            () => choose(value),
            <Icon />,
          ),
        )}
        </div>
      </nav>
    </TooltipProvider>
  );
}
