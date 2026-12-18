import "../../test/install-local-storage-mock";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { GraphicsEngine, TitleEngine } from "@openreel/core";
import { WelcomeScreen } from "./WelcomeScreen";
import { useProjectStore } from "../../stores/project-store";
import { useEngineStore } from "../../stores/engine-store";
import { useUIStore } from "../../stores/ui-store";
import { useOnboardingStore } from "../../stores/onboarding-store";

const mocks = vi.hoisted(() => ({ navigate: vi.fn(), track: vi.fn(), failCreate: false }));
vi.mock("../../services/project-creation", async (importOriginal) => {
  const actual = await importOriginal<typeof import("../../services/project-creation")>();
  return {
    ...actual,
    createEditorProject: (...args: Parameters<typeof actual.createEditorProject>) =>
      mocks.failCreate ? Promise.reject(new Error("boom")) : actual.createEditorProject(...args),
  };
});
vi.mock("../../services/auto-save", () => ({
  checkForRecovery: () => Promise.resolve([]),
}));
vi.mock("../../hooks/use-router", () => ({
  useRouter: () => ({ navigate: mocks.navigate }),
}));
vi.mock("../../hooks/useEditorPreload", () => ({ useEditorPreload: () => {} }));
vi.mock("../../hooks/usePhoneEditor", () => ({ usePhoneEditor: () => false }));
vi.mock("../../hooks/useAnalytics", () => ({
  useAnalytics: () => ({ track: mocks.track }),
  AnalyticsEvents: { PROJECT_CREATED: "project_created" },
}));

type OpenReelWindow = { openreel?: { platform: "desktop" } };
const win = window as unknown as OpenReelWindow;

beforeEach(() => {
  vi.clearAllMocks();
  mocks.failCreate = false;
  win.openreel = { platform: "desktop" };
  useEngineStore.setState({ titleEngine: new TitleEngine(), graphicsEngine: new GraphicsEngine() });
  useUIStore.setState({ skipWelcomeScreen: false });
  useOnboardingStore.setState({
    status: "unseen",
    skippedBy: undefined,
    openSheet: null,
    bandOpen: false,
    formatChosenProjectId: undefined,
  });
});
afterEach(() => {
  cleanup();
  delete win.openreel;
});

describe("WelcomeScreen simplified home", () => {
  it("shows only the create button and recent projects, no band, no templates, no AI", async () => {
    render(<WelcomeScreen />);
    expect(screen.getByRole("button", { name: "Create a video" })).toBeEnabled();
    // Recent projects list is on the home itself (empty state while no saves exist).
    expect(await screen.findByText("No Recent Projects")).toBeInTheDocument();
    // No first-run onboarding band (it carried the "Edit with AI" tile).
    expect(screen.queryByRole("group", { name: "Choose how to start" })).toBeNull();
    expect(screen.queryByText("Edit with AI")).toBeNull();
    expect(screen.queryByText("Or just pick a format and start")).toBeNull();
    // No templates entry point, no format cards.
    expect(screen.queryByRole("button", { name: "Browse templates" })).toBeNull();
    expect(screen.queryByRole("button", { name: /Create (Vertical|Horizontal|Square) project/ })).toBeNull();
    // Non-modal: nothing but the screen itself is fixed-position and no dialog is open.
    expect(screen.queryByRole("dialog")).toBeNull();
  });

  it("renders the same simple home on the web build", () => {
    delete win.openreel;
    render(<WelcomeScreen />);
    expect(screen.getByRole("button", { name: "Create a video" })).toBeEnabled();
    expect(screen.queryByRole("group", { name: "Choose how to start" })).toBeNull();
    expect(screen.queryByRole("button", { name: "Browse templates" })).toBeNull();
  });

  it("renders the simple home for initialTab='templates' instead of a template gallery", () => {
    render(<WelcomeScreen initialTab="templates" />);
    expect(screen.getByRole("button", { name: "Create a video" })).toBeEnabled();
    expect(screen.queryByRole("button", { name: "Browse templates" })).toBeNull();
    expect(screen.queryByText("Templates")).toBeNull();
  });

  it("renders the simple home for initialTab='recent'", async () => {
    render(<WelcomeScreen initialTab="recent" />);
    expect(screen.getByRole("button", { name: "Create a video" })).toBeEnabled();
    expect(await screen.findByText("No Recent Projects")).toBeInTheDocument();
  });

  it("clicking Create a video retires onboarding as 'format' and marks the format chosen", async () => {
    render(<WelcomeScreen />);
    fireEvent.click(screen.getByRole("button", { name: "Create a video" }));
    // Onboarding is retired only once the project exists.
    await waitFor(() => expect(mocks.navigate).toHaveBeenCalledWith("editor"));
    expect(useOnboardingStore.getState()).toMatchObject({ status: "skipped", skippedBy: "format" });
    expect(useOnboardingStore.getState().formatChosenProjectId).toBe(
      useProjectStore.getState().project.id,
    );
  });

  it("keeps onboarding when project creation fails", async () => {
    mocks.failCreate = true;
    render(<WelcomeScreen />);
    fireEvent.click(screen.getByRole("button", { name: "Create a video" }));
    expect(await screen.findByText("boom")).toBeInTheDocument();
    expect(useOnboardingStore.getState().status).toBe("unseen");
    expect(useOnboardingStore.getState().formatChosenProjectId).toBeUndefined();
    expect(mocks.navigate).not.toHaveBeenCalled();
  });

  it("honours skipWelcomeScreen by going straight to the editor", () => {
    useUIStore.setState({ skipWelcomeScreen: true });
    render(<WelcomeScreen />);
    expect(mocks.navigate).toHaveBeenCalledWith("editor");
  });

  it("does not auto-skip to the editor when an initial tab was requested", () => {
    useUIStore.setState({ skipWelcomeScreen: true });
    render(<WelcomeScreen initialTab="templates" />);
    expect(mocks.navigate).not.toHaveBeenCalled();
    expect(screen.getByRole("button", { name: "Create a video" })).toBeEnabled();
  });
});
