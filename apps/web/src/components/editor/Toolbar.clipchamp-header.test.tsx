import "../../test/install-local-storage-mock";
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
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
vi.mock("./WorkspaceSaveStatus", () => ({ WorkspaceSaveStatus: () => <span>Saved</span> }));
vi.mock("./ExportDialog", () => ({ ExportDialog: () => null }));

const originalDesktop = window.openreel;
const originalUpdateSettings = useProjectStore.getState().updateSettings;
beforeEach(() => {
  vi.clearAllMocks();
  phoneMode.current = false;
  scribeMode.current = true;
  Object.assign(runner.state, { isExporting: false, progress: 0, phase: "idle", error: null, complete: false });
  const empty = createEmptyProject("Clipchamp header QA");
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

// Barre du haut façon Clipchamp (mode Scribe) : Taille, Partager, Exporter
// violet. Le partage vidéo n'existe pas côté éditeur : Partager ouvre le
// paquet portable du projet, l'action la plus proche.
describe("Toolbar Clipchamp header (Scribe mode)", () => {
  it("shows Size, Share and a violet Export button, but no Backup button", () => {
    render(<Toolbar />);
    expect(screen.getByRole("button", { name: "Size" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Share" })).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Project backup" })).toBeNull();
    expect(screen.getByRole("button", { name: "Export" })).toHaveClass("bg-accent");
  });

  it("lists the 7 Clipchamp formats and applies 9:16 through updateSettings", async () => {
    render(<Toolbar />);
    const sizeButton = screen.getByRole("button", { name: "Size" });
    fireEvent.keyDown(sizeButton, { key: "Enter" });
    for (const label of ["16:9 · 1920×1080", "9:16 · 1080×1920", "1:1 · 1080×1080", "4:5 · 1080×1350", "4:3 · 1440×1080", "21:9 · 2560×1080", "2:3 · 1000×1500"]) {
      expect(await screen.findByRole("menuitemcheckbox", { name: label })).toBeInTheDocument();
    }
    const current = screen.getByRole("menuitemcheckbox", { name: "16:9 · 1920×1080" });
    expect(current).toHaveAttribute("aria-checked", "true");
    fireEvent.click(screen.getByRole("menuitemcheckbox", { name: "9:16 · 1080×1920" }));
    await waitFor(() => expect(updateSettings).toHaveBeenCalledWith({ width: 1080, height: 1920 }));
  });

  it("does not call updateSettings when the current format is picked again", async () => {
    render(<Toolbar />);
    const sizeButton = screen.getByRole("button", { name: "Size" });
    fireEvent.keyDown(sizeButton, { key: "Enter" });
    fireEvent.click(await screen.findByRole("menuitemcheckbox", { name: "16:9 · 1920×1080" }));
    await act(async () => { await Promise.resolve(); });
    expect(updateSettings).not.toHaveBeenCalled();
  });

  it("opens the project package dialog from Share", async () => {
    render(<Toolbar />);
    expect(screen.queryByRole("dialog")).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Share" }));
    expect(await screen.findByRole("dialog")).toHaveTextContent("Project backups");
  });
});
