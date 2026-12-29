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
const runner = vi.hoisted(() => ({
  state: {
    isExporting: false,
    progress: 0,
    phase: "idle",
    error: null,
    complete: false,
    downloadable: null,
    downloadError: null,
    downloadedFilename: null,
  } as ExportRunnerState,
  runExport: vi.fn(),
  runAudioExport: vi.fn(),
  showSavePicker: vi.fn(),
  markComplete: vi.fn(),
  beginExport: vi.fn(),
  finishExportSoon: vi.fn(),
  failExport: vi.fn(),
  cancel: vi.fn(),
  resetError: vi.fn(),
  downloadExport: vi.fn(),
  resetExport: vi.fn(),
}));
vi.mock("../../services/export-runner", () => ({
  useExportRunner: () => runner,
  extForFormat: (format: string) => format,
  exportFilename: (name: string, ext: string) => `${name}.${ext}`,
}));
vi.mock("../../scribe-embed", () => ({ isScribeEmbedded: () => true }));
vi.mock("../../hooks/usePhoneEditor", () => ({ usePhoneEditor: () => phoneMode.current }));
vi.mock("../../hooks/useAnalytics", () => ({ useAnalytics: () => ({ track: vi.fn() }), AnalyticsEvents: { PROJECT_EXPORTED: "exported" } }));
vi.mock("./chat/AIConnectionDialog", () => ({ AIConnectionDialog: () => null }));
vi.mock("./ProjectPackageDialog", () => ({ ProjectPackageDialog: () => null }));
vi.mock("../../desktop/editor/DesktopExportButton", () => ({ DesktopExportButton: () => null }));
vi.mock("../../desktop/shell/WindowControls", () => ({ WindowControls: () => null }));
vi.mock("./ScreenRecorder", () => ({ ScreenRecorder: () => null }));
vi.mock("./inspector/HistoryPanel", () => ({ HistoryPanel: () => null }));
vi.mock("./settings/SettingsDialog", () => ({ SettingsDialog: () => null }));
vi.mock("./CompressDialog", () => ({ CompressDialog: () => null }));
vi.mock("./WorkspaceSaveStatus", () => ({ WorkspaceSaveStatus: () => <span>Saved</span> }));
vi.mock("./ExportDialog", () => ({ ExportDialog: () => null }));

const originalDesktop = window.openreel;
const originalRename = useProjectStore.getState().renameProject;

function setRunnerState(patch: Partial<ExportRunnerState>) {
  Object.assign(runner.state, patch);
}

function renderToolbar() {
  return render(<Toolbar />);
}

function openScribeExportDialog() {
  const utils = renderToolbar();
  fireEvent.click(screen.getByRole("button", { name: "Export" }));
  expect(screen.getByRole("dialog", { name: "Exporter la vidéo" })).toBeInTheDocument();
  return utils;
}

beforeEach(() => {
  vi.clearAllMocks();
  phoneMode.current = false;
  Object.assign(runner.state, {
    isExporting: false,
    progress: 0,
    phase: "idle",
    error: null,
    complete: false,
    downloadable: null,
    downloadError: null,
    downloadedFilename: null,
  });
  const empty = createEmptyProject("Scribe export QA");
  const project = {
    ...empty,
    settings: { ...empty.settings, width: 1280, height: 720, frameRate: 24 },
    timeline: { ...empty.timeline, duration: 5 },
  };
  useProjectStore.setState({ project, renameProject: originalRename });
  useTimelineStore.setState({ loopStart: 1, loopEnd: 2, playbackLockedReason: null });
  useUIStore.setState({
    activeModal: null,
    effectApplicationClipId: null,
    selectedItems: [],
    exportState: { isExporting: false, progress: 0, phase: "idle" },
  });
  Object.defineProperty(window, "openreel", { configurable: true, value: undefined });
});

afterEach(() => {
  cleanup();
  Object.defineProperty(window, "openreel", { configurable: true, value: originalDesktop });
});

describe("Scribe export dialog download", () => {
  it("opens the Scribe export dialog from the header Export button", () => {
    openScribeExportDialog();
    expect(screen.getByRole("heading", { name: "Exporter la vidéo" })).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Télécharger sur mon PC" })).not.toBeInTheDocument();
  });

  it("offers the PC download after a completed Scribe export", () => {
    const { rerender } = openScribeExportDialog();
    setRunnerState({
      complete: true,
      phase: "Saved!",
      progress: 100,
      downloadable: { filename: "Clip.mp4", size: 37_700_000 },
    });
    rerender(<Toolbar />);

    expect(screen.getByText("Vidéo enregistrée dans Scribe.")).toBeInTheDocument();
    expect(screen.getByText(/Clip\.mp4/)).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Télécharger sur mon PC" }));
    expect(runner.downloadExport).toHaveBeenCalledTimes(1);
  });

  it("shows the download error without hiding the completed save", () => {
    const { rerender } = openScribeExportDialog();
    setRunnerState({
      complete: true,
      phase: "Saved!",
      progress: 100,
      downloadable: { filename: "Clip.mp4", size: 1234 },
      downloadError: "Le fichier exporté n'est plus disponible.",
    });
    rerender(<Toolbar />);

    expect(screen.getByText("Vidéo enregistrée dans Scribe.")).toBeInTheDocument();
    expect(screen.getByRole("alert")).toHaveTextContent("Le fichier exporté n'est plus disponible.");
    expect(screen.getByRole("button", { name: "Télécharger sur mon PC" })).toBeInTheDocument();
  });

  it("shows the download confirmation once the download started", () => {
    const { rerender } = openScribeExportDialog();
    setRunnerState({
      complete: true,
      phase: "Saved!",
      progress: 100,
      downloadedFilename: "Clip.mp4",
    });
    rerender(<Toolbar />);

    expect(screen.getByText(/Téléchargement lancé : Clip\.mp4/)).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Télécharger sur mon PC" })).not.toBeInTheDocument();
  });

  it("falls back to the timed reset when the dialog was closed during the export", async () => {
    openScribeExportDialog();
    let resolveExport!: () => void;
    const exportDone = new Promise<void>((resolve) => {
      resolveExport = resolve;
    });
    runner.runExport.mockImplementation(() => exportDone);
    runner.showSavePicker.mockResolvedValue({ write: vi.fn(), close: vi.fn(), abort: vi.fn() });

    fireEvent.click(screen.getByRole("button", { name: /720p/ }));
    await waitFor(() => expect(runner.runExport).toHaveBeenCalled());

    fireEvent.click(screen.getByRole("button", { name: "Fermer" }));
    expect(runner.resetExport).toHaveBeenCalledTimes(1);
    expect(screen.queryByRole("dialog", { name: "Exporter la vidéo" })).not.toBeInTheDocument();

    await act(async () => {
      resolveExport();
      await exportDone;
    });
    await waitFor(() => expect(runner.finishExportSoon).toHaveBeenCalledTimes(1));
  });

  it("resets the export state when the dialog is closed", () => {
    const { rerender } = openScribeExportDialog();
    setRunnerState({
      complete: true,
      phase: "Saved!",
      progress: 100,
      downloadable: { filename: "Clip.mp4", size: 1234 },
    });
    rerender(<Toolbar />);

    fireEvent.click(screen.getByRole("button", { name: "Fermer" }));
    expect(runner.resetExport).toHaveBeenCalledTimes(1);
    expect(screen.queryByRole("dialog", { name: "Exporter la vidéo" })).not.toBeInTheDocument();
  });
});
