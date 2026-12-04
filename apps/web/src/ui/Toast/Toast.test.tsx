import { act, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { violations } from "@/test-utils/axe";
import { Toast, TOAST_MS } from "./Toast";

const wait = (ms: number) => act(() => { vi.advanceTimersByTime(ms); });

describe("Toast", () => {
  afterEach(() => vi.useRealTimers());

  it("keeps an empty polite live region on the page", () => {
    render(<Toast message={null} onDismiss={() => {}} />);
    const region = screen.getByRole("status");
    expect(region).toHaveAttribute("aria-live", "polite");
    expect(region).toBeEmptyDOMElement();
  });

  it("leaves after 6 seconds, even if the parent re-renders meanwhile", () => {
    vi.useFakeTimers();
    const first = vi.fn();
    const latest = vi.fn();
    const r = render(<Toast message="Downloaded" onDismiss={first} />);
    wait(TOAST_MS - 1000);
    r.rerender(<Toast message="Downloaded" onDismiss={latest} />);
    wait(999);
    expect(latest).not.toHaveBeenCalled();
    wait(1);
    expect(latest).toHaveBeenCalledTimes(1);
    expect(first).not.toHaveBeenCalled();
  });

  it("pauses on hover and on focus, then runs the time that was left", () => {
    vi.useFakeTimers();
    const dismiss = vi.fn();
    render(<Toast message="Downloaded" onDismiss={dismiss} />);
    const card = screen.getByText("Downloaded").parentElement!;
    wait(4000);
    fireEvent.mouseEnter(card);
    act(() => screen.getByRole("button", { name: "Dismiss" }).focus());
    wait(60_000);
    fireEvent.mouseLeave(card);
    wait(60_000); // still focused
    expect(dismiss).not.toHaveBeenCalled();
    act(() => screen.getByRole("button", { name: "Dismiss" }).blur());
    wait(1999);
    expect(dismiss).not.toHaveBeenCalled();
    wait(1);
    expect(dismiss).toHaveBeenCalledTimes(1);
  });

  it("gives a new message a fresh, unpaused timer", () => {
    vi.useFakeTimers();
    const dismiss = vi.fn();
    const r = render(<Toast message="One" onDismiss={dismiss} />);
    fireEvent.mouseEnter(screen.getByText("One").parentElement!);
    r.rerender(<Toast message="Two" onDismiss={dismiss} />);
    wait(TOAST_MS);
    expect(dismiss).toHaveBeenCalledTimes(1);
  });

  it("runs the action and then dismisses", () => {
    const calls: string[] = [];
    render(<Toast message="Section removed" onDismiss={() => calls.push("dismiss")} action={{ label: "Undo", onClick: () => calls.push("undo") }} />);
    fireEvent.click(screen.getByRole("button", { name: "Undo" }));
    expect(calls).toEqual(["undo", "dismiss"]);
  });

  it("has no axe violations", async () => {
    const r = render(<Toast message="Upload failed. Try again." tone="error" onDismiss={() => {}} action={{ label: "Retry", onClick: () => {} }} />);
    expect(await violations(r.container)).toEqual([]);
  });
});
