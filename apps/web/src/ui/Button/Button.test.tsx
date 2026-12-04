import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { violations } from "@/test-utils/axe";
import { Button, buttonClass, type ButtonSize, type ButtonVariant } from "./Button";

describe("Button", () => {
  it("is type=button unless asked otherwise, so it never submits a form by accident", () => {
    const submit = vi.fn((e: React.FormEvent) => e.preventDefault());
    render(<form onSubmit={submit}><Button variant="primary">Undo</Button><Button variant="primary" type="submit">Send</Button></form>);
    fireEvent.click(screen.getByRole("button", { name: "Undo" }));
    expect(submit).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("button", { name: "Send" }));
    expect(submit).toHaveBeenCalledTimes(1);
  });

  it("while loading keeps its label, shows a spinner and cannot be pressed", () => {
    const click = vi.fn();
    render(<Button variant="primary" loading onClick={click}>Upload</Button>);
    const b = screen.getByRole("button", { name: "Upload" });
    expect(b).toBeDisabled();
    expect(b).toHaveAttribute("aria-busy", "true");
    expect(screen.getByTestId("button-spinner")).toBeInTheDocument();
    fireEvent.click(b);
    expect(click).not.toHaveBeenCalled();
  });

  it("keeps every size at least 44 px high", () => {
    for (const size of ["sm", "md", "lg"] as ButtonSize[]) expect(buttonClass("primary", size)).toMatch(/\bmin-h-1[12]\b/);
  });

  it("has no axe violations in any variant", async () => {
    const r = render(<div>{(["primary", "secondary", "tertiary", "destructive"] as ButtonVariant[]).map((v) => <Button key={v} variant={v}>{v}</Button>)}<a href="#x" className={buttonClass("secondary")}>A link</a></div>);
    expect(await violations(r.container)).toEqual([]);
  });
});
