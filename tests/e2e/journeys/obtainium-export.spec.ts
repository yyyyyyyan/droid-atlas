/** Saved apps handed to Obtainium as a file: what goes, what stays behind and why, and the file itself checked against the catalog's own files. */

import { readFile } from "node:fs/promises";
import type { Locator, Page } from "@playwright/test";
import AxeBuilder from "@axe-core/playwright";
import { expect, test } from "../lib/fixtures.ts";
import type { App, AtlasApp } from "../lib/catalog.ts";
import { serveChanged } from "../lib/inject.ts";
import { NO_FACTS, SOURCE_EXAMPLES } from "../lib/source-examples.ts";
import { build, requireShape, SYNTHETIC } from "../lib/pick.ts";
import { obtainiumFile, obtainiumLink, obtainiumSource } from "../lib/links-oracle.ts";
import { ANDROID_CHROME_UA, countStatus, FIREFOX_ANDROID_UA, launch, resultList, seedStorage, sheet } from "../lib/app.ts";

const KEY = "droid-atlas:v1:saved";
const addressOf = (app: App): string => {
  const entry = obtainiumFile(app);
  return typeof entry === "object" ? entry.url : "";
};
const goes = build.apps.filter((app) => addressOf(app) !== "");
const fromGithub = goes.find((app) => addressOf(app).startsWith("https://github.com/"));
const fromStore = goes.find((app) => !addressOf(app).startsWith("https://github.com/"));
const noId = build.apps.find((app) => obtainiumFile(app) === "id");
const noSource = build.apps.find((app) => obtainiumFile(app) === "source");

/** Package readings are optional, and without them no release has a certain id. The synthetic catalog always has them. */
function requireReadings(): void {
  if (SYNTHETIC) expect(Boolean(fromGithub), "the synthetic catalog has readings of releases").toBe(true);
  else test.skip(!fromGithub, "no reading states the id of a release");
}

interface File { schemaVersion: number; apps: Record<string, unknown>[] }

function saved(apps: readonly App[], more: object = {}): Record<string, string> {
  return { [KEY]: JSON.stringify({ v: 1, items: apps.map((app, at) => ({ id: app.id, packages: app.atlas.packages, repo: app.atlas.repo?.url ?? null, savedAt: 1_700_000_000_000 - at, ...more })) }) };
}

function expectedEntry(app: App): object {
  const entry = obtainiumFile(app);
  const { id, url } = typeof entry === "object" ? entry : { id: null, url: "" };
  const author = url.startsWith("https://github.com/") ? url.split("/")[3] : url.startsWith("https://f-droid.org/") ? "F-Droid" : "IzzyOnDroid";
  return { id, url, author, name: app.name, additionalSettings: "{}", overrideSource: null };
}

async function downloaded(page: Page, act: () => Promise<void>): Promise<{ name: string; file: File; text: string }> {
  const [download] = await Promise.all([page.waitForEvent("download"), act()]);
  const text = await readFile(await download.path(), "utf8");
  return { name: download.suggestedFilename(), file: JSON.parse(text) as File, text };
}

/** Presses Tab until `target` has focus, as a person without a pointer would. */
async function tabTo(page: Page, target: Locator): Promise<void> {
  for (let presses = 0; presses < 60; presses += 1) {
    if (await target.evaluate((element) => element === document.activeElement)) return;
    await page.keyboard.press("Tab");
  }
  throw new Error("Tab never reached the control");
}

