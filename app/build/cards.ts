/**
 * The picture a chat app shows with a shared link: a card of 1200 × 630
 * pixels with a name on its region's color, drawn from the app's own palette
 * and typefaces. docs/ARCHITECTURE.md § Entry pages gives the reasons for
 * the form.
 *
 * Text is set as outlines read from the font files the site serves, because
 * the image library's own text needs a font installed on the machine and
 * puts another in its place without a word when it is not. A name with a
 * letter those files lack is left off the card, and what stands above it
 * takes its place.
 */

import { createHash } from "node:crypto";
import { mkdirSync, readdirSync, readFileSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { dirname, join } from "node:path";
import { create, type Font } from "fontkit";
import sharp from "sharp";
import { PRODUCT_NAME } from "../src/product.ts";
import { toneOf, type Tone } from "../src/ui/place.ts";

export const CARD = { width: 1200, height: 630 } as const;

export interface CardText {
  /** The line above the name: the category of an app, the region of a category. */
  over: string | null;
  title: string;
  /** Beside the product's name, at the foot. */
  corner: string | null;
  region: string | null;
}

/** Pictures kept from one run to the next. */
export interface CardStore {
  /** The picture kept under `key`, else the one `draw` gives, which is kept. */
  picture(key: string, draw: () => Promise<Buffer>): Promise<Buffer>;
  /** Deletes what this run did not ask for, and returns how many pictures it did not have to draw. */
  finish(): number;
}

const digest = (content: string | Buffer): string => createHash("sha256").update(content).digest("hex");

/**
 * A store in a directory of its own, a file per picture. Its name holds the
 * key and the hash of its bytes, so a file that was cut short or altered is
 * drawn again. Files with other names are left alone.
 */
export function cardStore(directory: string): CardStore {
  mkdirSync(directory, { recursive: true });
  const found = readdirSync(directory).filter((name) => /^[0-9a-f]{64}-[0-9a-f]{64}\.png$/.test(name));
  const byKey = new Map(found.map((name) => [name.slice(0, 64), name]));
  const used = new Set<string>();
  let reused = 0;
  return {
    async picture(key, draw) {
      const before = byKey.get(key);
      if (before) {
        const picture = readFileSync(join(directory, before));
        if (before === `${key}-${digest(picture)}.png`) {
          used.add(before);
          reused += 1;
          return picture;
        }
      }
      const picture = await draw();
      const name = `${key}-${digest(picture)}.png`;
      writeFileSync(join(directory, `${name}.part`), picture);
      renameSync(join(directory, `${name}.part`), join(directory, name));
      used.add(name);
      return picture;
    },
    finish() {
      for (const name of found) if (!used.has(name)) rmSync(join(directory, name), { force: true });
      return reused;
    },
  };
}

const EDGE = 24;
const PAD = 56;
const FOOT = 112;
const TILE = { width: CARD.width - 2 * EDGE, height: CARD.height - EDGE - FOOT };
/** Each size of the name with the lines it may take: the largest that holds the whole name is used. */
const SIZES: readonly [size: number, lines: number][] = [[190, 1], [148, 1], [124, 2], [100, 3], [80, 4]];
const SMALL = 80;

const require = createRequire(import.meta.url);

function face(name: string, files: string[], axes: Record<string, number>): Font[] {
  const directory = join(dirname(require.resolve(`@fontsource-variable/${name}/package.json`)), "files");
  return files.map((file) => create(readFileSync(join(directory, `${name}-${file}-normal.woff2`))).getVariation(axes));
}

let faces: { display: Font[]; ui: Font[] } | null = null;
function typefaces(): { display: Font[]; ui: Font[] } {
  faces ??= {
    display: face("bricolage-grotesque", ["latin-wdth", "latin-ext-wdth", "vietnamese-wdth"], { wght: 700, wdth: 100 }),
    ui: face("figtree", ["latin-wght", "latin-ext-wght"], { wght: 600 }),
  };
  return faces;
}

/** The runs of a text, each with the first font that has its letters; null when some letter is in none. */
function runs(fonts: Font[], text: string): { font: Font; text: string }[] | null {
  const found: { font: Font; text: string }[] = [];
  for (const letter of text.normalize("NFC")) {
    const font = fonts.find((candidate) => candidate.hasGlyphForCodePoint(letter.codePointAt(0) ?? 0));
    if (!font) return null;
    const last = found.at(-1);
    if (last?.font === font) last.text += letter;
    else found.push({ font, text: letter });
  }
  return found;
}

/**
 * A name in letters the card's fonts have: "DAVx⁵" as "DAVx5", the Greek mu of
 * "μlogger" as the micro sign, which looks the same, and "Stroke Input Method
 * (筆畫輸入法)" without the part in brackets. Null when that leaves a letter out.
 */
export function drawable(text: string): string | null {
  const fonts = typefaces().display;
  const plain = (part: string): string => [...part.normalize("NFC")].map((letter) => {
    if (runs(fonts, letter)) return letter;
    const other = letter === "\u03bc" ? "\u00b5" : letter.normalize("NFKC");
    return runs(fonts, other) ? other : letter;
  }).join("");
  const whole = plain(text.replace(/\s+/g, " ").trim());
  if (runs(fonts, whole)) return whole;
  const rest = whole.replace(/\s*[(（][^()（）]*[)）]\s*$/, "");
  return rest !== "" && runs(fonts, rest) ? rest : null;
}

function width(fonts: Font[], text: string, size: number): number {
  return (runs(fonts, text) ?? []).reduce((sum, run) => sum + run.font.layout(run.text).positions.reduce((all, at) => all + at.xAdvance, 0) * (size / run.font.unitsPerEm), 0);
}

function line(fonts: Font[], text: string, size: number, x: number, y: number, color: string): string {
  let at = x;
  const paths = (runs(fonts, text) ?? []).flatMap((run) => {
    const scale = size / run.font.unitsPerEm;
    const { glyphs, positions } = run.font.layout(run.text);
    return glyphs.map((glyph, index) => {
      const path = `<path transform="translate(${at.toFixed(2)} ${y}) scale(${scale} ${-scale})" d="${glyph.path.toSVG()}"/>`;
      at += (positions[index]?.xAdvance ?? 0) * scale;
      return path;
    });
  });
  return `<g fill="${color}">${paths.join("")}</g>`;
}

function cut(fonts: Font[], text: string, size: number, room: number): string {
  if (width(fonts, text, size) <= room) return text;
  const letters = [...text];
  while (letters.length > 1 && width(fonts, `${letters.join("").trimEnd()}…`, size) > room) letters.pop();
  return `${letters.join("").trimEnd()}…`;
}

/** The text in lines no wider than `room`, or null when a word alone is wider. */
function wrap(fonts: Font[], text: string, size: number, room: number): string[] | null {
  const lines: string[] = [];
  for (const word of text.split(" ")) {
    const longer = lines.length ? `${lines.at(-1)} ${word}` : word;
    if (width(fonts, longer, size) <= room) lines.splice(Math.max(0, lines.length - 1), 1, longer);
    else if (width(fonts, word, size) <= room) lines.push(word);
    else return null;
  }
  return lines;
}

/** The name at the largest size that holds it whole; one no size holds is cut off with an ellipsis. */
export function fitTitle(text: string, room: number = TILE.width - 2 * PAD): { size: number; lines: string[] } {
  const fonts = typefaces().display;
  const title = [...text.replace(/\s+/g, " ").trim()].slice(0, 200).join("");
  for (const [size, most] of SIZES) {
    const lines = wrap(fonts, title, size, room);
    if (lines && lines.length <= most) return { size, lines };
  }
  const lines = wrap(fonts, title, SMALL, room) ?? [title];
  const kept = lines.slice(0, 4);
  if (lines.length > kept.length) kept[3] = `${kept[3]} ${lines[4]}`;
  return { size: SMALL, lines: kept.map((part) => cut(fonts, part, SMALL, room)) };
}

/** An OKLCH color as sRGB, clipped to the gamut as a display would show it. */
function color(lightness: number, chroma: number, { h, cs }: Tone): string {
  const hue = (h * Math.PI) / 180;
  const a = chroma * cs * Math.cos(hue);
  const b = chroma * cs * Math.sin(hue);
  const l = (lightness + 0.3963377774 * a + 0.2158037573 * b) ** 3;
  const m = (lightness - 0.1055613458 * a - 0.0638541728 * b) ** 3;
  const s = (lightness - 0.0894841775 * a - 1.291485548 * b) ** 3;
  const channel = (linear: number): string => {
    const value = Math.min(1, Math.max(0, linear));
    return Math.round(255 * (value <= 0.0031308 ? 12.92 * value : 1.055 * value ** (1 / 2.4) - 0.055)).toString(16).padStart(2, "0");
  };
  return `#${channel(4.0767416621 * l - 3.3077115913 * m + 0.2309699292 * s)}${channel(-1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * s)}${channel(-0.0041960863 * l - 0.7034186147 * m + 1.707614701 * s)}`;
}

/** The dark theme's steps of a region's tone, the same numbers as `.place` in base.css; a test holds the two together. */
export const PLACE_STEPS = { container: [0.3, 0.084], on: [0.955, 0.03], "on-2": [0.85, 0.06], accent: [0.84, 0.115] } as const;

function shade(step: keyof typeof PLACE_STEPS, region: string | null): string {
  const [lightness, chroma] = PLACE_STEPS[step];
  return color(lightness, chroma, toneOf(region));
}

const MARK = readFileSync(new URL("../icons/d1-mark-dark.svg", import.meta.url), "utf8").replace(/^[\s\S]*?<svg[^>]*>|<\/svg>\s*$/g, "");

function foot(corner: string | null, region: string | null): string {
  const { display, ui } = typefaces();
  const base = CARD.height - 40;
  const name = PRODUCT_NAME;
  const right = corner && runs(ui, corner) ? cut(ui, corner, 34, 620) : null;
  return `<svg x="${EDGE + 8}" y="${base - 43}" width="46" height="54" viewBox="136 104 256 304">${MARK}</svg>`
    + line(display, name, 46, EDGE + 72, base, "#fff")
    + (right ? line(ui, right, 34, CARD.width - EDGE - 8 - width(ui, right, 34), base, shade("accent", region)) : "");
}

const PNG = { palette: true, colours: 32, dither: 0, effort: 1 } as const;

/** Nearly all of a card's time goes into this step. Its result follows from the drawing, the options and the library's versions, so these are what a kept picture is found by. */
function picture(content: string, store?: CardStore): Promise<Buffer> {
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${CARD.width}" height="${CARD.height}"><rect width="100%" height="100%"/>${content}</svg>`;
  const draw = (): Promise<Buffer> => sharp(Buffer.from(svg)).png(PNG).toBuffer();
  return store ? store.picture(digest(JSON.stringify([sharp.versions, PNG, svg])), draw) : draw();
}

export function drawCard({ over, title, corner, region }: CardText, store?: CardStore): Promise<Buffer> {
  const { display, ui } = typefaces();
  const above = over !== null && runs(ui, over) ? over : null;
  const named = drawable(title);
  const { size, lines } = fitTitle(named ?? above ?? PRODUCT_NAME);
  const left = EDGE + PAD;
  let y = EDGE + PAD + 30;
  let text = "";
  if (above && named) {
    text += line(ui, cut(ui, above, 42, TILE.width - 2 * PAD), 42, left, y, shade("accent", region));
    y += 26;
  } else {
    y -= 40;
  }
  lines.forEach((part, index) => {
    text += line(display, part, size, left - size * 0.04, Math.round(y + size * (0.86 + index * 1.02)), shade("on", region));
  });
  return picture(`<rect x="${EDGE}" y="${EDGE}" width="${TILE.width}" height="${TILE.height}" rx="48" fill="${shade("container", region)}"/>${text}${foot(corner, region)}`, store);
}

/** The site's own card: a tile for each region that holds apps, in the map's colors. */
export function drawHomeCard(regions: readonly { id: string; name: string }[], store?: CardStore): Promise<Buffer> {
  const { ui } = typefaces();
  const columns = regions.length > 9 ? 4 : 3;
  const rows = Math.max(1, Math.ceil(regions.length / columns));
  const gap = 8;
  const wide = (TILE.width - gap * (columns - 1)) / columns;
  const tall = (TILE.height - gap * (rows - 1)) / rows;
  const tiles = regions.map(({ id, name }, index) => {
    const row = Math.floor(index / columns);
    const inRow = row === rows - 1 ? regions.length - row * columns : columns;
    const span = (TILE.width - gap * (inRow - 1)) / inRow;
    const x = EDGE + (index % columns) * ((inRow === columns ? wide : span) + gap);
    const y = EDGE + row * (tall + gap);
    const lines = (wrap(ui, name, 30, span - 40) ?? [cut(ui, name, 30, span - 40)]).slice(0, 3);
    return `<rect x="${x}" y="${y}" width="${inRow === columns ? wide : span}" height="${tall}" rx="22" fill="${shade("container", id)}"/>`
      + lines.map((part, at) => line(ui, part, 30, x + 20, y + 44 + at * 36, shade("accent", id))).join("");
  });
  return picture(tiles.join("") + foot(null, null), store);
}
