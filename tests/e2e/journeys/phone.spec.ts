/**
 * The drawn phone: a place is pressed, a choice is made in it, and the list
 * beside or below it follows. Counts are compared with counts made here from
 * the build's own files (`lib/catalog.ts`).
 */

import AxeBuilder from "@axe-core/playwright";
import type { Locator, Page } from "@playwright/test";
import { appRows, back, countStatus, entryOf, hashOf, isWide, launch, ready, renderedRowIds, sheet, snapshot } from "../lib/app.ts";
import { hasAbility, isLink, packagesOf } from "../lib/catalog.ts";
import { expect, test } from "../lib/fixtures.ts";
import { build, SYNTHETIC } from "../lib/pick.ts";

const APPS = build.apps.filter((app) => !isLink(app));
const holding = (...tokens: string[]): string[] => APPS.filter((app) => tokens.every((token) => hasAbility(app, token))).map((app) => app.id);
const inAny = (tokens: readonly string[]): number => APPS.filter((app) => tokens.some((token) => hasAbility(app, token))).length;
const apps = (count: number): string => `${count.toLocaleString("en")} ${count === 1 ? "app" : "apps"}`;

/** Every place, in reading order, with the choices it holds and their names, written out. */
const PLACES = {
  "In the quick settings": { tile: "A switch" },
  Automation: { tasker: "Works with Tasker" },
  "On the home screen": { widget: "A widget", shortcuts: "Shortcuts when you hold its icon", home: "Replaces the home screen", wallpaper: "A live wallpaper" },
  Permissions: { "no-location": "Don’t allow location", "no-camera": "Don’t allow camera", "no-microphone": "Don’t allow microphone", "no-contacts": "Don’t allow contacts", "no-internet": "No internet", "no-permissions": "No permissions" },
  "When you share": { photo: "Accepts photos", text: "Accepts text", video: "Accepts videos", sound: "Accepts sound files", document: "Accepts PDFs" },
  "When you type": { selection: "Acts on text you select", passwords: "Fills in your passwords", keyboard: "Its own keyboard" },
  "On a TV or in a car": { tv: "TV", car: "Android Auto" },
} as const;
type PlaceName = keyof typeof PLACES;

const main = (page: Page): Locator => page.getByRole("main");
const place = (page: Page, name: PlaceName): Locator => main(page).getByRole("button", { name: new RegExp(`^${name}, [\\d,]+ apps?$`) });
/** The picture of a place, which assistive technology is not given. */
const picture = (page: Page, name: PlaceName): Locator => main(page).getByRole("listitem", { includeHidden: true }).filter({ has: page.getByRole("button", { name: new RegExp(`^${name}, `), includeHidden: true }) });
const open = (page: Page, name: PlaceName): Locator => main(page).getByRole("region", { name, exact: true });
const choice = (panel: Locator, label: string): Locator => panel.getByRole("button", { name: new RegExp(`^${label} [\\d,]+$`) });
const phrase = (page: Page, words: RegExp): Locator => main(page).getByRole("button", { name: words });
const sideways = (page: Page): Promise<number> => page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);

test.beforeEach(() => {
  const present = packagesOf(build) !== null && holding("photo", "no-camera").length > 0;
  if (SYNTHETIC) expect(present, "the synthetic catalog has package readings").toBe(true);
  else test.skip(!present, "the catalog has no app for these journeys");
});

test("one door on Explore leads to the phone, and Back returns", async ({ page }) => {
  await launch(page, "#/");
  await main(page).getByRole("link", { name: "What should the app do?", exact: true }).click();
  expect(hashOf(page)).toBe("#/phone");
  await expect(main(page).getByRole("heading", { level: 1, name: "What should the app do?" })).toBeVisible();
  await back(page);
  expect(hashOf(page)).toBe("#/");
});