test("by keyboard alone: three saved apps, one that cannot go, and a file that agrees with the catalog", async ({ page }) => {
  requireReadings();
  requireShape(Boolean(fromGithub && fromStore && noId), "app with releases and an id, app from a store, app with no id");
  if (!fromGithub || !fromStore || !noId) return;
  await seedStorage(page, saved([fromGithub, fromStore, noId], { note: "private words", noteAt: 1_700_000_000_001 }));
  await launch(page, "#/saved");
  const open = page.getByRole("button", { name: "Export to Obtainium" });
  await expect(open).toHaveAttribute("aria-expanded", "false");
  await tabTo(page, open);
  await page.keyboard.press("Enter");
  await expect(open).toHaveAttribute("aria-expanded", "true");

  const panel = page.getByRole("region", { name: "Export to Obtainium" });
  await expect(panel).toContainText("2 of 3 saved apps can be exported.");
  await expect(panel.getByRole("list", { name: "Package id uncertain · 1" }).getByRole("link")).toHaveText([noId.name]);

  const button = panel.getByRole("button", { name: "Download file" });
  await expect(button).toHaveAccessibleDescription("Importing replaces any entry Obtainium has for these apps, source and settings included.");
  await tabTo(page, button);
  const { name, file, text } = await downloaded(page, () => page.keyboard.press("Enter"));
  expect(name).toMatch(/^droid-atlas-obtainium-\d{4}-\d\d-\d\d\.json$/);
  expect(file).toEqual({ schemaVersion: 2, apps: [fromGithub, fromStore].map(expectedEntry) });
  expect(text).not.toMatch(/private|1700000000/);
  await expect(panel).toContainText("In Obtainium, open Settings, Import/export, Obtainium import, then choose the file.");
  await expect(page.locator("[aria-live]").filter({ hasText: "In Obtainium, open Settings" }), "the next step is announced too").toHaveCount(1);
  await expect(button).toBeFocused();
  const results = await new AxeBuilder({ page }).include(".handover").analyze();
  expect(results.violations.map((violation) => violation.id)).toEqual([]);

  await page.keyboard.press("Tab");
  await expect(panel.getByRole("link", { name: noId.name })).toBeFocused();
  await page.keyboard.press("Enter");
  await expect(sheet(page, noId.name)).toBeVisible();
});

test("every app of the catalog saved at once: each goes or is named with its reason, and the controls fit from 320 px up", async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 640 });
  await seedStorage(page, saved(build.apps));
  await launch(page, "#/saved");
  await page.getByRole("button", { name: "Export to Obtainium" }).click();
  const panel = page.getByRole("region", { name: "Export to Obtainium" });
  for (const [why, title] of [["id", "Package id uncertain"], ["source", "No confirmed source"], ["guide", "Guide or link"]] as const) {
    const left = build.apps.filter((app) => obtainiumFile(app) === why);
    if (left.length === 0) continue;
    const names = await panel.getByRole("list", { name: `${title} · ${left.length.toLocaleString("en")}` }).getByRole("link").allTextContents();
    expect(names).toEqual(left.map((app) => app.name));
  }
  const button = panel.getByRole("button", { name: "Download file" });
  const { file } = await downloaded(page, () => button.click());
  const ids = file.apps.map((entry) => entry.id);
  expect(new Set(ids).size).toBe(ids.length);
  expect(new Set(ids)).toEqual(new Set(goes.map((app) => (expectedEntry(app) as { id: string }).id)));
  expect(goes.map(expectedEntry), "each entry is one the catalog's own files give").toEqual(expect.arrayContaining(file.apps));
  for (const target of [page.getByRole("button", { name: "Export to Obtainium" }), button, panel.getByRole("link").first()]) {
    expect((await target.boundingBox())?.height).toBeGreaterThanOrEqual(44);
  }
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth), "nothing runs past the edge").toBe(true);
});

test("details opened from the line of an app left out give focus back to that line, and those opened from its row to the row", async ({ page }) => {
  requireShape(Boolean(noId && noSource), "app with no id, app with no source");
  if (!noId || !noSource) return;
  await seedStorage(page, saved([noId, noSource]));
  await launch(page, "#/saved");
  await page.getByRole("button", { name: "Export to Obtainium" }).click();
  const line = page.getByRole("region", { name: "Export to Obtainium" }).getByRole("link", { name: noId.name });
  const row = resultList(page).getByRole("link", { name: noId.name });
  /** The sheet as a person finds it: on screen, with focus in it. */
  const opened = async (name: string): Promise<void> => {
    await expect(sheet(page, name)).toBeVisible();
    await expect.poll(() => sheet(page, name).evaluate((element) => element.contains(document.activeElement))).toBe(true);
  };
  for (const from of [line, row, line]) {
    await from.press("Enter");
    await opened(noId.name);
    await sheet(page, noId.name).getByRole("button", { name: "Close details" }).press("Enter");
    await expect(sheet(page)).toHaveCount(0);
    await expect(from).toBeFocused();
  }
  await line.click();
  await opened(noId.name);
  await page.keyboard.press("ArrowRight");
  await expect(sheet(page, noSource.name)).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(resultList(page).getByRole("link", { name: noSource.name }), "after a step, the row of the app last shown").toBeFocused();
});

