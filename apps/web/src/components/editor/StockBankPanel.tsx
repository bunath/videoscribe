import { useState } from "react";
import { OpenversePanel } from "./OpenversePanel";
import { StockFootagePanel } from "./StockFootagePanel";
import { WorkspaceTabs, workspaceTabPanel } from "./WorkspacePrimitives";
import { useT } from "@openreel/i18n/react";

type StockBankTab = "images" | "audio" | "gif" | "videos";

/**
 * Banque de stock façon Clipchamp : images, sons et GIF libres de droits
 * via Openverse (Creative Commons, sans clé API) et vidéos via
 * Wikimedia Commons. Cliquer sur « Ajouter » télécharge le média et
 * l'ajoute au projet puis à la timeline.
 */
export function StockBankPanel() {
  const t = useT();
  const [tab, setTab] = useState<StockBankTab>("images");
  return (
    <div className="flex min-h-0 flex-1 flex-col" data-testid="stock-bank">
      <WorkspaceTabs
        label={t("Stock bank")}
        value={tab}
        onChange={(value) => setTab(value as StockBankTab)}
        options={[
          { value: "images", label: t("Images") },
          { value: "audio", label: t("Audio") },
          { value: "gif", label: t("GIF") },
          { value: "videos", label: t("Videos") },
        ]}
      />
      <div
        className="flex min-h-0 flex-1 flex-col pt-2.5"
        {...workspaceTabPanel("Stock bank", tab)}
      >
        {tab === "images" && <OpenversePanel kind="image" />}
        {tab === "audio" && <OpenversePanel kind="audio" />}
        {tab === "gif" && <OpenversePanel kind="gif" />}
        {tab === "videos" && <StockFootagePanel />}
      </div>
    </div>
  );
}
