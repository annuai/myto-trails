// @vitest-environment node
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { editorLinks } from "@/lib/gpx-editor-links";
import { HANDOFF_MAX_WAIT_MS, HANDOFF_TIMEOUT_MS, isHandoffMessage, newHandoffId, startHandoff } from "./handoff";

const links = editorLinks({ SITE_URL: "https://moto-trails.com", GPX_EDITOR_URL: "https://gpx.moto-trails.com" });
const file = { id: "2f1c0b9e-5d0a-4c3e-9b8a-1f2e3d4c5b6a", name: "ride.gpx", gpx: "<gpx/>" };
const ready = { type: "mt-gpx-ready", v: 1, id: file.id };
const received = { type: "mt-gpx-received", v: 1, id: file.id };

function setup(blocked = false) {
  const popup = { closed: false, postMessage: vi.fn() };
  let listener: ((e: unknown) => void) | null = null;
  const win = {
    open: vi.fn(() => (blocked ? null : popup)),
    addEventListener: vi.fn((_: string, l: (e: unknown) => void) => (listener = l)),
    removeEventListener: vi.fn(() => (listener = null)),
  };
  const handoff = startHandoff(links, file, win as unknown as Window);
  const result = vi.fn();
  void handoff.done.then(result);
  const post = (data: unknown, source: unknown = popup, origin = links.mainOrigin) => listener?.({ data, source, origin });
  return { popup, win, handoff, post, result, listening: () => listener !== null };
}

beforeEach(() => vi.useFakeTimers());
afterEach(() => vi.useRealTimers());

describe("isHandoffMessage", () => {
  it("accepts the three messages and nothing partial", () => {
    expect(isHandoffMessage(ready)).toBe(true);
    expect(isHandoffMessage(received)).toBe(true);
    expect(isHandoffMessage({ type: "mt-gpx-file", v: 1, id: "a", name: "n", gpx: "g" })).toBe(true);
    for (const bad of [null, "x", {}, { ...ready, v: 2 }, { ...ready, id: 1 }, { ...ready, type: "other" }, { type: "mt-gpx-file", v: 1, id: "a", name: "n" }]) {
      expect(isHandoffMessage(bad)).toBe(false);
    }
  });
});

describe("newHandoffId", () => {
  it("is a version 4 UUID, new each time", () => {
    expect(newHandoffId()).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/);
    expect(newHandoffId()).not.toBe(newHandoffId());
  });
});

describe("startHandoff", () => {
  it("opens the receiving page with an opener and the id, never the file", () => {
    const { win, handoff } = setup();
    expect(win.open).toHaveBeenCalledWith(`https://moto-trails.com/submit/from-editor?h=${file.id}`, "_blank");
    expect(handoff.status).toBe("opened");
  });

  it("answers the page it opened and finishes on its acknowledgement", async () => {
    const { popup, post, result, listening } = setup();
    post(ready);
    expect(popup.postMessage).toHaveBeenCalledWith({ type: "mt-gpx-file", v: 1, ...file }, "https://moto-trails.com");
    post(received);
    await vi.advanceTimersByTimeAsync(0);
    expect(result).toHaveBeenCalledWith("received");
    expect(listening()).toBe(false);
  });

  it("ignores another origin, another window, another id and an early acknowledgement", async () => {
    const { popup, post, result } = setup();
    post(ready, popup, "https://evil.example");
    post(ready, popup, links.editorOrigin);
    post(ready, { postMessage: vi.fn() });
    post({ ...ready, id: "other" });
    expect(popup.postMessage).not.toHaveBeenCalled();
    post(received);
    await vi.advanceTimersByTimeAsync(0);
    expect(result).not.toHaveBeenCalled();
  });

  it("keeps waiting past 15 seconds while the tab is open, and times out once it is closed", async () => {
    const { popup, result } = setup();
    await vi.advanceTimersByTimeAsync(HANDOFF_TIMEOUT_MS * 2);
    expect(result).not.toHaveBeenCalled();
    popup.closed = true;
    await vi.advanceTimersByTimeAsync(1000);
    expect(result).toHaveBeenCalledWith("timeout");
  });

  it("gives up in the end even if the tab stays open", async () => {
    const { result, listening } = setup();
    await vi.advanceTimersByTimeAsync(HANDOFF_MAX_WAIT_MS);
    expect(result).toHaveBeenCalledWith("timeout");
    expect(listening()).toBe(false);
  });

  it("reports a blocked tab, then serves the one opened from the link and no other", async () => {
    const { handoff, post, result } = setup(true);
    expect(handoff.status).toBe("blocked");
    await vi.advanceTimersByTimeAsync(HANDOFF_MAX_WAIT_MS * 2);
    expect(result).not.toHaveBeenCalled();
    const tab = { closed: false, postMessage: vi.fn() };
    const other = { closed: false, postMessage: vi.fn() };
    post(ready, other, "https://evil.example");
    post(ready, tab);
    post(ready, other);
    expect(tab.postMessage).toHaveBeenCalledOnce();
    expect(other.postMessage).not.toHaveBeenCalled();
    post(received, tab);
    await vi.advanceTimersByTimeAsync(0);
    expect(result).toHaveBeenCalledWith("received");
  });

  it("stops listening when cancelled", () => {
    const { handoff, listening } = setup();
    handoff.cancel();
    expect(listening()).toBe(false);
  });
});

describe("startHandoff on one host", () => {
  it("uses the address actually open, so a preview or 127.0.0.1 still connects", async () => {
    const popup = { closed: false, postMessage: vi.fn() };
    let listener: ((e: unknown) => void) | null = null;
    const here = "https://preview.example.vercel.app";
    const win = {
      location: { origin: here },
      open: vi.fn(() => popup),
      addEventListener: vi.fn((_: string, l: (e: unknown) => void) => (listener = l)),
      removeEventListener: vi.fn(),
    };
    startHandoff(editorLinks({ SITE_URL: "https://moto-trails.com" }), file, win as unknown as Window);
    expect(win.open).toHaveBeenCalledWith(`${here}/submit/from-editor?h=${file.id}`, "_blank");
    (listener as unknown as (e: unknown) => void)({ data: ready, source: popup, origin: here });
    expect(popup.postMessage).toHaveBeenCalledWith({ type: "mt-gpx-file", v: 1, ...file }, here);
  });
});
