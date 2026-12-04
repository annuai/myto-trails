"use client";

import { useEffect, useId, useRef, type ReactNode } from "react";

export type DialogProps = { open: boolean; onClose: () => void; title: string; children: ReactNode; actions?: ReactNode };

/** A modal dialog on the native <dialog>, controlled by `open`. Esc asks to close; focus goes back to where it was. */
export function Dialog({ open, onClose, title, children, actions }: DialogProps) {
  const ref = useRef<HTMLDialogElement>(null);
  const titleId = useId();

  useEffect(() => {
    const dialog = ref.current;
    if (!open || !dialog) return;
    const opener = document.activeElement as HTMLElement | null;
    // jsdom and very old browsers have no showModal(); without the guard opening the dialog would throw.
    if (typeof dialog.showModal === "function") dialog.showModal();
    else dialog.setAttribute("open", "");
    if (!dialog.contains(document.activeElement)) dialog.focus();
    return () => {
      if (typeof dialog.close === "function") dialog.close();
      else dialog.removeAttribute("open");
      // The browser only restores focus in some cases (not when the whole component is removed), so do it here.
      if (opener?.isConnected) opener.focus();
    };
  }, [open]);

  return (
    <dialog
      ref={ref}
      tabIndex={-1}
      aria-labelledby={titleId}
      onKeyDown={(e) => {
        if (e.key !== "Escape") return;
        // Stops the browser closing it by itself (`open` stays the single truth) and keeps Esc from also reaching page shortcuts.
        e.preventDefault();
        e.stopPropagation();
        onClose();
      }}
      onCancel={(e) => {
        e.preventDefault();
        onClose();
      }}
      onClose={(e) => {
        // Browsers can force a close despite preventDefault (Esc twice), so tell the parent. The `open` check skips the late
        // event from our own close() when the dialog has already been reopened (React Strict Mode runs the effect twice).
        if (open && !e.currentTarget.open) onClose();
      }}
      // Only `open:` sets display: a plain `flex` would show the dialog while closed.
      className="m-auto max-h-5/6 w-11/12 max-w-md flex-col gap-4 overflow-y-auto rounded-3xl bg-surface p-6 text-foreground shadow-overlay backdrop:bg-foreground/40 open:flex"
    >
      {open ? (
        <>
          <h2 id={titleId} className="text-lg font-semibold">{title}</h2>
          <div>{children}</div>
          {actions ? <div className="flex flex-wrap justify-end gap-3">{actions}</div> : null}
        </>
      ) : null}
    </dialog>
  );
}
