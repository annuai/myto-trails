"use client";

import { useState, type ReactNode } from "react";

export type DisclosureProps = { summary: ReactNode; children: ReactNode; defaultOpen?: boolean; onToggle?: (open: boolean) => void };

/** A section that opens and closes, on the native <details> so keyboard and screen readers work without extra code. */
export function Disclosure({ summary, children, defaultOpen = false, onToggle }: DisclosureProps) {
  // Frozen at mount: a later change of the prop must not undo what the person opened or closed.
  const [initial] = useState(defaultOpen);
  return (
    <details open={initial} onToggle={onToggle ? (e) => onToggle(e.currentTarget.open) : undefined} className="group/disclosure border-y border-border">
      {/* list-none and marker:hidden remove the browser's own triangle (Safari needs the second), replaced by the chevron. */}
      <summary className="flex min-h-11 cursor-pointer list-none items-center gap-2 text-sm font-medium marker:hidden">
        <svg aria-hidden="true" viewBox="0 0 16 16" className="size-4 shrink-0 transition-transform group-open/disclosure:rotate-90"><path d="m6 3 5 5-5 5" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" /></svg>
        {summary}
      </summary>
      <div className="pb-4 pt-2">{children}</div>
    </details>
  );
}