test("the line on what to do in Obtainium goes with the file it was about, and Undo does not bring it back", async ({ page }) => {
  requireReadings();
  requireShape(Boolean(fromGithub && fromStore && noSource), "app with releases and an id, app from a store, app with no source");
  if (!fromGithub || !fromStore || !noSource) return;
  await seedStorage(page, saved([fromGithub, fromStore, noSource]));
  await launch(page, "#/saved");
  await page.getByRole("button", { name: "Export to Obtainium" }).click();
  const panel = page.getByRole("region", { name: "Export to Obtainium" });
  const next = panel.getByText("In Obtainium, open Settings");
  const remove = (app: App): Promise<void> => resultList(page).getByRole("button", { name: `Remove ${app.name} from saved` }).click();
  await downloaded(page, () => panel.getByRole("button", { name: "Download file" }).click());
  await expect(next).toBeVisible();
  await remove(noSource);
  await expect(panel).toContainText("2 of 2 saved");
  await expect(next, "the same file would be written").toBeVisible();
  await remove(fromStore);
  await expect(panel).toContainText("1 of 1 saved");
  await expect(next).toHaveCount(0);
  await page.getByRole("button", { name: "Undo" }).click();
  await expect(panel).toContainText("2 of 2 saved");
  await expect(next).toHaveCount(0);
  await downloaded(page, () => panel.getByRole("button", { name: "Download file" }).click());
  await expect(next).toBeVisible();
});

const exampleHosts = build.apps.filter((app) => app.listings.some((listing) => listing.kind === "app")).slice(0, SOURCE_EXAMPLES.length);

test("the oracle these journeys go by gives the answers worked out by hand", () => {
  requireShape(exampleHosts.length === SOURCE_EXAMPLES.length, `${SOURCE_EXAMPLES.length} apps`);
  SOURCE_EXAMPLES.forEach(({ what, repo, packages, channels, github, link, read, file }, at) => {
    const host = exampleHosts[at];
    if (!host) return;
    const app: App = { ...host, atlas: { ...host.atlas, repo, packages, channels }, github: { ...NO_FACTS, ...github } };
    expect([obtainiumSource(app), obtainiumFile(app, read ?? "")], what).toEqual([link, file ?? "id"]);
  });
});

test.describe("on Android", () => {
  test.use({ userAgent: ANDROID_CHROME_UA });
  test("the file and Add to Obtainium give the answers worked out by hand", async ({ page }) => {
    requireReadings();
    requireShape(exampleHosts.length === SOURCE_EXAMPLES.length, `${SOURCE_EXAMPLES.length} apps`);
    const examples = SOURCE_EXAMPLES.flatMap((example, at) => (exampleHosts[at] ? [{ ...example, host: exampleHosts[at] }] : []));
    await serveChanged(page, build, [
      { role: "atlas", change: (part) => { for (const app of part.apps as AtlasApp[]) Object.assign(app, examples.filter(({ host }) => host.id === app.id).map(({ repo, packages, channels }) => ({ repo, packages, channels }))[0]); } },
      { role: "github", change: (part) => { for (const { host, github } of examples) (part.apps as Record<string, object>)[host.id] = { facts: { ...NO_FACTS, ...github }, description: null, license: null, downloads: null }; } },
      { role: "packages", change: (part) => { for (const { host, read } of examples) (part.apps as unknown[])[build.apps.indexOf(host)] = { yes: [], unknown: [], read: { version: null, from: "github", on: "2026-01-02", package: read } }; } },
    ]);
    await seedStorage(page, saved(examples.map(({ host }) => host)));
    await launch(page, "#/saved");
    await page.getByRole("button", { name: "Export to Obtainium" }).click();
    const panel = page.getByRole("region", { name: "Export to Obtainium" });
    const { file } = await downloaded(page, () => panel.getByRole("button", { name: "Download file" }).click());
    expect(file.apps.map(({ id, url }) => ({ id, url }))).toEqual(examples.flatMap((example) => example.file ?? []));
    const left = examples.filter((example) => example.file === null).map(({ host }) => host.name);
    await expect(panel.getByRole("list", { name: `Package id uncertain · ${left.length}` }).getByRole("link")).toHaveText(left);
    for (const { host, link, what } of examples) {
      await page.goto(`/#/saved?app=${encodeURIComponent(host.id)}`);
      await expect(sheet(page, host.name).getByRole("listitem").getByRole("link", { name: /^Add to Obtainium/ }), what).toHaveAttribute("href", obtainiumLink(link));
    }
  });
});

