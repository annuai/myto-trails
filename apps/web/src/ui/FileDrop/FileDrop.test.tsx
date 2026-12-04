import { fireEvent, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import { violations } from "@/test-utils/axe";
import { FileDrop } from "./FileDrop";

const file = (name: string, size = 10) => new File(["x".repeat(size)], name);
const setup = (props: Partial<React.ComponentProps<typeof FileDrop>> = {}) => {
  const onFile = vi.fn();
  const r = render(<FileDrop accept=".gpx,application/gpx+xml" maxBytes={1024 * 1024} hint="A GPX file up to 1 MB." onFile={onFile} {...props} />);
  const input = r.container.querySelector<HTMLInputElement>("input[type=file]")!;
  const zone = r.container.firstElementChild as HTMLElement;
  return { ...r, onFile, input, zone };
};

describe("FileDrop", () => {
  it("opens the file picker from the keyboard", async () => {
    const user = userEvent.setup();
    const { input } = setup();
    const click = vi.spyOn(input, "click");
    await user.tab();
    expect(screen.getByRole("button", { name: "Choose file" })).toHaveFocus();
    await user.keyboard("{Enter}");
    expect(click).toHaveBeenCalled();
  });

  it("passes on a chosen file", () => {
    const { input, onFile } = setup();
    const f = file("ride.GPX");
    fireEvent.change(input, { target: { files: [f] } });
    expect(onFile).toHaveBeenCalledWith(f);
  });

  it("shows the drag state and takes a dropped file", () => {
    const { zone, onFile } = setup();
    fireEvent.dragEnter(zone);
    expect(screen.getByText("Release to add the file")).toBeInTheDocument();
    fireEvent.dragLeave(zone);
    expect(screen.getByText("Drop a file here")).toBeInTheDocument();
    const f = file("ride.gpx");
    fireEvent.dragOver(zone);
    expect(fireEvent.drop(zone, { dataTransfer: { files: [f] } })).toBe(false);
    expect(onFile).toHaveBeenCalledWith(f);
    expect(zone).not.toHaveAttribute("data-dragging");
  });

  it.each([
    ["a wrong type", [file("photo.jpg")], /Choose a \.gpx file/],
    ["a file that is too large", [file("big.gpx", 1024 * 1024 + 1)], /larger than 1 MB/],
    ["two files", [file("a.gpx"), file("b.gpx")], /one file at a time/],
  ])("refuses %s and says what to do", (_, files, message) => {
    const { zone, onFile } = setup();
    fireEvent.drop(zone, { dataTransfer: { files } });
    expect(onFile).not.toHaveBeenCalled();
    expect(screen.getByRole("alert")).toHaveTextContent(message);
  });

  it("ignores drops while busy and says it is working", () => {
    const { zone, onFile } = setup({ busy: true });
    fireEvent.drop(zone, { dataTransfer: { files: [file("a.gpx")] } });
    expect(onFile).not.toHaveBeenCalled();
    expect(screen.getByRole("status")).toHaveTextContent("Checking your file");
    expect(screen.getByRole("button", { name: "Choose file" })).toBeDisabled();
  });

  it("has no axe violations, with and without an error", async () => {
    const clean = setup();
    expect(await violations(clean.container)).toEqual([]);
    clean.unmount();
    const bad = setup({ error: "That file has no track. Export the recorded ride and try again." });
    expect(screen.getByRole("alert")).toHaveTextContent("no track");
    expect(await violations(bad.container)).toEqual([]);
  });
});
