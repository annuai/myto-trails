import { fireEvent, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { StrictMode, useState } from "react";
import { describe, expect, it, vi } from "vitest";
import { violations } from "@/test-utils/axe";
import { Dialog } from "./Dialog";

function Harness() {
  const [open, setOpen] = useState(false);
  return (
    <>
      <button type="button" onClick={() => setOpen(true)}>Export</button>
      <Dialog open={open} onClose={() => setOpen(false)} title="Export GPX" actions={<button type="button" onClick={() => setOpen(false)}>Cancel</button>}>
        <label>File name<input /></label>
      </Dialog>
    </>
  );
}

describe("Dialog", () => {
  it("renders nothing while closed", () => {
    render(<Dialog open={false} onClose={() => {}} title="Export GPX">Body</Dialog>);
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(screen.queryByText("Body")).toBeNull();
  });

  it("opens with its title as the name, and Esc closes it and returns focus", async () => {
    const user = userEvent.setup();
    render(<StrictMode><Harness /></StrictMode>);
    const opener = screen.getByRole("button", { name: "Export" });
    await user.click(opener);
    const dialog = screen.getByRole("dialog", { name: "Export GPX" });
    expect(dialog.contains(document.activeElement)).toBe(true);
    await user.keyboard("{Escape}");
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(opener).toHaveFocus();
  });

  it("asks the parent to close on the native cancel event", () => {
    const close = vi.fn();
    render(<Dialog open onClose={close} title="Help">Body</Dialog>);
    const notCancelled = fireEvent(screen.getByRole("dialog"), new Event("cancel", { cancelable: true }));
    expect(notCancelled).toBe(false);
    expect(close).toHaveBeenCalledTimes(1);
  });

  it("uses showModal where the browser has it, and ignores a late close event once reopened", () => {
    const proto = HTMLDialogElement.prototype as { showModal?: () => void; close?: () => void };
    const before = { showModal: proto.showModal, close: proto.close };
    const showModal = vi.fn(function (this: HTMLDialogElement) { this.setAttribute("open", ""); });
    proto.showModal = showModal;
    proto.close = function (this: HTMLDialogElement) { this.removeAttribute("open"); };
    try {
      const close = vi.fn();
      render(<Dialog open onClose={close} title="Help">Body</Dialog>);
      expect(showModal).toHaveBeenCalled();
      fireEvent(screen.getByRole("dialog"), new Event("close"));
      expect(close).not.toHaveBeenCalled();
    } finally {
      Object.assign(proto, before);
    }
  });

  it("has no axe violations", async () => {
    const r = render(<Dialog open onClose={() => {}} title="Export GPX" actions={<button type="button">Download</button>}><label>File name<input /></label></Dialog>);
    expect(await violations(r.container)).toEqual([]);
  });
});
