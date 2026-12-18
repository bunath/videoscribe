import { afterEach, describe, expect, it } from "vitest";
import { act, cleanup, render, screen } from "@testing-library/react";
import { ProgramMonitorOverlays } from "./ProgramMonitorOverlays";
import { useColorMonitorStore } from "../../../stores/color-monitor-store";

afterEach(() => {
  cleanup();
  useColorMonitorStore.setState({ falseColor: false });
});

describe("Program monitor false colour", () => {
  it("shows the IRE band overlay and legend only while toggled on", () => {
    render(<ProgramMonitorOverlays />);
    expect(screen.queryByTestId("false-color-overlay")).toBeNull();
    // v6 Clipchamp clone: no toggle button in the preview itself any more —
    // the "FC" pill is gone; false colour is driven from the scopes panel
    // (or agent tools) through the colour-monitor store.
    expect(screen.queryByLabelText("Toggle false colour")).toBeNull();
    act(() => useColorMonitorStore.getState().setFalseColor(true));
    expect(screen.getByTestId("false-color-overlay")).toBeTruthy();
    expect(screen.getByText("Skin")).toBeTruthy();
    expect(screen.getByText("Clipped")).toBeTruthy();
    // driven from the store too (scopes panel, agent tools)
    act(() => useColorMonitorStore.getState().setFalseColor(false));
    expect(screen.queryByTestId("false-color-overlay")).toBeNull();
  });
});
