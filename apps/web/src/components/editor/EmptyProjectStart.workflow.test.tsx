import "../../test/install-local-storage-mock";
import { act, cleanup, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { useProjectStore } from "../../stores/project-store";
import { EmptyProjectStart } from "./EmptyProjectStart";
import { useOnboardingStore } from "../../stores/onboarding-store";

beforeEach(() => {
  useProjectStore.getState().createNewProject("Format workflow");
});
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  useOnboardingStore.setState({ formatChosenProjectId: undefined });
});

describe("empty project start (Clipchamp: no format gate)", () => {
  it("renders nothing: the editor opens directly without choosing a format", () => {
    render(<EmptyProjectStart />);
    expect(
      screen.queryByRole("heading", { name: "Start your project" }),
    ).toBeNull();
    expect(
      screen.queryByRole("radiogroup", { name: "Project format" }),
    ).toBeNull();
    expect(screen.queryAllByRole("radio")).toHaveLength(0);
    expect(
      screen.queryByRole("button", { name: "Create project" }),
    ).toBeNull();
  });

  it("keeps the default 16:9 format and performs no settings update", () => {
    const updateSettings = vi.spyOn(
      useProjectStore.getState(),
      "updateSettings",
    );
    render(<EmptyProjectStart />);
    expect(useProjectStore.getState().project.settings).toMatchObject({
      width: 1920,
      height: 1080,
      frameRate: 30,
    });
    expect(updateSettings).not.toHaveBeenCalled();
    expect(useProjectStore.getState().actionHistory.getUndoStackSize()).toBe(0);
  });

  it("renders nothing even when no format was ever chosen for this project", () => {
    expect(
      useOnboardingStore.getState().formatChosenProjectId,
    ).toBeUndefined();
    render(<EmptyProjectStart />);
    expect(
      screen.queryByRole("heading", { name: "Start your project" }),
    ).toBeNull();
  });

  it("renders nothing when another project's format was chosen", () => {
    useOnboardingStore.getState().markFormatChosen("some-other-project");
    render(<EmptyProjectStart />);
    expect(
      screen.queryByRole("heading", { name: "Start your project" }),
    ).toBeNull();
  });

  it("renders nothing when the welcome screen already chose this project's format", () => {
    act(() => {
      useOnboardingStore
        .getState()
        .markFormatChosen(useProjectStore.getState().project.id);
    });
    render(<EmptyProjectStart />);
    expect(
      screen.queryByRole("heading", { name: "Start your project" }),
    ).toBeNull();
  });

  it("renders nothing for a replacement project either", () => {
    render(<EmptyProjectStart />);
    act(() =>
      useProjectStore
        .getState()
        .createNewProject("Replacement", { width: 1080, height: 1080 }),
    );
    expect(
      screen.queryByRole("heading", { name: "Start your project" }),
    ).toBeNull();
    expect(useProjectStore.getState().project.name).toBe("Replacement");
  });
});
