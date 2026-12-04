// The editor's own slim header, in place of the site header.

import Image from "next/image";
import type { ReactNode } from "react";
import type { EditorLinks } from "@/lib/gpx-editor-links";
import { Button } from "@/ui/Button/Button";
import { IconButton } from "@/ui/IconButton/IconButton";
import { MoreMenu, type MoreMenuProps } from "./MoreMenu";

export type EditorHeaderProps = {
  links: EditorLinks;
  /** Absent until a route is open: then only the name shows. */
  tools?: MoreMenuProps & { onExport: () => void; upload: ReactNode };
};

const arrow = (d: string) => (
  <svg aria-hidden="true" viewBox="0 0 16 16" className="size-5" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round"><path d={d} /></svg>
);

/** Logo (back to the site), the tool's name, and once a route is open: undo, redo, export, upload and more. */
export function EditorHeader({ links, tools }: EditorHeaderProps) {
  // With no route open the page's heading is the one in the empty state.
  const Name = tools ? "h1" : "p";
  return (
    <header className="flex min-h-16 shrink-0 items-center gap-3 border-b border-border bg-background px-4 py-2">
      <a href={links.mainSite} className="inline-flex min-h-11 items-center">
        <Image src="/brand/moto-trails-logo.svg" alt="Moto Trails" width={144} height={26} className="h-auto w-28 sm:w-36" unoptimized />
      </a>
      <Name className="whitespace-nowrap border-l border-border pl-3 text-sm font-medium">GPX editor</Name>
      {tools ? (
        <div className="ml-auto flex items-center gap-2">
          <IconButton label="Undo" disabled={!tools.canUndo} onClick={tools.onUndo} className="max-lg:hidden">{arrow("M6 3 3 6l3 3M3 6h6a4 4 0 0 1 0 8H7")}</IconButton>
          <IconButton label="Redo" disabled={!tools.canRedo} onClick={tools.onRedo} className="max-lg:hidden">{arrow("m10 3 3 3-3 3M13 6H7a4 4 0 0 0 0 8h2")}</IconButton>
          {/* One set of buttons: a bar along the bottom on small screens (in thumb reach), part of the header on large ones. */}
          <div className="fixed inset-x-0 bottom-0 z-30 flex items-center gap-3 border-t border-border bg-surface p-3 *:flex-1 lg:static lg:border-0 lg:bg-transparent lg:p-0 lg:*:flex-none">
            <Button variant="secondary" size="md" onClick={tools.onExport}>Export</Button>
            {tools.upload}
          </div>
          <MoreMenu {...tools} />
        </div>
      ) : null}
    </header>
  );
}