test("with nothing saved there is no export", async ({ page }) => {
  await launch(page, "#/saved");
  await expect(page.getByRole("main")).toContainText("Nothing saved yet");
  await expect(page.getByRole("button", { name: "Export to Obtainium" })).toHaveCount(0);
});

test("with nothing that can go there is no file, only the reason", async ({ page }) => {
  requireShape(Boolean(noSource), "app with nothing Obtainium can track");
  if (!noSource) return;
  await seedStorage(page, saved([noSource]));
  await launch(page, "#/saved");
  await page.getByRole("button", { name: "Export to Obtainium" }).click();
  const panel = page.getByRole("region", { name: "Export to Obtainium" });
  await expect(panel).toContainText("0 of 1 saved");
  await expect(panel.getByRole("list", { name: "No confirmed source · 1" })).toContainText(noSource.name);
  await expect(panel.getByRole("button", { name: "Download file" })).toHaveCount(0);
  await expect(panel).not.toContainText("Importing");
});

for (const [name, userAgent] of [["Chrome", ANDROID_CHROME_UA], ["Firefox", FIREFOX_ANDROID_UA]] as const) {
  test.describe(`with the user agent of ${name} for Android`, () => {
    test.use({ userAgent });
    test("offline, an app that left the catalogs is named, and the file tracks what the app's own link does", async ({ page, context }) => {
      requireReadings();
      requireShape(Boolean(fromGithub), "app with releases and an id");
      if (!fromGithub) return;
      const items = [
        { id: fromGithub.id, packages: [], repo: null, savedAt: 3 },
        { id: "gone", packages: ["org.example.gone"], repo: null, savedAt: 2 },
        { id: goes.find((app) => app !== fromGithub)?.id ?? "x", packages: [], repo: null, savedAt: 1, removedAt: 5 },
      ];
      await seedStorage(page, { [KEY]: JSON.stringify({ v: 1, items }) });
      await launch(page, "#/saved");
      await expect(countStatus(page)).toHaveText("1 app");
      await context.setOffline(true);
      await page.getByRole("button", { name: "Export to Obtainium" }).click();
      const panel = page.getByRole("region", { name: "Export to Obtainium" });
      await expect(panel.getByRole("heading", { name: "Left the catalogs · 1" })).toBeVisible();
      await expect(page.getByText("org.example.gone"), "named once on the page").toHaveCount(1);
      const { file } = await downloaded(page, () => panel.getByRole("button", { name: "Download file" }).click());
      await context.setOffline(false);
      expect(file.apps).toEqual([expectedEntry(fromGithub)]);
      await page.goto(`/#/saved?app=${encodeURIComponent(fromGithub.id)}`);
      const link = sheet(page).getByRole("listitem").getByRole("link", { name: /^Add to Obtainium/ });
      await expect(link).toHaveAttribute("href", obtainiumLink(String(file.apps[0]?.url)));
    });
  });
}
