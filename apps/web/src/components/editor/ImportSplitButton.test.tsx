import { fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ImportSplitButton } from "./ImportSplitButton";
import { requestScribeCloudPicker } from "../../services/scribe-cloud-picker";

vi.mock("../../services/scribe-cloud-picker", () => ({
  SCRIBE_OPEN_CLOUD_PICKER: "SCRIBE_OPEN_CLOUD_PICKER",
  requestScribeCloudPicker: vi.fn(() => true),
}));

const requestScribeCloudPickerMock = vi.mocked(requestScribeCloudPicker);

describe("ImportSplitButton", () => {
  const onImportFromComputer = vi.fn();

  beforeEach(() => {
    vi.clearAllMocks();
  });

  afterEach(() => {
    vi.unstubAllEnvs();
  });

  it("shows a single Import button outside Scribe", () => {
    render(<ImportSplitButton onImportFromComputer={onImportFromComputer} />);
    expect(screen.getByRole("button", { name: "Import" })).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "More import options" })).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Import" }));
    expect(onImportFromComputer).toHaveBeenCalledTimes(1);
    expect(requestScribeCloudPickerMock).not.toHaveBeenCalled();
  });

  it("asks the host to open its cloud picker from the menu when embedded", async () => {
    vi.stubEnv("VITE_SCRIBE_EMBEDDED", "1");
    render(<ImportSplitButton onImportFromComputer={onImportFromComputer} />);
    fireEvent.click(screen.getByRole("button", { name: "Import" }));
    expect(onImportFromComputer).toHaveBeenCalledTimes(1);
    fireEvent.keyDown(screen.getByRole("button", { name: "More import options" }), { key: "ArrowDown" });
    expect(await screen.findByRole("menuitem", { name: "From this computer" })).toBeInTheDocument();
    fireEvent.click(await screen.findByRole("menuitem", { name: "From Scribe" }));
    expect(requestScribeCloudPickerMock).toHaveBeenCalledTimes(1);
    expect(onImportFromComputer).toHaveBeenCalledTimes(1);
  });

  it("imports from the computer from the menu when embedded", async () => {
    vi.stubEnv("VITE_SCRIBE_EMBEDDED", "1");
    render(<ImportSplitButton onImportFromComputer={onImportFromComputer} />);
    fireEvent.keyDown(screen.getByRole("button", { name: "More import options" }), { key: "ArrowDown" });
    fireEvent.click(await screen.findByRole("menuitem", { name: "From this computer" }));
    expect(onImportFromComputer).toHaveBeenCalledTimes(1);
    expect(requestScribeCloudPickerMock).not.toHaveBeenCalled();
  });
});
