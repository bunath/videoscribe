import "../../test/install-local-storage-mock";
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { Toolbar } from "./Toolbar";
import { useProjectStore } from "../../stores/project-store";
import { useTimelineStore } from "../../stores/timeline-store";
import { useUIStore } from "../../stores/ui-store";
import { createEmptyProject } from "../../stores/project/project-helpers";
import type { ExportRunnerState } from "../../services/export-runner";

const phoneMode = vi.hoisted(() => ({ current: false }));
const scribeMode = vi.hoisted(() => ({ current: true }));
const runner = vi.hoisted(() => ({
  state: { isExporting: false, progress: 0, phase: "idle", error: null, complete: false } as ExportRunnerState,
  runExport: vi.fn(), runAudioExport: vi.fn(), showSavePicker: vi.fn(),
  markComplete: vi.fn(), beginExport: vi.fn(), finishExportSoon: vi.fn(), failExport: vi.fn(), cancel: vi.fn(), resetError: vi.fn(),
}));
const updateSettings = vi.hoisted(() => vi.fn(async () => ({ success: true })));
vi.mock("../../services/export-runner", () => ({
  useExportRunner: () => runner,
  extForFormat: (format: string) => format,
  exportFilename: (name: string, ext: string) => `${name}.${ext}`,
}));
vi.mock("../../scribe-embed", () => ({ isScribeEmbedded: () => scribeMode.current }));
vi.mock("../../hooks/usePhoneEditor", () => ({ usePhoneEditor: () => phoneMode.current }));
vi.mock("../../hooks/useAnalytics", () => ({ useAnalytics: () => ({ track: vi.fn() }), AnalyticsEvents: { PROJECT_EXPORTED: "exported" } }));
vi.mock("./chat/AIConnectionDialog", () => ({ AIConnectionDialog: () => null }));
vi.mock("./ProjectPackageDialog", () => ({ ProjectPackageDialog: () => <div role="dialog">Project backups</div> }));
vi.mock("../../desktop/editor/DesktopExportButton", () => ({ DesktopExportButton: () => null }));
vi.mock("../../desktop/shell/WindowControls", () => ({ WindowControls: () => null }));
vi.mock("./ScreenRecorder", () => ({ ScreenRecorder: () => null }));
vi.mock("./inspector/HistoryPanel", () => ({ HistoryPanel: () => null }));
vi.mock("./settings/SettingsDialog", () => ({ SettingsDialog: () => null }));
vi.mock("./CompressDialog", () => ({ CompressDialog: () => null }));
// Le vrai composant n'affiche que l'icône nuage en mode compact ; le mock
// respecte la prop pour vérifier que la barre du haut la passe bien.
vi.mock("./WorkspaceSaveStatus", () => ({ WorkspaceSaveStatus: ({ compact }: { compact?: boolean }) => <span data-testid="save-status">{compact ? "" : "Saved"}</span> }));
vi.mock("./ExportDialog", () => ({ ExportDialog: () => null }));

const originalDesktop = window.openreel;
const originalUpdateSettings = useProjectStore.getState().updateSettings;
beforeEach(() => {
  vi.clearAllMocks();
  phoneMode.current = false;
  scribeMode.current = true;
  Object.assign(runner.state, { isExporting: false, progress: 0, phase: "idle", error: null, complete: false });
  const empty = createEmptyProject("Mockup header QA");
  const project = { ...empty, settings: { ...empty.settings, width: 1920, height: 1080, frameRate: 30 }, timeline: { ...empty.timeline, duration: 5 } };
  useProjectStore.setState({ project, updateSettings: updateSettings as never });
  useTimelineStore.setState({ loopStart: 0, loopEnd: 0, playbackLockedReason: null });
  useUIStore.setState({ activeModal: null, effectApplicationClipId: null, selectedItems: [], exportState: { isExporting: false, progress: 0, phase: "idle" } });
  Object.defineProperty(window, "openreel", { configurable: true, value: undefined });
});
afterEach(() => {
  cleanup();
  useProjectStore.setState({ updateSettings: originalUpdateSettings });
  Object.defineProperty(window, "openreel", { configurable: true, value: originalDesktop });
});

// Barre du haut façon mockup Clipchamp : pas de logo, juste le nom du projet
// (avec crayon pour renommer et nuage de sauvegarde), puis Taille /
// Partager / Exporter. Pas de résolution, pas de « Saved », pas
// d'enregistrement d'écran.
describe("Toolbar Clipchamp mockup header (Scribe mode)", () => {
  it("has no logo, no resolution, no Saved label and no screen recorder button", () => {
    render(<Toolbar />);
    expect(screen.queryByText("Scribe vidéo")).toBeNull();
    expect(screen.queryByText("OpenReel")).toBeNull();
    expect(screen.queryByText(/1920×1080/)).toBeNull();
    expect(screen.queryByText("Saved")).toBeNull();
    expect(screen.queryByRole("button", { name: "Enregistrer écran" })).toBeNull();
    expect(screen.getByTestId("save-status")).toBeInTheDocument();
  });

  it("shows the project name with a rename button, then Size, Share and Export", () => {
    render(<Toolbar />);
    expect(screen.getByLabelText("Project name")).toHaveValue("Mockup header QA");
    expect(screen.getByRole("button", { name: "Rename project" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Size" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Share" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Export" })).toBeInTheDocument();
  });

  it("focuses the project name input from the rename button", async () => {
    render(<Toolbar />);
    const input = screen.getByLabelText("Project name");
    const rename = screen.getByRole("button", { name: "Rename project" });
    await act(async () => { fireEvent.click(rename); });
    expect(document.activeElement).toBe(input);
  });
});
