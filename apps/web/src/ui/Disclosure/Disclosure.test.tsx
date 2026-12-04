import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it } from "vitest";
import { violations } from "@/test-utils/axe";
import { Disclosure } from "./Disclosure";

describe("Disclosure", () => {
  it("is closed by default and opens from its summary", async () => {
    const user = userEvent.setup();
    const r = render(<Disclosure summary="More tools">Reverse</Disclosure>);
    const details = r.container.querySelector("details")!;
    expect(details.open).toBe(false);
    await user.click(screen.getByText("More tools"));
    expect(details.open).toBe(true);
  });

  it("starts open when asked, and a re-render does not undo what the person did", async () => {
    const user = userEvent.setup();
    const r = render(<Disclosure summary="Places" defaultOpen>List</Disclosure>);
    const details = r.container.querySelector("details")!;
    expect(details.open).toBe(true);
    await user.click(screen.getByText("Places"));
    r.rerender(<Disclosure summary="Places" defaultOpen={false}>List</Disclosure>);
    r.rerender(<Disclosure summary="Places" defaultOpen>List</Disclosure>);
    expect(details.open).toBe(false);
  });

  it("has no axe violations", async () => {
    const r = render(<Disclosure summary="More tools" defaultOpen><button type="button">Reverse</button></Disclosure>);
    expect(await violations(r.container)).toEqual([]);
  });
});
