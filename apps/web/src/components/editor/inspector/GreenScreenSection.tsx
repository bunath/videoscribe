import { useT } from "@openreel/i18n/react";
import React from "react";
import { Button, ColorPicker } from "@openreel/ui";
import { useProjectStore } from "../../../stores/project-store";
import { useColorMonitorStore } from "../../../stores/color-monitor-store";
import { InspectorToggle } from "./shell/InspectorControls";
import { PropertySlider } from "./shell/PropertySlider";

const sliders = [
  ["tolerance", "Tolerance", 0.3],
  ["edgeSoftness", "Edge softness", 0.1],
  ["spillSuppression", "Spill suppression", 0],
] as const;

/**
 * Key colour, eyedropper and matte sliders for one chromaKey effect. Shared by
 * the Green Screen section and the Video Effects list, so the effect is edited
 * in one place with the same controls.
 */
export function ChromaKeyParamsControls({ clipId, effectId, disabled = false }: {
  clipId: string;
  effectId: string;
  disabled?: boolean;
}) {
  const t = useT();
  const clip = useProjectStore(state => state.getClip(clipId));
  const effect = clip?.effects?.find(item => item.type === "chromaKey" && item.id === effectId);
  const picker = useColorMonitorStore(state => state.keyPicker);
  const picking = !!effect && picker?.clipId === clipId && picker.effectId === effect.id;
  React.useEffect(() => () => {
    const state = useColorMonitorStore.getState();
    if (state.keyPicker?.clipId === clipId && state.keyPicker.effectId === effectId) state.setKeyPicker(null);
  }, [clipId, effectId]);

  if (!effect) return null;
  const params = effect.params;
  const rgb = params.keyColor as { r?: number; g?: number; b?: number } | undefined;
  const hex = "#" + [rgb?.r ?? 0, rgb?.g ?? 1, rgb?.b ?? 0].map(channel =>
    Math.round(Math.min(1, Math.max(0, channel)) * 255).toString(16).padStart(2, "0")
  ).join("");
  const update = (patch: Record<string, unknown>) => {
    void useProjectStore.getState().updateVideoEffect(clipId, effect.id, patch);
  };
  return (
    <>
      <ColorPicker label={t("Key color")} value={hex} disabled={disabled} onChange={value => {
        if (!/^#[a-f\d]{6}$/i.test(value)) return;
        const channels = [1, 3, 5].map(offset => parseInt(value.slice(offset, offset + 2), 16) / 255);
        update({ keyColor: { r: channels[0], g: channels[1], b: channels[2] } });
      }} />
      <Button variant="outline" size="sm" disabled={disabled} aria-pressed={picking} onClick={() =>
        useColorMonitorStore.getState().setKeyPicker(picking ? null : { clipId, effectId: effect.id })
      }>{picking ? t("Cancel color pick") : t("Pick color from preview")}</Button>
      {sliders.map(([key, label, fallback]) => <PropertySlider key={key} label={t(label)}
        min={0} max={1} step={0.01} value={Number(params[key] ?? fallback)} isDisabled={disabled}
        formatValue={value => Math.round(value * 100) + "%"} onChange={value => update({ [key]: value })} />)}
    </>
  );
}

export function GreenScreenSection({ clipId, effectId }: { clipId: string; effectId?: string }) {
  const t = useT();
  const clip = useProjectStore(state => state.getClip(clipId));
  const effect = clip?.effects?.find(item => item.type === "chromaKey" && (!effectId || item.id === effectId));

  if (!clip) return null;
  if (!effect) return (
    <Button size="sm" onClick={() => {
      const settings = clip.chromaKey;
      const initial = settings ? { keyColor: settings.keyColor, tolerance: settings.tolerance,
        edgeSoftness: settings.edgeSoftness, spillSuppression: settings.spillSuppression } : undefined;
      void useProjectStore.getState().addVideoEffect(clipId, "chromaKey", initial);
    }}>{t("Enable chroma key")}</Button>
  );
  return (
    <div className="space-y-3">
      <div className="flex items-center justify-between">
        <span>{t("Chroma key")}</span>
        <InspectorToggle ariaLabel={t("Enable chroma key")} checked={effect.enabled !== false}
          onChange={enabled => { void useProjectStore.getState().toggleVideoEffect(clipId, effect.id, enabled); }} />
      </div>
      {effect.enabled !== false && <ChromaKeyParamsControls clipId={clipId} effectId={effect.id} />}
    </div>
  );
}
