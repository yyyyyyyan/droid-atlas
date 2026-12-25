/**
 * What a first visit asks for before the app can be used
 * (docs/ARCHITECTURE.md § Before the first view). On a slow line every file
 * here is time a person waits, so the list is written out: a file that joins
 * it is a decision, not an accident. Names and order are compared, never times.
 */

import type { Page, Route } from "@playwright/test";
import { expect, test } from "../lib/fixtures.ts";
import { servable } from "../../../app/src/router/address.ts";
import { detailsOf, loadBuild } from "../lib/catalog.ts";
import { launch, openFilters, sheet } from "../lib/app.ts";
import { needs } from "../lib/pick.ts";

const build = loadBuild();
const START_ROLES = ["atlas", "source", "index", "github", "android", "packages"];
const CATALOG = ["data/version.json", "data/manifest.json", ...build.manifest.files.filter((file) => START_ROLES.includes(file.role)).map((file) => `data/${file.path}`)].sort();

/** A request by the name a person gives the file: no hash, no address of one build. */
function named(url: string): string {
  return new URL(url).pathname.slice(1).replace(/^data\/c\/[0-9a-f]+\//, "data/").replace(/^assets\/(.+)-[\w-]{8}\./, "assets/$1.");
}

/** Every file asked for until the last part of the catalog had arrived, in the order asked. */
async function beforeUse(page: Page, address: string): Promise<string[]> {
  await page.goto(address);
  await page.waitForFunction(() => performance.getEntriesByName("atlas:first-view").length > 0);
  const urls = await page.evaluate(() => {
    const files = performance.getEntriesByType("resource") as PerformanceResourceTiming[];
    const whole = Math.max(...files.filter((file) => file.name.includes("/data/c/") && !/details|icons/.test(file.name)).map((file) => file.responseEnd));
    return files.filter((file) => file.startTime < whole).map((file) => file.name);
  });
  return urls.map(named);
}

/** The page's own frame: what a browser may fetch for itself whenever it likes. */
const isOurs = (file: string): boolean => !["manifest.webmanifest", "favicon.svg"].includes(file) && !file.startsWith("icons/");

test("Explore needs one script, one stylesheet, two typefaces and the catalog, each once", async ({ page }) => {
  const files = (await beforeUse(page, "/")).filter(isOurs);
  expect(files.filter((file) => file.startsWith("data/")).sort()).toEqual(CATALOG);
  expect(files.filter((file) => !file.startsWith("data/")).sort()).toEqual([
    "assets/bricolage-grotesque-latin-wdth-normal.woff2", "assets/figtree-latin-wght-normal.woff2", "assets/index.css", "assets/index.js", "theme.js",
  ]);
});

test("the catalog's version and manifest are asked for while the script is still on its way", async ({ page }) => {
  const seen: string[] = [];
  let release = (): void => undefined;
  const manifest = new Promise<void>((resolve) => {
    release = resolve;
  });
  page.on("request", (request) => {
    seen.push(named(request.url()));
    if (named(request.url()) === "data/manifest.json") release();
  });
  await page.route("**/assets/index-*.js", async (route: Route) => {
    await manifest;
    await route.continue();
  });
  await page.goto("/", { waitUntil: "commit" });
  await expect(page.getByRole("main")).toBeVisible();
  expect(seen.filter((file) => file === "data/version.json" || file === "data/manifest.json")).toEqual(["data/version.json", "data/manifest.json"]);
});

test("the parts no first view needs follow by themselves, and a page whose part is gone says so", async ({ page }) => {
  const later = page.waitForResponse((response) => named(response.url()) === "assets/pages.js");
  await launch(page, "#/");
  expect((await later).ok()).toBe(true);
  await page.route("**/assets/pages-*.js", (route) => route.abort());
  await page.goto("/#/about/health");
  await page.reload();
  await expect(page.getByRole("alert").filter({ hasText: "This page could not be loaded" })).toBeVisible();
  await expect(page.getByRole("button", { name: "Reload" })).toBeVisible();
  await page.unroute("**/assets/pages-*.js");
  await page.reload();
  await expect(page.getByRole("heading", { level: 1, name: "Data health" })).toBeVisible();
});

test("the drawn phone's address asks for its drawing beside the catalog, and is drawn whole", async ({ page }) => {
  test.skip(!build.manifest.files.some((file) => file.role === "packages"), "the build says nothing of the packages");
  const files = await beforeUse(page, "/#/phone");
  expect(files.filter((file) => file.startsWith("assets/") && !file.endsWith(".woff2")).sort()).toEqual(["assets/Phone.css", "assets/Phone.js", "assets/index.css", "assets/index.js"]);
  await expect(page.getByRole("list", { name: "Places on a phone" })).toBeVisible();
});

test("a press in the filter panel changes the counts before the rows behind it", async ({ page }) => {
  await launch(page, "#/all");
  const filters = await openFilters(page);
  const choice = filters.getByRole("button", { pressed: false, disabled: false }).filter({ hasText: /\d$/ }).first();
  await page.evaluate(() => {
    const drawn: string[] = [];
    Object.assign(window, { drawn });
    new MutationObserver((changes) => {
      const panel = changes.some(({ target, type }) => type === "attributes" && target instanceof Element && target.closest("dialog"));
      const rows = changes.some(({ target }) => target instanceof Element && target.matches("ol.rows"));
      const what = [panel && "panel", rows && "rows"].filter(Boolean).join(" and ");
      if (what) drawn.push(what);
    }).observe(document.body, { subtree: true, childList: true, attributes: true, attributeFilter: ["aria-pressed"] });
  });
  await choice.click();
  const drawn = (): Promise<string[]> => page.evaluate(() => (window as unknown as { drawn: string[] }).drawn);
  await expect.poll(async () => (await drawn()).includes("rows")).toBe(true);
  expect((await drawn())[0]).toBe("panel");
});

test("an app's own address asks for what its details show, and leaves the display typeface to the app", async ({ page }) => {
  const app = build.apps.find((candidate) => candidate.atlas.icon !== null && servable(candidate.id));
  if (!app) throw new Error("the build has an app with an icon and a page");
  const files = (await beforeUse(page, `/app/${app.id}`)).filter(isOurs);
  expect(files.filter((file) => /^data\/(?!icons\/)/.test(file)).sort()).toEqual(CATALOG);
  expect(files.filter((file) => file.startsWith("data/icons/")), "the picture its page shows").toEqual([`data/${app.atlas.icon}`]);
  expect(files.filter((file) => !file.startsWith("data/")).sort()).toEqual(["assets/figtree-latin-wght-normal.woff2", "assets/index.css", "assets/index.js", "theme.js"]);
});

test("a description that arrives late moves nothing under it", async ({ page }) => {
  const app = build.apps.find((candidate) => candidate.fdroid && detailsOf(build, candidate.id, "fdroid")?.description?.trim());
  needs(app !== undefined, "app F-Droid describes");
  if (!app) return;
  await page.route("**/details/**", async (route) => {
    await page.waitForTimeout(1200);
    await route.continue();
  });
  await launch(page, `#/all?app=${app.id}`);
  const below = (): Promise<number> => sheet(page).getByRole("region", { name: "Get it", exact: true }).evaluate((element) => element.getBoundingClientRect().top - (element.closest("dialog, aside")?.querySelector("h2")?.getBoundingClientRect().top ?? 0));
  await expect(sheet(page).getByText("Loading…", { exact: true })).toBeVisible();
  const before = await below();
  await expect(sheet(page).getByText("Loading…", { exact: true })).toHaveCount(0);
  expect(Math.abs(await below() - before)).toBeLessThanOrEqual(1);
});

test("an app's page says that more is on its way until its details stand there", async ({ page }) => {
  const app = build.apps.find((candidate) => servable(candidate.id));
  if (!app) throw new Error("the build has an app with a page");
  let release = (): void => undefined;
  const held = new Promise<void>((resolve) => {
    release = resolve;
  });
  await page.route("**/atlas.json", async (route) => {
    await held;
    await route.continue();
  });
  await page.goto(`/app/${app.id}`, { waitUntil: "commit" });
  const wait = page.getByRole("status").filter({ hasText: "Loading…" });
  await expect(wait).toBeInViewport({ ratio: 1 });
  release();
  await expect(sheet(page, app.name)).toBeVisible();
  await expect(wait).toHaveCount(0);
});
