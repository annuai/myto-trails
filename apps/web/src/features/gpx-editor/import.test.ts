import { afterEach, describe, expect, it, vi } from "vitest";
import { line, makeGpx } from "@/lib/gpx/fixtures";
import { EDITOR_IMPORT_MAX_BYTES } from "@/lib/gpx/rules";
import { readGpxFile } from "./import";

const file = (text: string, name = "morning.gpx") => new File([text], name);

afterEach(() => vi.unstubAllGlobals());

describe("readGpxFile", () => {
  it("returns the track, its places and the number of parts", async () => {
    const result = await readGpxFile(file(makeGpx(line(5), '<wpt lat="11.6" lon="76.1"><name>Tea</name></wpt>')));
    expect(result).toMatchObject({ ok: true, segments: 1, places: [{ name: "Tea" }], source: { name: "Test track" } });
  });

  it("names a nameless track after its file", async () => {
    const result = await readGpxFile(file(makeGpx(line(5)).replace("<name>Test track</name>", "")));
    expect(result).toMatchObject({ ok: true, source: { name: "morning" } });
  });

  it("refuses a file that is too large without reading it", async () => {
    const big = file("x");
    Object.defineProperty(big, "size", { value: EDITOR_IMPORT_MAX_BYTES + 1 });
    expect(await readGpxFile(big)).toEqual({ ok: false, message: "That file is larger than 25 MB. Choose a smaller file." });
  });

  it("refuses text that is not GPX, and a route of one point", async () => {
    expect(await readGpxFile(file("hello"))).toEqual({ ok: false, message: "This does not look like a GPX file." });
    expect(await readGpxFile(file(makeGpx(line(1))))).toMatchObject({ ok: false, message: expect.stringContaining("only one position") });
  });

  it("parses on the page when the worker fails to start", async () => {
    const terminate = vi.fn();
    vi.stubGlobal("Worker", class {
      onmessage: unknown;
      onerror: (() => void) | null = null;
      terminate = terminate;
      postMessage() {
        queueMicrotask(() => this.onerror?.());
      }
    });
    expect(await readGpxFile(file(makeGpx(line(5))))).toMatchObject({ ok: true });
    expect(terminate).toHaveBeenCalled();
  });
});
