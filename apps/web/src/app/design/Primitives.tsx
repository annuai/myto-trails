"use client";

import { useState } from "react";
import { Button, type ButtonSize, type ButtonVariant } from "@/ui/Button/Button";
import { Dialog } from "@/ui/Dialog/Dialog";
import { Disclosure } from "@/ui/Disclosure/Disclosure";
import { FileDrop } from "@/ui/FileDrop/FileDrop";
import { IconButton } from "@/ui/IconButton/IconButton";
import { Toast } from "@/ui/Toast/Toast";

const variants: ButtonVariant[] = ["primary", "secondary", "tertiary", "destructive"];
const sizes: ButtonSize[] = ["sm", "md", "lg"];

/** The interactive primitives, live, for the design page. */
export function Primitives() {
  const [open, setOpen] = useState(false);
  const [pressed, setPressed] = useState(false);
  const [toast, setToast] = useState<string | null>(null);
  return (
    <section aria-labelledby="primitives" className="flex flex-col gap-6">
      <h2 id="primitives" className="text-xl font-semibold">Controls</h2>
      {sizes.map((size) => (
        <div key={size} className="flex flex-wrap items-center gap-3">
          {variants.map((v) => <Button key={v} variant={v} size={size}>{`${v} ${size}`}</Button>)}
        </div>
      ))}
      <div className="flex flex-wrap items-center gap-3">
        <Button variant="primary" loading>Loading</Button>
        <Button variant="secondary" disabled>Disabled</Button>
        <IconButton label="Pin" pressed={pressed} onClick={() => setPressed(!pressed)}>
          <svg aria-hidden="true" viewBox="0 0 16 16" className="size-4"><circle cx="8" cy="8" r="5" fill="currentColor" /></svg>
        </IconButton>
        <Button variant="secondary" onClick={() => setOpen(true)}>Open dialog</Button>
        <Button variant="secondary" onClick={() => setToast("Section removed")}>Show toast</Button>
      </div>
      <FileDrop accept=".gpx" maxBytes={5 * 1024 * 1024} hint="A GPX file up to 5 MB." onFile={(f) => setToast(`Chose ${f.name}`)} />
      <Disclosure summary="More tools">Extra actions sit here until they are needed.</Disclosure>
      <Dialog open={open} onClose={() => setOpen(false)} title="Example dialog" actions={<Button variant="primary" onClick={() => setOpen(false)}>Done</Button>}>
        Press Esc or Done to close.
      </Dialog>
      <Toast message={toast} onDismiss={() => setToast(null)} action={{ label: "Undo", onClick: () => {} }} />
    </section>
  );
}
