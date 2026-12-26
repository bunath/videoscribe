import { Button as ShadcnButton, DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from "@openreel/ui";
import { ChevronDown, Cloud, Monitor } from "@/icons/lucide-compat";
import { MediaLibraryIcon } from "@/icons/media-library";
import { useT } from "@openreel/i18n/react";
import { isScribeEmbedded } from "../../scribe-embed";
import { requestScribeCloudPicker } from "../../services/scribe-cloud-picker";

type ImportSplitButtonProps = {
  onImportFromComputer: () => void;
};

// Clipchamp-style split Import button: the main part imports from this
// computer, the chevron opens the source menu. Inside Scribe the menu also
// offers the Scribe cloud picker; outside Scribe there is no host, so the
// button stays a single Import button.
export const ImportSplitButton = ({ onImportFromComputer }: ImportSplitButtonProps) => {
  const t = useT();
  if (!isScribeEmbedded()) {
    return (
      <ShadcnButton variant="outline" className="workspace-import-big" onClick={onImportFromComputer}>
        <MediaLibraryIcon name="import" />{t("Import")}
      </ShadcnButton>
    );
  }
  return (
    <div className="workspace-import-split" role="group" aria-label={t("Import")}>
      <ShadcnButton variant="outline" className="workspace-import-big" onClick={onImportFromComputer}>
        <MediaLibraryIcon name="import" />{t("Import")}
      </ShadcnButton>
      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <ShadcnButton variant="outline" size="icon" className="workspace-import-split-chevron" aria-label={t("More import options")}>
            <ChevronDown size={16} aria-hidden />
          </ShadcnButton>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="start">
          <DropdownMenuItem onSelect={onImportFromComputer}><Monitor size={14} />{t("From this computer")}</DropdownMenuItem>
          <DropdownMenuItem onSelect={() => { void requestScribeCloudPicker(); }}><Cloud size={14} />{t("From Scribe")}</DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>
    </div>
  );
};
