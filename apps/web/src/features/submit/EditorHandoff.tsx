"use client";

// Receives a route from the GPX editor, keeps it on this device, and once the rider is signed in turns it into a draft.
// The sending side is features/gpx-editor/handoff.

import { GPX_MAX_BYTES } from "@moto-trails/domain";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useRef, useState } from "react";
import { HANDOFF_TIMEOUT_MS, isHandoffMessage, type HandoffMessage } from "@/features/gpx-editor/handoff";
import { Button, buttonClass } from "@/ui/Button/Button";
import { handoffStore, type HandoffFile, type HandoffStore } from "./handoff-store";
import { uploadFile } from "./upload-client";

export type StartResult = { ok: true; draftId: string } | { ok: false; reason: "signed_out" | "too_many_drafts" | "invalid" };

export type EditorHandoffProps = {
  id: string;
  /** Signed in and ready to submit. */
  signedIn: boolean;
  /** Signed in, but the first-visit declaration is still to be made (`signInHref` then leads there). */
  unconfirmed?: boolean;
  signInHref: string;
  editorHref: string;
  /** The only origins a file is accepted from. */
  allowedOrigins: string[];
  start: (id: string) => Promise<StartResult>;
  attach: (draftId: string, uploadId: string) => Promise<{ ok: boolean }>;
  store?: HandoffStore;
};

type State =
  | { kind: "receiving" | "uploading" | "sign-in" | "missing" | "unkept" | "elsewhere" | "drafts" }
  | { kind: "failed"; message: string };

const FAILED = "We couldn't add your file to a submission. Check your connection and try again.";
const running = new Set<string>();

/** Runs `work` unless this upload is already running, here or (where the browser can tell) in another tab. */
async function alone(id: string, work: () => Promise<void>): Promise<boolean> {
  if (running.has(id)) return false;
  running.add(id);
  try {
    if (!navigator.locks) {
      await work();
      return true;
    }
    return await navigator.locks.request(`mt-handoff-${id}`, { ifAvailable: true }, async (lock) => {
      if (!lock) return false;
      await work();
      return true;
    });
  } finally {
    running.delete(id);
  }
}

function acceptable(gpx: string): boolean {
  // The length test first: no need to encode something already far too big.
  return gpx.length > 0 && gpx.length <= GPX_MAX_BYTES && new TextEncoder().encode(gpx).length <= GPX_MAX_BYTES;
}

