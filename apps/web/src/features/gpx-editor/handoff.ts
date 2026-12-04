// Sends the edited route to "Submit a trail" in another tab with postMessage: the file never travels in a URL and the server
// sees nothing until the rider is inside the submit flow. The receiving side is features/submit/EditorHandoff.

import type { EditorLinks } from "@/lib/gpx-editor-links";

/** "ready": the receiving page asks for the file. "file": the editor's answer. "received": the file is safe on the other side. */
export type HandoffMessage =
  | { type: "mt-gpx-ready" | "mt-gpx-received"; v: 1; id: string }
  | { type: "mt-gpx-file"; v: 1; id: string; name: string; gpx: string };

/** Whether a message from another window is one of ours, with every field it needs. Origin and window are checked apart. */
export function isHandoffMessage(value: unknown): value is HandoffMessage {
  if (typeof value !== "object" || value === null) return false;
  const m = value as Record<string, unknown>;
  if (m.v !== 1 || typeof m.id !== "string") return false;
  if (m.type === "mt-gpx-ready" || m.type === "mt-gpx-received") return true;
  return m.type === "mt-gpx-file" && typeof m.name === "string" && typeof m.gpx === "string";
}

/** How long the receiving page has before an already closed tab counts as a failure. */
export const HANDOFF_TIMEOUT_MS = 15_000;
/** The longest wait for a tab that is still open: a slow connection may need more than the first limit. */
export const HANDOFF_MAX_WAIT_MS = 120_000;
const CHECK_MS = 500;

/** A random v4 UUID. Not crypto.randomUUID: it is missing on plain-http dev hosts. */
export function newHandoffId(): string {
  const b = crypto.getRandomValues(new Uint8Array(16));
  b[6] = (b[6]! & 0x0f) | 0x40;
  b[8] = (b[8]! & 0x3f) | 0x80;
  const hex = Array.from(b, (x) => x.toString(16).padStart(2, "0")).join("");
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
}

export type Handoff = {
  /** "blocked": the browser refused the new tab, so the rider has to open `url` from a link (with rel="opener"). */
  status: "opened" | "blocked";
  url: string;
  /** Never settles after `cancel`. */
  done: Promise<"received" | "timeout">;
  cancel(): void;
};

/** Opens the receiving page and answers it. Call directly from a click, or the browser blocks the new tab. */
export function startHandoff(links: EditorLinks, file: { id: string; name: string; gpx: string }, win: Window = window): Handoff {
  // One host: use the address actually open, or localhost-vs-127.0.0.1 and preview deployments (whose address is not
  // SITE_URL) would never answer each other.
  const here = links.editorOrigin === links.mainOrigin ? win.location?.origin : undefined;
  const mainOrigin = here ?? links.mainOrigin;
  const url = `${here ? links.handoff.replace(links.mainOrigin, here) : links.handoff}?h=${encodeURIComponent(file.id)}`;
  // No "noopener": the new page talks to this one through window.opener.
  let popup = win.open(url, "_blank");
  const status = popup ? "opened" : "blocked";
  let sent = false;
  let clock: ReturnType<typeof setInterval> | undefined;
  let settle: (result: "received" | "timeout") => void = () => {};
  const done = new Promise<"received" | "timeout">((resolve) => (settle = resolve));

  const cancel = () => {
    clearInterval(clock);
    win.removeEventListener("message", onMessage);
  };
  const finish = (result: "received" | "timeout") => {
    cancel();
    settle(result);
  };
  const startClock = () => {
    const started = Date.now();
    clock = setInterval(() => {
      const waited = Date.now() - started;
      if (waited >= HANDOFF_MAX_WAIT_MS || (waited >= HANDOFF_TIMEOUT_MS && popup?.closed)) finish("timeout");
    }, CHECK_MS);
  };
  function onMessage(e: MessageEvent) {
    // The route says where someone rides: only the main site, in the tab opened for this upload, may ask for it.
    if (e.origin !== mainOrigin || !isHandoffMessage(e.data) || e.data.id !== file.id) return;
    if (!popup) {
      // Opened from the fallback link, so there is no handle yet: the first page on the main site that knows the id is it.
      if (e.data.type !== "mt-gpx-ready" || !e.source) return;
      popup = e.source as Window;
      startClock();
    }
    if (e.source !== popup) return;
    if (e.data.type === "mt-gpx-ready") {
      sent = true;
      popup.postMessage({ type: "mt-gpx-file", v: 1, id: file.id, name: file.name, gpx: file.gpx } satisfies HandoffMessage, mainOrigin);
    } else if (e.data.type === "mt-gpx-received" && sent) finish("received");
  }

  win.addEventListener("message", onMessage);
  // A blocked tab has no deadline: the rider may take a while to use the link.
  if (popup) startClock();
  return { status, url, done, cancel };
}
