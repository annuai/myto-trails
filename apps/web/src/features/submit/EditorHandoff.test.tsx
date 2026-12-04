import { act, render, screen, waitFor } from "@testing-library/react";
import { StrictMode } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { GPX_MAX_BYTES } from "@moto-trails/domain";
import { violations } from "@/test-utils/axe";
import { EditorHandoff, type EditorHandoffProps } from "./EditorHandoff";
import { createHandoffStore } from "./handoff-store";
import { memoryHandoffBackend } from "./handoff-test-backend";
import { uploadFile } from "./upload-client";

const replace = vi.fn();
vi.mock("next/navigation", () => ({ useRouter: () => ({ replace }) }));
vi.mock("./upload-client", () => ({ uploadFile: vi.fn() }));

const id = "2f1c0b9e-5d0a-4c3e-9b8a-1f2e3d4c5b6a";
const editor = "https://gpx.moto-trails.com";
const message = { type: "mt-gpx-file", v: 1, id, name: "ride.gpx", gpx: "<gpx/>" };

let opener: { postMessage: ReturnType<typeof vi.fn> };
let memory: ReturnType<typeof memoryHandoffBackend>;
const order: string[] = [];

function show(over: Partial<EditorHandoffProps> = {}, strict = false) {
  const props: EditorHandoffProps = {
    id,
    signedIn: true,
    signInHref: "/sign-in?next=%2Fsubmit%2Ffrom-editor",
    editorHref: editor,
    allowedOrigins: [editor],
    start: vi.fn(async () => (order.push("start"), { ok: true as const, draftId: "d1" })),
    attach: vi.fn(async () => (order.push("attach"), { ok: true })),
    store: createHandoffStore(memory.backend),
    ...over,
  };
  const ui = <EditorHandoff {...props} />;
  return { ...render(strict ? <StrictMode>{ui}</StrictMode> : ui), props };
}
const post = (data: unknown = message, origin = editor, source: unknown = opener) =>
  act(async () => {
    window.dispatchEvent(new MessageEvent("message", { data, origin, source: source as Window }));
  });
const asked = () => waitFor(() => expect(opener.postMessage).toHaveBeenCalledWith({ type: "mt-gpx-ready", v: 1, id }, editor));

beforeEach(() => {
  opener = { postMessage: vi.fn() };
  window.opener = opener;
  memory = memoryHandoffBackend();
  order.length = 0;
  replace.mockReset();
  vi.mocked(uploadFile).mockReset().mockImplementation(async () => (order.push("upload"), { ok: true, uploadId: "u1", outcome: { status: "ready" } }));
});
afterEach(() => {
  window.opener = null;
  vi.useRealTimers();
});