test("the places are a list of buttons in reading order, each with the count of the catalog's files", async ({ page }) => {
  await launch(page, "#/phone");
  const names = await main(page).getByRole("list", { name: /^Places/ }).getByRole("button").evaluateAll((buttons) => buttons.map((button) => button.getAttribute("aria-label")));
  expect(names).toEqual(Object.entries(PLACES).map(([name, tokens]) => `${name}, ${apps(inAny(Object.keys(tokens)))}`));
});

test("every choice in every place has the count of the catalog's files", async ({ page }) => {
  await launch(page, "#/phone");
  for (const [name, tokens] of Object.entries(PLACES) as [PlaceName, Record<string, string>][]) {
    await place(page, name).click();
    for (const [token, label] of Object.entries(tokens)) {
      await expect(choice(open(page, name), label), token).toHaveAccessibleName(`${label} ${holding(token).length.toLocaleString("en")}`);
    }
    await open(page, name).getByRole("button", { name: "Close", exact: true }).click();
    await expect(open(page, name)).toHaveCount(0);
    await expect(place(page, name)).toBeFocused();
  }
});

test("press a place and choose: the count, the list and the drawing follow, and the choice is taken back in either place", async ({ page }) => {
  await launch(page, "#/phone");
  const signs = (): Promise<string[]> => picture(page, "When you share").locator("svg").evaluateAll((all) => all.map((svg) => svg.innerHTML));
  const plain = await signs();
  await place(page, "When you share").click();
  const photoSign = await choice(open(page, "When you share"), "Accepts photos").locator("svg").innerHTML();
  const entry = entryOf(await snapshot(page));
  await choice(open(page, "When you share"), "Accepts photos").click();
  await expect(choice(open(page, "When you share"), "Accepts photos")).toHaveAttribute("aria-pressed", "true");
  const photo = holding("photo");
  await expect(countStatus(page)).toHaveText(apps(photo.length));
  expect((await renderedRowIds(page)).every((id) => photo.includes(id))).toBe(true);
  const shown = await open(page, "When you share").getByRole("list", { name: "Apps" }).getByRole("link").evaluateAll((links) => links.map((link) => new URLSearchParams(link.getAttribute("href")?.split("?")[1]).get("app") ?? ""));
  expect(shown.length).toBeGreaterThan(0);
  expect(shown.every((id) => photo.includes(id)), "the sheet holds only apps that take a photo").toBe(true);

  await page.keyboard.press("Escape");
  await expect(place(page, "When you share")).toHaveAccessibleName(`When you share, ${apps(photo.length)}`);
  expect(plain).not.toContain(photoSign);
  expect(await signs(), "the closed sheet shows what is shared").toContain(photoSign);

  await place(page, "Permissions").click();
  await choice(open(page, "Permissions"), "Don’t allow camera").click();
  await expect(countStatus(page)).toHaveText(apps(holding("photo", "no-camera").length));
  expect(hashOf(page)).toBe("#/phone?f=photo,no-camera");
  const now = entryOf(await snapshot(page));
  expect([now.id, now.idx, now.length], "choosing adds no history entry").toEqual([entry.id, entry.idx, entry.length]);

  await choice(open(page, "Permissions"), "Don’t allow camera").click();
  expect(hashOf(page)).toBe("#/phone?f=photo");
  await page.keyboard.press("Escape");
  await phrase(page, /^accepts? a photo you share, remove$/).click();
  await expect.poll(() => hashOf(page)).toBe("#/phone");
  expect(await signs()).not.toContain(photoSign);
});

test("a place is put away by a press outside it, and is no step for Back", async ({ page }) => {
  await launch(page, "#/");
  await main(page).getByRole("link", { name: "What should the app do?", exact: true }).click();
  await place(page, "On the home screen").click();
  await expect(open(page, "On the home screen")).toBeFocused();
  await main(page).getByRole("heading", { level: 1 }).click();
  await expect(open(page, "On the home screen")).toHaveCount(0);
  await place(page, "On the home screen").click();
  await back(page);
  expect(hashOf(page)).toBe("#/");
});