export function EditorHandoff({ id, signedIn, unconfirmed = false, signInHref, editorHref, allowedOrigins, start, attach, store = handoffStore }: EditorHandoffProps) {
  const router = useRouter();
  const [state, setState] = useState<State>({ kind: "receiving" });
  const file = useRef<{ value: HandoffFile; kept: boolean } | null>(null);

  // Held in a ref so that new function props on a re-render do not restart the exchange or the upload.
  const latest = useRef({ signedIn, start, attach, store, router, allowedOrigins });
  useEffect(() => {
    latest.current = { signedIn, start, attach, store, router, allowedOrigins };
  });

  const upload = useCallback(async () => {
    const held = file.current;
    if (!held) return;
    const { start, attach, store, router } = latest.current;
    const ran = await alone(id, async () => {
      // Kept earlier but gone now: another tab has finished this upload, and a second one would add the file twice.
      if (held.kept && !(await store.get(id))) return setState({ kind: "elsewhere" });
      setState({ kind: "uploading" });
      try {
        const draft = await start(id);
        if (!draft.ok) {
          if (draft.reason === "signed_out") return setState({ kind: "sign-in" });
          if (draft.reason === "too_many_drafts") return setState({ kind: "drafts" });
          return setState({ kind: "failed", message: FAILED });
        }
        const sent = await uploadFile(new File([held.value.gpx], held.value.name, { type: "application/gpx+xml" }), "gpx");
        if (!sent.ok) return setState({ kind: "failed", message: sent.message });
        if (!(await attach(draft.draftId, sent.uploadId)).ok) return setState({ kind: "failed", message: FAILED });
        await store.delete(id);
        router.replace(`/submit/${draft.draftId}/1?from=editor`);
      } catch {
        // A server action throws when the connection drops.
        setState({ kind: "failed", message: FAILED });
      }
    });
    if (!ran) setState({ kind: "elsewhere" });
  }, [id]);

  useEffect(() => {
    let cancelled = false;
    let taken = false;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const proceed = () => {
      if (latest.current.signedIn) void upload();
      else setState({ kind: "sign-in" });
    };

    // This page's own address is always allowed: the editor on the same host may be open at an address that is not the
    // configured one (localhost vs 127.0.0.1, a preview deployment).
    const accepted = () => [...new Set([...latest.current.allowedOrigins, window.location.origin])];

    async function onMessage(e: MessageEvent) {
      // Anyone can post to this window: only the editor, in the tab that opened this one, may hand over a file.
      if (!accepted().includes(e.origin) || !window.opener || e.source !== window.opener) return;
      if (!isHandoffMessage(e.data) || e.data.type !== "mt-gpx-file" || e.data.id !== id || !acceptable(e.data.gpx) || taken) return;
      taken = true;
      clearTimeout(timer);
      const value: HandoffFile = { id, name: e.data.name.slice(0, 120), gpx: e.data.gpx };
      const kept = await latest.current.store.put(value);
      file.current = { value, kept };
      // Without storage the file would be lost on the way to sign-in, so the editor is not told it arrived.
      if (!kept && !latest.current.signedIn) {
        if (!cancelled) setState({ kind: "unkept" });
        return;
      }
      (e.source as Window).postMessage({ type: "mt-gpx-received", v: 1, id } satisfies HandoffMessage, e.origin);
      if (!cancelled) proceed();
    }

    void (async () => {
      const { store } = latest.current;
      await store.purgeExpired();
      const saved = await store.get(id);
      if (cancelled) return;
      if (saved) {
        file.current = { value: saved, kept: true };
        return proceed();
      }
      const opener = window.opener as Window | null;
      if (!opener) return setState({ kind: "missing" });
      window.addEventListener("message", onMessage);
      // A target origin per allowed editor: the browser delivers only to the one the opener really is.
      for (const origin of accepted()) opener.postMessage({ type: "mt-gpx-ready", v: 1, id } satisfies HandoffMessage, origin);
      timer = setTimeout(() => setState({ kind: "missing" }), HANDOFF_TIMEOUT_MS);
    })();

    return () => {
      cancelled = true;
      clearTimeout(timer);
      window.removeEventListener("message", onMessage);
    };
  }, [id, upload]);

  const text = "max-w-prose";
  const link = "inline-flex min-h-11 items-center underline underline-offset-4";
  switch (state.kind) {
    case "receiving":
      return <p role="status">Receiving your file from the GPX editor…</p>;
    case "uploading":
      return <p role="status">Adding your file to a new submission…</p>;
    case "sign-in":
      return (
        <div className="flex flex-col items-start gap-4">
          <p role="status" className={text}>{unconfirmed ? "Finish setting up your account to continue." : "Sign in to continue."} Your file is kept on this device for 24 hours.</p>
          <Link href={signInHref} className={buttonClass("primary")}>{unconfirmed ? "Finish setting up" : "Sign in"}</Link>
        </div>
      );
    case "missing":
      return (
        <div className="flex flex-col items-start gap-2">
          <h2 className="text-xl font-semibold">Nothing to upload</h2>
          <p className={text}>The file didn&apos;t arrive, or it was kept for longer than 24 hours. Open the GPX editor and choose &quot;Upload to Moto Trails&quot; again.</p>
          <a href={editorHref} className={link}>Open the GPX editor</a>
        </div>
      );
    case "unkept":
      return (
        <div className="flex flex-col items-start gap-2">
          <p role="alert" className={text}>This browser can&apos;t keep your file while you sign in. Sign in first, then upload it again from the editor.</p>
          <Link href={signInHref} className={link}>Sign in</Link>
        </div>
      );
    case "elsewhere":
      return (
        <div className="flex flex-col items-start gap-2">
          <p role="status" className={text}>This file is being added, or has been added, in another tab. You&apos;ll find it in your drafts.</p>
          <Link href="/submit" className={link}>See your drafts</Link>
        </div>
      );
    case "drafts":
      return (
        <div className="flex flex-col items-start gap-4">
          <p role="alert" className={text}>You have ten drafts open. Delete one, then come back here and try again. Your file is kept on this device for 24 hours.</p>
          <a href="/submit" target="_blank" rel="noopener" className={link}>Manage your drafts (opens a new tab)</a>
          <Button variant="primary" onClick={() => void upload()}>Try again</Button>
        </div>
      );
    case "failed":
      return (
        <div className="flex flex-col items-start gap-4">
          <p role="alert" className={`${text} font-medium text-status-stop`}>{state.message}</p>
          <p className={text}>Your file is kept on this device for 24 hours. If it needs fixing, change it in the editor and upload it again.</p>
          <Button variant="primary" onClick={() => void upload()}>Try again</Button>
          <a href={editorHref} className={link}>Open the GPX editor</a>
        </div>
      );
  }
}
