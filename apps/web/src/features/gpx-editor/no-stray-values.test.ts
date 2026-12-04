// @vitest-environment node
// (jsdom replaces URL, and this test only reads files.)
// The website's guard against stray values: the GPX editor and the shared UI built for it take sizes, colours and links from
// tokens and props only. (The phone app has its own check, `npm run check:tokens`.)

import { readdirSync, readFileSync } from "node:fs";
import { join, relative } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { findHardcodedColors } from "../../../../../tooling/find-hardcoded-colors";

const src = fileURLToPath(new URL("../..", import.meta.url));
const ROOTS = ["features/gpx-editor", ...["Button", "IconButton", "Dialog", "FileDrop", "Toast", "Disclosure"].map((n) => `ui/${n}`)];

const RULES: [name: string, pattern: RegExp][] = [
  // An arbitrary Tailwind value (w-[37%], data-[x]:) steps outside the scale. The token form x-(--name) uses no bracket.
  ["arbitrary Tailwind value", /\b[a-z-]+-\[[^\]]+\]/g],
  // An arbitrary variant ([&>svg]:) is the same escape without a prefix.
  ["arbitrary Tailwind variant", /\[&[^\]\s]*\]:/g],
  // A literal length ignores the spacing and type scales.
  ["px or rem literal", /\b\d+(?:\.\d+)?(?:px|rem)\b/g],
  // Colour functions bypass the tokens just as hex does (hex is checked by findHardcodedColors).
  ["colour function", /\b(?:rgb|hsl)a?\(/g],
  // Named colours (map paint, SVG fill) do the same. currentColor, none and transparent are not colours of their own.
  ["named colour", /(["'`])(?:white|black|red|green|blue|yellow|orange|purple|pink|brown|gr[ae]y|silver|navy|teal|maroon|olive|lime|aqua|cyan|magenta|fuchsia|gold|crimson|tomato|coral|salmon|orchid|indigo|violet|royalblue|steelblue|dodgerblue|darkgreen|darkred|darkblue|lightgr[ae]y|darkgr[ae]y)\1/gi],
  // A root-relative link breaks once the editor is served from its own host: take links from EditorLinks.
  ["root-relative link", /\bhref\s*[=:]\s*\{?\s*["'`]\//g],
  // style={object} would hide its values from the inline style check below.
  ["indirect inline style", /\bstyle=\{(?!\s*\{)[^}]*\}?/g],
];

/** Removes comments, so that a note such as "44px target" is not reported. Quoted text is kept whole ("image/*" is no comment). */
function stripComments(code: string): string {
  return code.replace(/("(?:\\.|[^"\\\n])*"|'(?:\\.|[^'\\\n])*'|`(?:\\.|[^`\\])*`)|\/\*[\s\S]*?\*\/|\/\/[^\n]*/g, (_, quoted?: string) => quoted ?? "");
}

/** The entries of every style={{ ... }}, split at top-level commas. */
function inlineStyleEntries(code: string): string[] {
  const entries: string[] = [];
  for (const match of code.matchAll(/\bstyle=\{\s*\{/g)) {
    let depth = 0;
    let quote = "";
    let entry = "";
    for (let i = match.index + match[0].length; i < code.length; i++) {
      const c = code[i]!;
      if (quote) {
        if (c === "\\") entry += c + (code[++i] ?? "");
        else {
          if (c === quote) quote = "";
          entry += c;
        }
        continue;
      }
      if (c === '"' || c === "'" || c === "`") quote = c;
      else if ("([{".includes(c)) depth++;
      else if (")]}".includes(c)) {
        if (depth === 0) break;
        depth--;
      } else if (c === "," && depth === 0) {
        entries.push(entry);
        entry = "";
        continue;
      }
      entry += c;
    }
    entries.push(entry);
  }
  return entries.map((e) => e.trim()).filter(Boolean);
}

function strayValues(source: string): string[] {
  const code = stripComments(source);
  const found = RULES.flatMap(([name, pattern]) => (code.match(pattern) ?? []).map((hit) => `${name}: ${hit}`));
  found.push(...findHardcodedColors(code).map((hit) => `hex colour: ${hit}`));
  // Inline styles are only for values known at run time: a percentage (a position along the track) or a token, var(--name).
  // A shorthand or spread shows neither, so it is reported too.
  found.push(...inlineStyleEntries(code).filter((e) => !(e.includes(":") && /%\s*[`"']|var\(--/.test(e))).map((e) => `inline style: ${e}`));
  return found;
}

function sources(dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const path = join(dir, entry.name);
    if (entry.isDirectory()) return sources(path);
    return /\.(tsx?|css)$/.test(entry.name) && !/\.test\.tsx?$/.test(entry.name) ? [path] : [];
  });
}

describe("no stray values", () => {
  it("the GPX editor and its UI primitives use tokens and passed-in links only", () => {
    const files = ROOTS.flatMap((root) => sources(join(src, root)));
    expect(files.length).toBeGreaterThanOrEqual(6); // a wrong path must not pass by checking nothing
    expect(files.flatMap((f) => strayValues(readFileSync(f, "utf8")).map((hit) => `${relative(src, f)}: ${hit}`))).toEqual([]);
  });

  it.each([
    '<div className="w-[37%]" />',
    '<div className="data-[open]:flex" />',
    '<div className="[&>svg]:size-4" />',
    'const gap = "12px";',
    "const w = `0.5rem`;",
    'const c = "rgba(0,0,0,0.5)";',
    'const c = "hsl(0 0% 0%)";',
    'const paint = { "line-color": "white" };',
    'const c = "#1a1a1a";',
    '<a href="/sign-in">x</a>',
    "<Link href={`/trails/${slug}`} />",
    "<div style={{ left: x }} />",
    '<div style={{ left: "50%", top }} />',
    '<div style={{ color: "inherit" }} />',
    "<div style={styles} />",
    'const a = "image/*"; const b = "3px"; /* end */',
  ])("reports %s", (sample) => {
    expect(strayValues(sample)).not.toEqual([]);
  });

  it.each([
    '<div className="py-(--space-section) w-11/12 min-h-11 text-white" />',
    "<div style={{ left: `${(km / total) * 100}%`, width: \"50%\" }} />",
    '<div style={{ color: "var(--color-map-start)", left: `${pct(a, b)}%` }} />',
    "<a href={links.mainSite}>x</a>",
    '<a href="#help">x</a><a href="https://example.com">y</a>',
    '<circle fill="none" stroke="currentColor" />',
    "// a 44px target, never #fff or rgb()\nconst a = 1; /* 2rem */",
  ])("allows %s", (sample) => {
    expect(strayValues(sample)).toEqual([]);
  });
});
