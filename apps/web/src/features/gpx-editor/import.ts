// Reads a chosen GPX file into the editor, off the main thread where the browser allows it.

import { EDITOR_IMPORT_MAX_BYTES, EDITOR_MAX_TAGS } from "@/lib/gpx/rules";
import { PARSE_MESSAGES, parseGpx, type ParseResult } from "@/lib/gpx/parse";
import { fromParsed } from "./model/source";
import type { Place, SourceTrack } from "./model/types";

/** The track and places of a file, or what to tell the rider. `segments` above 1 means separate parts were joined. */
export type ImportResult = { ok: true; source: SourceTrack; places: Place[]; segments: number } | { ok: false; message: string };

const UNREADABLE = "The file couldn't be read. Choose it again.";

/** FileReader is the fallback where a Blob has no text() (older browsers, and the test environment). */
function readText(file: File): Promise<string> {
  if (typeof file.text === "function") return file.text();
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result));
    reader.onerror = () => reject(reader.error);
    reader.readAsText(file);
  });
}

const parseHere = (xml: string) => parseGpx(xml, { maxTags: EDITOR_MAX_TAGS });

/** Parses in a worker so a large file does not freeze the page; parses here if there is no worker or it fails to start. */
function parse(xml: string): Promise<ParseResult> {
  if (typeof Worker === "undefined") return Promise.resolve().then(() => parseHere(xml));
  return new Promise((resolve, reject) => {
    let worker: Worker | undefined;
    const fallBack = () => {
      worker?.terminate();
      try {
        resolve(parseHere(xml));
      } catch (error) {
        reject(error);
      }
    };
    try {
      worker = new Worker(new URL("./parse.worker.ts", import.meta.url), { type: "module" });
      worker.onmessage = (e: MessageEvent<ParseResult>) => {
        worker?.terminate();
        resolve(e.data);
      };
      // A blocked or broken worker script would otherwise leave the import waiting for ever.
      worker.onerror = fallBack;
      worker.postMessage(xml);
    } catch {
      fallBack();
    }
  });
}

/** Reads one GPX file: size check, parse, then the editor's track. Never throws. */
export async function readGpxFile(file: File): Promise<ImportResult> {
  // Checked before reading: a huge file would exhaust a phone's memory.
  if (file.size > EDITOR_IMPORT_MAX_BYTES) return { ok: false, message: `That file is larger than ${EDITOR_IMPORT_MAX_BYTES / 1024 / 1024} MB. Choose a smaller file.` };
  try {
    const parsed = await parse(await readText(file));
    if (!parsed.ok) return { ok: false, message: PARSE_MESSAGES[parsed.error] };
    const { source, places } = fromParsed(parsed);
    if (source.lat.length < 2) return { ok: false, message: "This file has only one position, so there is no route to edit. Export the whole recorded ride." };
    // The file name is a better starting name than an empty field.
    const name = source.name || file.name.replace(/\.gpx$/i, "");
    return { ok: true, source: { ...source, name }, places, segments: source.segmentStarts.length };
  } catch {
    return { ok: false, message: UNREADABLE };
  }
}
