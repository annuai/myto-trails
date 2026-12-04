"use client";

import { useEffect, useRef, useState } from "react";
import { IconButton } from "@/ui/IconButton/IconButton";

export const TOAST_MS = 6000;

export type ToastProps = {
  message: string | null;
  onDismiss: () => void;
  action?: { label: string; onClick: () => void };
  tone?: "success" | "error";
  /** Change it to show the same message again with a fresh timer. */
  id?: string | number;
};

/**
 * A short message that leaves after 6 seconds, waiting while the pointer or keyboard focus is on it. Keep it mounted and
 * switch `message`: screen readers only announce changes inside a live region that is already on the page.
 */
export function Toast({ message, id, ...rest }: ToastProps) {
  return (
    // Raised below lg so that it does not cover a bottom action bar.
    <div role="status" aria-live="polite" className="fixed inset-x-4 bottom-24 z-50 mx-auto max-w-md lg:bottom-4">
      {message ? <ToastCard key={`${id ?? ""}:${message}`} message={message} {...rest} /> : null}
    </div>
  );
}

// A new card per message (the key above), so the timer and the hover and focus pauses never carry over to the next one.
function ToastCard({ message, onDismiss, action, tone = "success" }: Omit<ToastProps, "id" | "message"> & { message: string }) {
  const [hovered, setHovered] = useState(false);
  const [focused, setFocused] = useState(false);
  const paused = hovered || focused;
  const remaining = useRef(TOAST_MS);
  // Held in a ref so a parent that passes a new function on every render does not restart the timer.
  const dismiss = useRef(onDismiss);
  useEffect(() => {
    dismiss.current = onDismiss;
  });

  useEffect(() => {
    if (paused) return;
    const started = Date.now();
    const timer = setTimeout(() => dismiss.current(), remaining.current);
    return () => {
      clearTimeout(timer);
      remaining.current -= Date.now() - started;
    };
  }, [paused]);

  return (
    <div
      onMouseEnter={() => setHovered(true)}
      onMouseLeave={() => setHovered(false)}
      onFocus={() => setFocused(true)}
      onBlur={(e) => { if (!e.currentTarget.contains(e.relatedTarget)) setFocused(false); }}
      className={`flex items-center gap-3 rounded-3xl border-l-4 bg-surface py-2 pl-4 pr-2 shadow-overlay ${tone === "error" ? "border-status-stop" : "border-status-good"}`}
    >
      <svg aria-hidden="true" viewBox="0 0 16 16" className={`size-4 shrink-0 ${tone === "error" ? "text-status-stop" : "text-status-good"}`}>
        {tone === "error" ? <rect x="2" y="2" width="12" height="12" fill="currentColor" /> : <path d="M2 8.5 6 12.5 14 3.5" fill="none" stroke="currentColor" strokeWidth="2" />}
      </svg>
      <p className="flex-1 text-sm font-medium">{message}</p>
      {action ? (
        <button type="button" onClick={() => { action.onClick(); onDismiss(); }} className="min-h-11 rounded-lg px-3 text-sm font-medium text-accent underline underline-offset-4 hover:bg-accent-subtle">
          {action.label}
        </button>
      ) : null}
      <IconButton label="Dismiss" onClick={onDismiss}>
        <svg aria-hidden="true" viewBox="0 0 16 16" className="size-4"><path d="M3 3l10 10M13 3 3 13" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" /></svg>
      </IconButton>
    </div>
  );
}
