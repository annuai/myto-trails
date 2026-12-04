import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { violations } from "@/test-utils/axe";
import { IconButton } from "./IconButton";

describe("IconButton", () => {
  it("is named by its label and is not a toggle by default", () => {
    render(<IconButton label="Zoom in">+</IconButton>);
    const b = screen.getByRole("button", { name: "Zoom in" });
    expect(b).toHaveAttribute("type", "button");
    expect(b).toHaveAttribute("title", "Zoom in");
    expect(b).not.toHaveAttribute("aria-pressed");
  });

  it("reports both states of a toggle", () => {
    const r = render(<IconButton label="Add place" pressed={false}>+</IconButton>);
    expect(screen.getByRole("button")).toHaveAttribute("aria-pressed", "false");
    r.rerender(<IconButton label="Add place" pressed>+</IconButton>);
    expect(screen.getByRole("button")).toHaveAttribute("aria-pressed", "true");
  });

  it("has no axe violations", async () => {
    const r = render(<IconButton label="Fit route" pressed><svg aria-hidden="true" /></IconButton>);
    expect(await violations(r.container)).toEqual([]);
  });
});
