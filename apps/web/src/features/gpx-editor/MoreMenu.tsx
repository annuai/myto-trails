// The header's "More" menu: the things needed now and then.

import { useEffect, useRef, useState } from "react";
import { IconButton } from "@/ui/IconButton/IconButton";
import type { Units } from "./model/format";

export type MoreMenuProps = {
  canUndo: boolean;
  canRedo: boolean;
  onUndo: () => void;
  onRedo: () => void;
  onImport: () => void;
  onClear: () => void;
  onHelp: () => void;
  units: Units;
  onUnits: (units: Units) => void;
};

const UNIT_CHOICES: [Units, string][] = [["metric", "Kilometres"], ["imperial", "Miles"]];

const item = "flex min-h-11 w-full items-center rounded-lg px-3 text-left text-sm font-medium hover:bg-accent-subtle disabled:cursor-not-allowed disabled:opacity-60";

/** A button that opens a short list of actions. Undo and redo live here on small screens only. */
export function MoreMenu({ canUndo, canRedo, onUndo, onRedo, onImport, onClear, onHelp, units, onUnits }: MoreMenuProps) {
  const [open, setOpen] = useState(false);
  const root = useRef<HTMLDivElement>(null);
  const trigger = () => root.current?.querySelector("button");

  useEffect(() => {
    if (!open) return;
    const outside = (e: PointerEvent) => {
      if (!root.current?.contains(e.target as Node)) setOpen(false);
    };
    document.addEventListener("pointerdown", outside);
    return () => document.removeEventListener("pointerdown", outside);
  }, [open]);

  const choose = (action: () => void) => {
    setOpen(false);
    // Focus goes to "More" first, so a dialog opened by the action returns focus to something still on the page.
    trigger()?.focus();
    action();
  };

  return (
    <div
      ref={root}
      className="relative"
      onKeyDown={(e) => {
        if (!open || e.key !== "Escape") return;
        // Closing the menu must not also cancel a map selection.
        e.stopPropagation();
        setOpen(false);
        trigger()?.focus();
      }}
      // Tabbing out closes it. A null target (a click that focuses nothing, as in Safari) is left to the pointer check above.
      onBlur={(e) => {
        if (e.relatedTarget && !e.currentTarget.contains(e.relatedTarget)) setOpen(false);
      }}
    >
      <IconButton label="More" aria-expanded={open} onClick={() => setOpen((o) => !o)}>
        <svg aria-hidden="true" viewBox="0 0 16 16" className="size-5" fill="currentColor"><circle cx="3" cy="8" r="1.5" /><circle cx="8" cy="8" r="1.5" /><circle cx="13" cy="8" r="1.5" /></svg>
      </IconButton>
      {open ? (
        <ul className="absolute right-0 top-full z-40 w-64 rounded-lg border border-border bg-surface p-2 shadow-overlay">
          <li className="lg:hidden">
            {/* Stays open, so several steps can be undone in a row. */}
            <button type="button" className={item} disabled={!canUndo} onClick={onUndo}>Undo</button>
          </li>
          <li className="mb-2 border-b border-border pb-2 lg:hidden">
            <button type="button" className={item} disabled={!canRedo} onClick={onRedo}>Redo</button>
          </li>
          <li><button type="button" className={item} onClick={() => choose(onImport)}>Import new GPX</button></li>
          <li><button type="button" className={item} onClick={() => choose(onClear)}>Clear from this device</button></li>
          <li><button type="button" className={item} onClick={() => choose(onHelp)}>Help</button></li>
          <li role="group" aria-label="Units" className="mt-2 flex flex-col border-t border-border pt-2">
            {UNIT_CHOICES.map(([value, label]) => (
              // A tick as well as the pressed state, so the choice does not rest on colour.
              <button key={value} type="button" aria-pressed={units === value} className={`${item} justify-between`} onClick={() => onUnits(value)}>
                {label}
                {units === value ? <span aria-hidden="true">✓</span> : null}
              </button>
            ))}
          </li>
        </ul>
      ) : null}
    </div>
  );
}