test("an app in a place opens its details, and closing them leaves the place open", async ({ page }) => {
  await launch(page, "#/phone?f=photo");
  await place(page, "When you share").click();
  const app = open(page, "When you share").getByRole("list", { name: "Apps" }).getByRole("link").first();
  const name = await app.innerText();
  await app.click();
  await expect(sheet(page)).toBeVisible();
  await expect(sheet(page).getByRole("heading", { level: 2 }).first()).toContainText(name.trim());
  await page.keyboard.press("Escape");
  await expect(sheet(page)).toBeHidden();
  await expect(open(page, "When you share")).toBeVisible();
  await expect(app).toBeFocused();
  expect(hashOf(page)).toBe("#/phone?f=photo");
});

test("the address holds the choices: a reload, another window and a launch with no address show the same", async ({ page, context }) => {
  await launch(page, "#/phone?f=photo,no-camera");
  const text = apps(holding("photo", "no-camera").length);
  await expect(countStatus(page)).toHaveText(text);
  await page.reload();
  await ready(page);
  await expect(countStatus(page)).toHaveText(text);
  const other = await context.newPage();
  await other.goto(page.url());
  await ready(other);
  await expect(countStatus(other)).toHaveText(text);
  await other.close();
  const resumed = await context.newPage();
  await resumed.goto("/");
  await ready(resumed);
  await expect.poll(() => hashOf(resumed)).toBe("#/phone?f=photo,no-camera");
});

test("one press leads to the ordinary list with the same choices, and one back; Back then leaves both", async ({ page }) => {
  await launch(page, "#/");
  await main(page).getByRole("link", { name: "What should the app do?", exact: true }).click();
  await place(page, "When you share").click();
  await choice(open(page, "When you share"), "Accepts photos").click();
  await page.keyboard.press("Escape");
  const ids = await renderedRowIds(page);
  await main(page).getByRole("link", { name: "Show as a list", exact: true }).click();
  expect(hashOf(page)).toBe("#/all?f=photo");
  await expect(countStatus(page)).toHaveText(apps(holding("photo").length));
  expect(await renderedRowIds(page)).toEqual(ids);
  await main(page).getByRole("link", { name: "Show on a phone", exact: true }).click();
  expect(hashOf(page)).toBe("#/phone?f=photo");
  await expect(place(page, "When you share")).toBeVisible();
  await back(page);
  expect(hashOf(page)).toBe("#/");
});

test("a place nothing matches says 0; it can be pressed only while it holds a choice", async ({ page }) => {
  const tokens = ["wallpaper", "keyboard"];
  test.skip(holding(...tokens).length > 0, "an app has both");
  await launch(page, `#/phone?f=${tokens.join(",")}`);
  await expect(main(page).getByRole("status").filter({ hasText: "No apps" })).toBeVisible();
  const empty = place(page, "When you share");
  await expect(empty).toHaveAccessibleName("When you share, 0 apps");
  await expect(picture(page, "When you share").getByText("0", { exact: true })).toBeVisible();
  await expect(empty).toBeDisabled();
  await place(page, "When you type").click();
  await choice(open(page, "When you type"), "Its own keyboard").click();
  await expect(countStatus(page)).toHaveText(apps(holding("wallpaper").length));
});

test("by keyboard alone: reach a place, open it, choose, close it, and the focus comes back", async ({ page }) => {
  await launch(page, "#/phone");
  const tabTo = async (target: Locator): Promise<void> => {
    for (let press = 0; press < 40 && !(await target.evaluate((element) => element === document.activeElement)); press += 1) await page.keyboard.press("Tab");
    await expect(target).toBeFocused();
  };
  await tabTo(place(page, "Permissions"));
  await page.keyboard.press("Enter");
  await expect(open(page, "Permissions")).toBeFocused();
  await tabTo(choice(open(page, "Permissions"), "Don’t allow camera"));
  await page.keyboard.press("Space");
  await expect(choice(open(page, "Permissions"), "Don’t allow camera")).toBeFocused();
  await expect(countStatus(page)).toHaveText(apps(holding("no-camera").length));
  await page.keyboard.press("Escape");
  await expect(place(page, "Permissions")).toBeFocused();
  await tabTo(phrase(page, /^never asks? for the camera, remove$/));
  await page.keyboard.press("Enter");
  await expect.poll(() => hashOf(page)).toBe("#/phone");
  await expect(page.locator(":focus"), "the focus is not lost with the sentence").toHaveCount(1);
});