describe("EditorHandoff", () => {
  it("ignores a wrong origin, window or id, a wrong shape and an oversize file", async () => {
    const { props } = show();
    await asked();
    await post(message, "https://evil.example");
    await post(message, editor, { postMessage: vi.fn() });
    await post({ ...message, id: "other" });
    await post({ ...message, gpx: 5 });
    await post({ ...message, gpx: "x".repeat(GPX_MAX_BYTES + 1) });
    // Under the limit in characters, over it in bytes.
    await post({ ...message, gpx: "é".repeat(GPX_MAX_BYTES / 2 + 1) });
    expect(memory.records.size).toBe(0);
    expect(props.start).not.toHaveBeenCalled();
    // Only the two "ready" calls (configured editor and this page's own address): nothing was acknowledged.
    expect(opener.postMessage).toHaveBeenCalledTimes(2);
  });

  it("acknowledges, then drafts, uploads, attaches, forgets the file and opens step 1, once", async () => {
    const { props } = show({}, true);
    await asked();
    await post();
    await post();
    await waitFor(() => expect(replace).toHaveBeenCalledWith("/submit/d1/1?from=editor"));
    expect(opener.postMessage).toHaveBeenCalledWith({ type: "mt-gpx-received", v: 1, id }, editor);
    expect(order).toEqual(["start", "upload", "attach"]);
    expect(props.start).toHaveBeenCalledWith(id);
    expect(props.attach).toHaveBeenCalledWith("d1", "u1");
    expect(vi.mocked(uploadFile).mock.calls[0]![0].name).toBe("ride.gpx");
    expect(memory.records.size).toBe(0);
  });

  it("keeps the file before sign-in and carries on after a reload", async () => {
    const first = show({ signedIn: false });
    await asked();
    await post();
    expect(await screen.findByText(/Your file is kept on this device for 24 hours/)).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Sign in" })).toHaveAttribute("href", first.props.signInHref);
    expect(await violations(first.container)).toEqual([]);
    expect(memory.records.size).toBe(1);
    expect(first.props.start).not.toHaveBeenCalled();
    first.unmount();
    // Back from the sign-in email: a new tab with no opener.
    window.opener = null;
    show();
    await waitFor(() => expect(replace).toHaveBeenCalledWith("/submit/d1/1?from=editor"));
  });

  it("does not claim receipt when a signed-out browser cannot keep the file", async () => {
    show({ signedIn: false, store: { put: async () => false, get: async () => null, delete: async () => {}, purgeExpired: async () => {} } });
    await asked();
    await post();
    expect(await screen.findByRole("alert")).toHaveTextContent("can't keep your file");
    // Only the two "ready" calls (configured editor and this page's own address): nothing was acknowledged.
    expect(opener.postMessage).toHaveBeenCalledTimes(2);
  });

  it("accepts the editor at this page's own address, whatever the configured one is", async () => {
    show();
    await asked();
    await post(message, window.location.origin);
    await waitFor(() => expect(replace).toHaveBeenCalledWith("/submit/d1/1?from=editor"));
  });

  it("says there is nothing to upload when opened on its own", async () => {
    window.opener = null;
    show();
    expect(await screen.findByRole("heading", { name: "Nothing to upload" })).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Open the GPX editor" })).toHaveAttribute("href", editor);
  });

  it("purges an expired file on load", async () => {
    window.opener = null;
    await createHandoffStore(memory.backend, () => 0).put({ id, name: "ride.gpx", gpx: "<gpx/>" });
    show();
    expect(await screen.findByRole("heading", { name: "Nothing to upload" })).toBeInTheDocument();
    expect(memory.records.size).toBe(0);
  });

  it("gives up waiting for the editor after 15 seconds", async () => {
    vi.useFakeTimers();
    show();
    await act(async () => void (await vi.advanceTimersByTimeAsync(15_000)));
    expect(screen.getByRole("heading", { name: "Nothing to upload" })).toBeInTheDocument();
  });

  it.each([
    ["too many drafts", { start: async () => ({ ok: false as const, reason: "too_many_drafts" as const }) }, "ten drafts open"],
    ["a failed attach", { attach: async () => ({ ok: false }) }, "couldn't add your file"],
    ["a dropped connection", { start: () => Promise.reject(new Error("offline")) }, "couldn't add your file"],
  ])("keeps the file after %s", async (_, over, text) => {
    const { container } = show(over);
    await asked();
    await post();
    expect(await screen.findByRole("alert")).toHaveTextContent(text);
    expect(screen.getByRole("button", { name: "Try again" })).toBeInTheDocument();
    expect(memory.records.size).toBe(1);
    expect(replace).not.toHaveBeenCalled();
    expect(await violations(container)).toEqual([]);
  });

  it("shows why the server rejected the file, keeps it and can retry", async () => {
    vi.mocked(uploadFile).mockResolvedValueOnce({ ok: false, message: "Only 1 track point found." });
    show();
    await asked();
    await post();
    expect(await screen.findByRole("alert")).toHaveTextContent("Only 1 track point found.");
    expect(memory.records.size).toBe(1);
    await act(async () => screen.getByRole("button", { name: "Try again" }).click());
    await waitFor(() => expect(replace).toHaveBeenCalled());
  });
});
