import { mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, test } from "vitest";
import sharp from "sharp";
import { CARD, cardStore, drawCard, drawHomeCard, drawable, fitTitle, PLACE_STEPS } from "./cards.ts";

const card = { over: "Browsers", title: "Fennec", corner: "Web & World", region: "world" };

async function pixel(png: Buffer, x: number, y: number): Promise<number[]> {
  const { data, info } = await sharp(png).removeAlpha().raw().toBuffer({ resolveWithObject: true });
  return [...data.subarray((y * info.width + x) * info.channels, (y * info.width + x) * info.channels + 3)];
}

describe("a preview card", () => {
  test("is a PNG of the stated size, small enough for every chat app, on true black", async () => {
    const png = await drawCard(card);
    expect(await sharp(png).metadata()).toMatchObject({ format: "png", width: CARD.width, height: CARD.height });
    expect(png.length).toBeLessThan(100_000);
    expect(await pixel(png, 2, 2)).toEqual([0, 0, 0]);
  });

  test("the same text gives the same bytes, another name or region other bytes", async () => {
    const png = await drawCard(card);
    expect((await drawCard(card)).equals(png)).toBe(true);
    expect((await drawCard({ ...card, title: "Fennek" })).equals(png)).toBe(false);
    expect((await drawCard({ ...card, region: "media" })).equals(png)).toBe(false);
  });

  test("a name in letters the fonts lack is left off, and no box is drawn for it", async () => {
    const drawn = await drawCard({ ...card, title: "日本語ランチャー" });
    expect(drawn.equals(await drawCard({ ...card, title: "متصفح" }))).toBe(true);
    expect(drawn.equals(await drawCard(card))).toBe(false);
  });

  test("its colors are the dark theme's own steps", () => {
    const css = readFileSync(new URL("../src/styles/base.css", import.meta.url), "utf8");
    for (const [step, [lightness, chroma]] of Object.entries(PLACE_STEPS)) {
      const token = new RegExp(`--p-${step}: oklch\\((\\S+) calc\\((\\S+) \\*`).exec(css);
      expect([Number(token?.[1]), Number(token?.[2])], step).toEqual([lightness, chroma]);
    }
  });

  test("the site's own card is drawn for any number of regions", async () => {
    for (const count of [1, 9, 12, 13]) {
      const png = await drawHomeCard(Array.from({ length: count }, (_, index) => ({ id: `r${index}`, name: `Region ${index}` })));
      expect((await sharp(png).metadata()).width).toBe(CARD.width);
    }
  });
});

test("a kept picture is used while its drawing is the same, drawn again when its file is damaged, and dropped once nothing asks for it", async () => {
  const directory = mkdtempSync(join(tmpdir(), "cards-"));
  const files = (): string[] => readdirSync(directory).sort();
  const run = async (...titles: string[]): Promise<number> => {
    const store = cardStore(directory);
    for (const title of titles) expect((await drawCard({ ...card, title }, store)).equals(await drawCard({ ...card, title }))).toBe(true);
    return store.finish();
  };
  try {
    writeFileSync(join(directory, "notes.txt"), "someone else's");
    expect(await run("Fennec", "Fennek")).toBe(0);
    const first = files();
    expect(first).toHaveLength(3);
    expect(await run("Fennec", "Fennek")).toBe(2);
    for (const file of first.filter((name) => name.endsWith(".png"))) writeFileSync(join(directory, file), "cut");
    expect(await run("Fennec", "Fennek")).toBe(0);
    expect(files()).toEqual(first);
    expect(await run("Fennec")).toBe(1);
    expect(files()).toHaveLength(2);
    expect(files()).toContain("notes.txt");
  } finally {
    rmSync(directory, { recursive: true });
  }
});

describe("the name on a card", () => {
  test("is drawn in letters that look the same where the fonts lack its own, and is left off when none do", () => {
    expect(drawable("DAVx⁵")).toBe("DAVx5");
    expect(drawable("μlogger")).toBe("\u00b5logger");
    expect(drawable("Stroke Input Method (筆畫輸入法)")).toBe("Stroke Input Method");
    expect(drawable("Tiếng Việt")).toBe("Tiếng Việt");
    expect(drawable("筆畫輸入法")).toBeNull();
    expect(drawable("筆畫 (Stroke)")).toBeNull();
  });

  test("is as large as it can be whole, and smaller for a longer one", () => {
    const short = fitTitle("Fennec");
    const long = fitTitle("A deliberately long name that has to wrap somewhere");
    expect(short.lines).toEqual(["Fennec"]);
    expect(long.lines.join(" ")).toBe("A deliberately long name that has to wrap somewhere");
    expect(short.size).toBeGreaterThan(long.size);
  });

  test("is cut with an ellipsis when no size holds it", () => {
    expect(fitTitle("x".repeat(600)).lines).toEqual([expect.stringMatching(/^x+…$/)]);
    const many = fitTitle("word ".repeat(120));
    expect(many.lines).toHaveLength(4);
    expect(many.lines[3]).toMatch(/…$/);
  });
});