test("the whole phone and the question fit the first view, every target is 44 px, and nothing scrolls sideways", async ({ page }) => {
  const sizes = isWide(page) ? [[1280, 800], [1440, 900], [1920, 1080]] as const : [[390, 844], [384, 688], [320, 640]] as const;
  for (const [width, height] of sizes) {
    await page.setViewportSize({ width, height });
    await launch(page, "#/phone");
    const floor = isWide(page) ? height : (await page.getByRole("navigation", { name: "Primary" }).boundingBox())?.y ?? 0;
    for (const name of Object.keys(PLACES) as PlaceName[]) {
      const box = await place(page, name).boundingBox();
      expect(Math.min(box?.width ?? 0, box?.height ?? 0), `${name} at ${width}`).toBeGreaterThanOrEqual(44);
      expect((box?.y ?? Infinity) + (box?.height ?? 0), `${name} ends in the first view at ${width}`).toBeLessThanOrEqual(floor);
    }
    expect(await sideways(page), `${width} px`).toBeLessThanOrEqual(0);
    for (const name of Object.keys(PLACES) as PlaceName[]) {
      await place(page, name).click();
      for (const control of await open(page, name).getByRole("button").all()) {
        const box = await control.boundingBox();
        expect(Math.round(Math.min(box?.width ?? 0, box?.height ?? 0)), `${await control.getAttribute("aria-label")} at ${width}`).toBeGreaterThanOrEqual(44);
      }
      expect(await open(page, name).evaluate((panel) => panel.scrollHeight - panel.clientHeight), `${name} needs no scrolling at ${width}`).toBeLessThanOrEqual(0);
      expect(await sideways(page), `${name} open at ${width}`).toBeLessThanOrEqual(0);
      await page.keyboard.press("Escape");
    }
  }
});

test("the focus is never lost: a choice that now holds nothing keeps it, and a place that cannot take it back gives it to the page", async ({ page }) => {
  test.skip(holding("wallpaper", "keyboard").length > 0 || holding("wallpaper").length === 0, "needs a wallpaper app that is no keyboard");
  await launch(page, "#/phone?f=wallpaper,keyboard");
  await place(page, "When you type").click();
  const own = choice(open(page, "When you type"), "Its own keyboard");
  await own.click();
  await expect(own).toHaveAttribute("aria-disabled", "true");
  await expect(own).toBeFocused();
  await own.click({ force: true });
  expect(hashOf(page)).toBe("#/phone?f=wallpaper");
  await page.keyboard.press("Escape");
  await expect(open(page, "When you type")).toHaveCount(0);
  await expect(page.locator(":focus")).toHaveCount(1);
});

test("in a browser without close watchers, Back and the controls outside a place each do one thing", async ({ page }) => {
  await page.addInitScript(() => { delete (window as { CloseWatcher?: unknown }).CloseWatcher; });
  await launch(page, "#/");
  await main(page).getByRole("link", { name: "What should the app do?", exact: true }).click();
  await place(page, "Permissions").click();
  await page.evaluate(() => history.back());
  await expect(open(page, "Permissions")).toHaveCount(0);
  expect(hashOf(page)).toBe("#/phone");
  await place(page, "Permissions").click();
  await main(page).getByRole("button", { name: /^Filters/ }).click();
  await expect(page.getByRole("dialog", { name: "Filters" })).toBeVisible();
  await page.waitForTimeout(200);
  await page.evaluate(() => history.back());
  await expect(page.getByRole("dialog", { name: "Filters" })).toBeHidden();
  await expect(open(page, "Permissions")).toHaveCount(0);
  expect(hashOf(page)).toBe("#/phone");
  await place(page, "Permissions").click();
  await main(page).getByRole("button", { name: "Back", exact: true }).click();
  await expect.poll(() => hashOf(page)).toBe("#/");
  await page.waitForTimeout(200);
  expect(hashOf(page)).toBe("#/");
});

test("with an app's details on show, Escape closes the place opened last, then the details", async ({ page }) => {
  test.skip(!isWide(page), "wide layout");
  await launch(page, "#/phone");
  await appRows(page).first().click();
  await expect(sheet(page)).toBeVisible();
  await place(page, "Permissions").click();
  await page.keyboard.press("Escape");
  await expect(open(page, "Permissions")).toHaveCount(0);
  await expect(sheet(page)).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(sheet(page)).toBeHidden();
});

test("on a wide screen the phone stays in view while the list scrolls, and leaves room for an app's details", async ({ page }) => {
  test.skip(!isWide(page), "wide layout");
  await launch(page, "#/phone");
  await page.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight));
  await expect(place(page, "Permissions")).toBeInViewport({ ratio: 1 });
  await appRows(page).last().click();
  await expect(sheet(page)).toBeVisible();
  for (const [width, height] of [[1280, 800], [1200, 1100], [1920, 1080], [1100, 900]] as const) {
    await page.setViewportSize({ width, height });
    await expect.poll(async () => (await appRows(page).first().boundingBox())?.width, `the list at ${width} × ${height}`).toBeGreaterThan(260);
  }
});

test("a place comes from where the thing comes from, and with reduced motion it is simply there", async ({ page }) => {
  await launch(page, "#/phone");
  const duration = async (): Promise<number> => {
    await place(page, "In the quick settings").click();
    const seconds = await open(page, "In the quick settings").evaluate((panel) => Number.parseFloat(getComputedStyle(panel).animationDuration));
    await page.keyboard.press("Escape");
    return seconds;
  };
  const moving = await duration();
  expect(moving).toBeGreaterThan(0.05);
  expect(moving).toBeLessThanOrEqual(0.25);
  await page.emulateMedia({ reducedMotion: "reduce" });
  expect(await duration()).toBeLessThan(0.001);
});

test("a build without the part has no door, and the address says so and leads on", async ({ page }) => {
  const manifest = JSON.parse(JSON.stringify(build.manifest)) as typeof build.manifest;
  manifest.files = manifest.files.filter((file) => file.role !== "packages");
  await page.route(`**/data/${build.version.manifest}`, (route) => route.fulfill({ json: manifest }));
  await launch(page, "#/");
  await expect(main(page).getByRole("link", { name: "What should the app do?" })).toHaveCount(0);
  await launch(page, "#/all");
  await expect(main(page).getByRole("link", { name: "Show on a phone" })).toHaveCount(0);
  await launch(page, "#/phone");
  await expect(main(page).getByText("This catalog doesn’t say what its apps do")).toBeVisible();
  await main(page).getByRole("link", { name: "See all apps", exact: true }).click();
  expect(hashOf(page)).toBe("#/all");
});

for (const scheme of ["dark", "light"] as const) {
  test(`axe, ${scheme} theme: the phone and every place in it have no serious violation`, async ({ page }) => {
    await page.emulateMedia({ colorScheme: scheme, reducedMotion: "reduce" });
    await launch(page, "#/phone?f=photo,no-camera");
    const check = async (where: string): Promise<void> => {
      const { violations } = await new AxeBuilder({ page }).analyze();
      expect(violations.filter(({ impact }) => impact === "serious" || impact === "critical").map(({ id, nodes }) => `${id}: ${nodes.slice(0, 3).map((node) => `${node.target.join(" ")} ${node.failureSummary}`).join("; ")}`), where).toEqual([]);
    };
    await check("closed");
    for (const name of Object.keys(PLACES) as PlaceName[]) {
      if (await place(page, name).isDisabled()) continue;
      await place(page, name).click();
      await check(name);
      await page.keyboard.press("Escape");
    }
  });
}
