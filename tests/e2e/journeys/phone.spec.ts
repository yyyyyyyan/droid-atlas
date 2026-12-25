/**
 * The drawn phone: a place is pressed, a choice is made in it, and the list
 * beside or below it follows. Counts are compared with counts made here from
 * the build's own files (`lib/catalog.ts`).
 */

import AxeBuilder from "@axe-core/playwright";
import type { Locator, Page } from "@playwright/test";
import { appRows, back, countStatus, entryOf, hashOf, isWide, launch, launchAnew, ready, renderedRowIds, sheet, snapshot } from "../lib/app.ts";
import { hasAbility, isLink, packagesOf } from "../lib/catalog.ts";
import { expect, test } from "../lib/fixtures.ts";
import { build, needs, SYNTHETIC } from "../lib/pick.ts";

const APPS = build.apps.filter((app) => !isLink(app));
const holding = (...tokens: string[]): string[] => APPS.filter((app) => tokens.every((token) => hasAbility(app, token))).map((app) => app.id);
const inAnyOf = (tokens: readonly string[]): Set<string> => new Set(APPS.filter((app) => tokens.some((token) => hasAbility(app, token))).map((app) => app.id));
const apps = (count: number): string => `${count.toLocaleString("en")} ${count === 1 ? "app" : "apps"}`;

/** Every place, in reading order, with the choices it holds and their names, written out. */
const PLACES = {
  "In the quick settings": { tile: "A switch" },
  Automation: { tasker: "Works with Tasker" },
  "On the home screen": { widget: "A widget", shortcuts: "Shortcuts when you hold its icon", home: "Replaces the home screen", wallpaper: "A live wallpaper" },
  Permissions: { "no-location": "Don’t allow location", "no-camera": "Don’t allow camera", "no-microphone": "Don’t allow microphone", "no-contacts": "Don’t allow contacts", "no-internet": "No internet", "no-permissions": "No permissions but its own" },
  "When you share": { photo: "Accepts photos", text: "Accepts text", video: "Accepts videos", sound: "Accepts sound files", document: "Accepts PDFs" },
  "When you type": { selection: "Acts on text you select", passwords: "Fills in your passwords", keyboard: "Its own keyboard" },
  "On a TV or in a car": { tv: "TV", car: "Android Auto" },
} as const;
type PlaceName = keyof typeof PLACES;
const NAMES = Object.keys(PLACES) as PlaceName[];

/* The readings that answer for most choices arrive over days, so a place can be without an app on a good day. */
const held = (tokens: readonly string[]): string[] => tokens.filter((token) => holding(token).length > 0);
const lives = (name: PlaceName): boolean => held(Object.keys(PLACES[name])).length > 0;

interface Some { name: PlaceName; token: string; label: string }

/** A place on the phone with apps and a choice in it, one of those preferred where they have some. The permission dialog is none: its middle is a choice of its own. */
function some(...preferred: string[]): Some | null {
  const all = NAMES.filter((name) => name !== "Permissions" && name !== "On a TV or in a car").flatMap((name) => Object.entries(PLACES[name]).map(([token, label]): Some => ({ name, token, label })));
  const found = all.filter(({ token }) => holding(token).length > 0);
  return preferred.flatMap((token) => found.filter((one) => one.token === token))[0] ?? found[0] ?? null;
}

/** Two choices of different places that some apps have each and no app has both. */
function apart(): [Some, Some] | null {
  const all = ["wallpaper", "keyboard", "tile", "tasker", "widget", "shortcuts", "home", "selection", "passwords"].flatMap((token) => some(token)?.token === token ? [some(token) as Some] : []);
  return all.flatMap((one) => all.map((two): [Some, Some] => [one, two])).find(([one, two]) => one.name !== two.name && holding(one.token, two.token).length === 0) ?? null;
}

/** How many of these apps have one of the choices, or that nobody can say: none is known to, and of one the packages leave it open. */
function counted(ids: readonly string[], tokens: readonly string[], none = "0 apps", open = "not known"): string {
  const answers = packagesOf(build);
  const count = ids.filter((id) => inAnyOf(tokens).has(id)).length;
  if (count > 0) return apps(count);
  return ids.some((id) => tokens.some((token) => answers?.[id]?.unknown.includes(token) ?? true)) ? open : none;
}

const main = (page: Page): Locator => page.getByRole("main");
const place = (page: Page, name: PlaceName): Locator => main(page).getByRole("button", { name: new RegExp(`^${name}, ([\\d,]+ apps?|not known)$`) });
/** The picture of a place, which assistive technology is not given. */
const picture = (page: Page, name: PlaceName): Locator => main(page).getByRole("listitem", { includeHidden: true }).filter({ has: page.getByRole("button", { name: new RegExp(`^${name}, `), includeHidden: true }) });
const open = (page: Page, name: PlaceName): Locator => main(page).getByRole("region", { name, exact: true });
const choice = (panel: Locator, label: string): Locator => panel.getByRole("button", { name: new RegExp(`^${label} ([\\d,]+|Not known)$`) });
const phrase = (page: Page, words: RegExp): Locator => main(page).getByRole("button", { name: words });
/** Presses the closed permission dialog above its answer, which is a choice of its own. */
const openPermissions = (page: Page): Promise<void> => place(page, "Permissions").click({ position: { x: 30, y: 12 } });
const sideways = (page: Page): Promise<number> => page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);

test.beforeEach(() => {
  needs(packagesOf(build) !== null, "packages part");
  if (SYNTHETIC) expect(NAMES.filter((name) => !lives(name)), "places without an app").toEqual([]);
});

test("one door on Explore leads to the phone, and Back returns", async ({ page }) => {
  await launch(page, "#/");
  await main(page).getByRole("link", { name: /^What should the app do\?/ }).click();
  expect(hashOf(page)).toBe("#/phone");
  await expect(main(page).getByRole("heading", { level: 1, name: "What should the app do?" })).toBeVisible();
  await back(page);
  expect(hashOf(page)).toBe("#/");
});

test("the places are a list of buttons in reading order, each with the count of the catalog's files", async ({ page }) => {
  await launch(page, "#/phone");
  const names = await main(page).getByRole("list", { name: /^Places/ }).getByRole("button", { name: / (apps?|not known)$/ }).evaluateAll((buttons) => buttons.map((button) => button.getAttribute("aria-label")));
  expect(names).toEqual(Object.entries(PLACES).map(([name, tokens]) => `${name}, ${counted(holding(), Object.keys(tokens))}`));
});

/** What the drawing shows of a place, with the choices its count is of: the television and the car each say their own. */
const drawnIn = (page: Page, name: PlaceName, tokens: Record<string, string>): [Locator, string[]][] => (name === "On a TV or in a car"
  ? [[picture(page, name).locator(".ph-tv"), ["tv"]], [picture(page, name).locator(".ph-car"), ["car"]]]
  : [[picture(page, name).locator(".ph-draw"), Object.keys(tokens)]]);

test("the drawing says in words that its places are pressed, and how many apps each holds, before and after a choice", async ({ page }) => {
  for (const chosen of [[], held(["photo", "no-internet"]).slice(0, 1)]) {
    await launch(page, `#/phone${chosen.length > 0 ? `?f=${chosen.join(",")}` : ""}`);
    await expect(main(page).getByText("Press a place, then choose what it does there", { exact: true })).toBeInViewport({ ratio: 1 });
    for (const [name, tokens] of Object.entries(PLACES) as [PlaceName, Record<string, string>][]) {
      for (const [drawn, ones] of drawnIn(page, name, tokens)) {
        await expect(drawn.getByText(counted(holding(...chosen), ones, "No apps", "Not known"), { exact: true }), `${name}, ${chosen.join(" ") || "nothing"} chosen`).toBeVisible();
      }
    }
  }
});

test("an app in a closed place is shown whole or not at all, and never over the name", async ({ page }) => {
  for (const [width, height] of isWide(page) ? [[1024, 600], [1440, 900]] as const : [[320, 568], [360, 640], [390, 844]] as const) {
    await page.setViewportSize({ width, height });
    await launch(page, "#/phone");
    const cut = await page.locator(".ph-screen .ph-line").evaluateAll((lines) => lines.flatMap((line) => {
      const name = line.querySelector(".ph-label")?.getBoundingClientRect();
      const room = line.querySelector(".ph-apps")?.getBoundingClientRect();
      if (!name || !room) return [];
      return [...line.querySelectorAll(".ph-apps > *")].map((app) => app.getBoundingClientRect())
        .filter((box) => box.top < room.bottom && (box.bottom > room.bottom + 1 || box.left < name.right || box.right > room.right + 1))
        .map(() => line.textContent ?? "");
    }));
    expect(cut, `${width} × ${height}`).toEqual([]);
  }
});

test("a closed place holds nothing that looks pressed and is not: its name, its count, two of its apps and the sign that it opens", async ({ page }) => {
  await launch(page, "#/phone");
  for (const name of NAMES) {
    const drawn = picture(page, name).locator(".ph-draw");
    /* An app without an icon stands there as its initials. */
    const words = await drawn.locator("span, small").filter({ hasNot: page.locator("span, small, svg, img") }).filter({ hasText: /./ }).evaluateAll((all) => all.filter((one) => !one.closest(".ph-apps")).map((one) => one.textContent));
    expect(words.length, `${name}: ${words.join(", ")}`).toBe(name === "On a TV or in a car" ? 4 : 2);
    expect(await drawn.locator(".ph-apps > *").count(), name).toBeLessThanOrEqual(name === "On a TV or in a car" ? 6 : 2);
  }
  await expect(main(page).getByText(/^\d+:\d\d$/), "no clock, so it is not taken for a real screen").toHaveCount(0);
});

test("every choice in every place has the count of the catalog's files", async ({ page }) => {
  await launch(page, "#/phone");
  for (const [name, tokens] of Object.entries(PLACES) as [PlaceName, Record<string, string>][]) {
    if (!lives(name)) {
      await expect(place(page, name)).toBeDisabled();
      continue;
    }
    await place(page, name).click({ position: { x: 20, y: 12 } });
    for (const [token, label] of Object.entries(tokens)) {
      await expect(choice(open(page, name), label), token).toHaveAccessibleName(`${label} ${counted(holding(), [token], "0", "Not known").replace(/ apps?$/, "")}`);
    }
    await open(page, name).getByRole("button", { name: "Close", exact: true }).click();
    await expect(open(page, name)).toHaveCount(0);
    await expect(place(page, name)).toBeFocused();
  }
});

test("press a place and choose: the count, the list and the drawing follow, and the choice is taken back in either place", async ({ page }) => {
  needs(holding("photo", "no-camera").length > 0, "app that accepts a photo and never asks for the camera");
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

  await openPermissions(page);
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
  const one = some("widget");
  needs(one !== null, "app in a place on the phone");
  if (!one) return;
  await launch(page, "#/");
  await main(page).getByRole("link", { name: /^What should the app do\?/ }).click();
  await place(page, one.name).click();
  await expect(open(page, one.name)).toBeFocused();
  await main(page).getByRole("heading", { level: 1 }).click();
  await expect(open(page, one.name)).toHaveCount(0);
  await place(page, one.name).click();
  await back(page);
  expect(hashOf(page)).toBe("#/");
});

test("on a wide screen, a press on the television or the car opens it at once while another place is open", async ({ page }) => {
  test.skip(!isWide(page), "on a phone an open place covers them");
  const one = some("widget");
  needs(one !== null && lives("On a TV or in a car"), "app on a TV or in a car, and one on the phone");
  if (!one) return;
  await launch(page, "#/phone");
  await place(page, one.name).click();
  await place(page, "On a TV or in a car").click();
  await expect(open(page, "On a TV or in a car")).toBeVisible();
  await expect(open(page, one.name)).toHaveCount(0);
});

test("a place listens for Escape from its first frame, on a slow processor too", async ({ page }) => {
  const one = some("photo");
  needs(one !== null, "app in a place on the phone");
  if (!one) return;
  await launch(page, "#/phone");
  const client = await page.context().newCDPSession(page);
  await client.send("Emulation.setCPUThrottlingRate", { rate: 6 });
  await place(page, one.name).focus();
  await page.keyboard.press("Enter");
  await page.keyboard.press("Escape");
  await expect(place(page, one.name)).toBeFocused();
  await expect(open(page, one.name)).toHaveCount(0);
});

test("an app in a place opens its details, and closing them leaves the place open", async ({ page }) => {
  const one = some("photo");
  needs(one !== null, "app in a place on the phone");
  if (!one) return;
  await launch(page, `#/phone?f=${one.token}`);
  await place(page, one.name).click();
  const app = open(page, one.name).getByRole("list", { name: "Apps" }).getByRole("link").first();
  const name = await app.innerText();
  await app.click();
  await expect(sheet(page)).toBeVisible();
  await expect(sheet(page).getByRole("heading", { level: 2 }).first()).toContainText(name.trim());
  await page.keyboard.press("Escape");
  await expect(sheet(page)).toBeHidden();
  await expect(open(page, one.name)).toBeVisible();
  await expect(app).toBeFocused();
  expect(hashOf(page)).toBe(`#/phone?f=${one.token}`);
});

test("the address holds the choices: a reload, another window and a launch with no address show the same", async ({ page, context }) => {
  const pair = [["photo", "no-camera"], ...NAMES.flatMap((name) => Object.keys(PLACES[name])).flatMap((one) => Object.keys(PLACES.Permissions).map((two) => [one, two]))].find(([one = "", two = ""]) => one !== two && !one.startsWith("no-") && holding(one, two).length > 0);
  needs(pair !== undefined, "app with an ability that never asks for something");
  if (!pair) return;
  const address = `#/phone?f=${pair.join(",")}`;
  await launch(page, address);
  const text = apps(holding(...pair).length);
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
  await expect.poll(() => hashOf(resumed)).toBe(address);
});

test("one press leads to the ordinary list with the same choices, and one back; Back then leaves both", async ({ page }) => {
  const one = some("photo");
  needs(one !== null, "app in a place on the phone");
  if (!one) return;
  await launch(page, "#/");
  await main(page).getByRole("link", { name: /^What should the app do\?/ }).click();
  await place(page, one.name).click();
  await choice(open(page, one.name), one.label).click();
  await page.keyboard.press("Escape");
  const ids = await renderedRowIds(page);
  await main(page).getByRole("link", { name: "Show as a list", exact: true }).click();
  expect(hashOf(page)).toBe(`#/all?f=${one.token}`);
  await expect(countStatus(page)).toHaveText(apps(holding(one.token).length));
  /* How many rows are rendered follows from where the list stands on the page; which come first does not. */
  const listed = await renderedRowIds(page);
  const common = Math.min(listed.length, ids.length);
  expect(common).toBeGreaterThan(0);
  expect(listed.slice(0, common)).toEqual(ids.slice(0, common));
  await main(page).getByRole("link", { name: "Show on a phone", exact: true }).click();
  expect(hashOf(page)).toBe(`#/phone?f=${one.token}`);
  await expect(place(page, one.name)).toBeVisible();
  await back(page);
  expect(hashOf(page)).toBe("#/");
});

test("a place nothing matches says so in words; it can be pressed only while it holds a choice", async ({ page }) => {
  const two = apart();
  needs(two !== null, "two choices no app has together");
  if (!two) return;
  const [one, other] = two;
  await launch(page, `#/phone?f=${one.token},${other.token}`);
  await expect(main(page).getByRole("status").filter({ hasText: "No apps" })).toBeVisible();
  const empty = place(page, "When you share");
  await expect(empty).toHaveAccessibleName("When you share, 0 apps");
  await expect(picture(page, "When you share").getByText("No apps", { exact: true })).toBeVisible();
  await expect(picture(page, "On a TV or in a car").getByText("No apps", { exact: true })).toHaveCount(2);
  await expect(picture(page, "Permissions").getByText("No apps", { exact: true })).toBeVisible();
  await expect(empty).toBeDisabled();
  await place(page, other.name).click();
  await choice(open(page, other.name), other.label).click();
  await expect(countStatus(page)).toHaveText(apps(holding(one.token).length));
});

test("every place says its name in the drawing, and the permission dialog its one answer", async ({ page }) => {
  await launch(page, "#/phone");
  const said: [PlaceName, string[]][] = [["In the quick settings", ["Quick settings"]], ["Automation", ["Automation"]], ["On the home screen", ["Home screen"]], ["When you share", ["Share"]], ["When you type", ["Keyboard"]], ["Permissions", ["Permissions", "No internet"]], ["On a TV or in a car", ["TV", "Car"]]];
  for (const [name, words] of said) {
    if ((await place(page, name).isDisabled()) && name !== "On a TV or in a car") continue;
    for (const word of words) await expect(picture(page, name).getByText(word, { exact: true }), name).toBeVisible();
  }
});

test("no internet is chosen and taken back on the closed phone, in one press each, and the rest of the dialog still opens the place", async ({ page }) => {
  needs(holding("no-internet").length > 0, "app that never asks for the internet");
  await launch(page, "#/phone");
  const answer = choice(main(page).getByRole("list", { name: "Places on a phone" }), "No internet");
  await expect(answer).toHaveAttribute("aria-pressed", "false");
  await answer.click();
  await expect.poll(() => hashOf(page)).toBe("#/phone?f=no-internet");
  await expect(answer).toHaveAttribute("aria-pressed", "true");
  await expect(answer, "the press leaves the focus where it was").toBeFocused();
  await expect(open(page, "Permissions"), "nothing opened").toHaveCount(0);
  await expect(countStatus(page)).toHaveText(apps(holding("no-internet").length));
  await answer.click();
  await expect.poll(() => hashOf(page)).toBe("#/phone");
  const box = await place(page, "Permissions").boundingBox();
  await page.mouse.click((box?.x ?? 0) + (box?.width ?? 0) / 2, (box?.y ?? 0) + 14);
  await expect(open(page, "Permissions")).toBeVisible();
});

test("an app stands in one closed place while that place has others to show", async ({ page }) => {
  await launch(page, "#/phone");
  const shelves = await Promise.all((Object.entries(PLACES) as [PlaceName, Record<string, string>][]).flatMap(([name, tokens]) => drawnIn(page, name, tokens)).map(async ([drawn, tokens]) => ({
    tokens,
    shown: await drawn.locator("img").evaluateAll((all) => (all as HTMLImageElement[]).map((image) => image.src.split("/").pop() ?? "")),
  })));
  const all = shelves.flatMap(({ shown }) => shown);
  /* Two apps can have one picture, as a fork and its original may; only a picture of a single app tells which app stands there. */
  const owners = Map.groupBy(build.apps.filter((app) => app.atlas.icon !== null), (app) => app.atlas.icon?.split("/").pop() ?? "");
  const again = all.filter((src, at) => all.indexOf(src) !== at && owners.get(src)?.length === 1);
  for (const src of again) {
    const left = shelves.filter(({ shown }) => shown.includes(src)).map(({ tokens }) => {
      const ids = inAnyOf(tokens);
      return [...owners].filter(([icon, apps]) => !all.includes(icon) && apps.some((app) => ids.has(app.id))).length;
    });
    expect(Math.min(...left), `${owners.get(src)?.[0]?.id} stands twice, so one of the places has no other left`).toBe(0);
  }
});

test("the television and the car stand whole beside the phone, at every width", async ({ page }) => {
  const widths = isWide(page) ? [1280, 1440, 1920] : [320, 360, 390];
  for (const width of widths) {
    await page.setViewportSize({ width, height: isWide(page) ? 800 : 740 });
    await launch(page, "#/phone");
    const phone = await page.locator(".ph").boundingBox();
    const boxes = await picture(page, "On a TV or in a car").locator(".ph-tv, .ph-car, .ph-glass, .ph-car svg").evaluateAll((all) => all.map((part) => part.getBoundingClientRect()).filter((box) => box.width > 0).map(({ left, right }) => ({ left, right })));
    expect(boxes.length).toBeGreaterThanOrEqual(4);
    for (const box of boxes) {
      expect(box.right, `right edge at ${width} px`).toBeLessThanOrEqual(width);
      expect(box.left, `clear of the phone at ${width} px`).toBeGreaterThanOrEqual((phone?.x ?? 0) + (phone?.width ?? 0));
    }
  }
});

test("on a phone, a choice brings a button above the bottom bar that leads to the sentence and goes once the list is there", async ({ page }) => {
  test.skip(isWide(page), "phone layout");
  needs(holding("no-camera").length > 0, "app that never asks for the camera");
  await page.emulateMedia({ reducedMotion: "reduce" });
  await launch(page, "#/phone");
  const show = main(page).getByRole("button", { name: /^Show [\d,]+ apps?$/ });
  await expect(place(page, "Permissions")).toBeVisible();
  await expect(show, "nothing chosen, nothing to show").toHaveCount(0);
  await openPermissions(page);
  await choice(open(page, "Permissions"), "Don’t allow camera").click();
  const count = holding("no-camera").length;
  await expect(show, "while the place is open").toHaveText(`Show ${apps(count)}`);
  const button = await show.boundingBox();
  const nav = await page.getByRole("navigation", { name: "Primary" }).boundingBox();
  expect((nav?.y ?? 0) - ((button?.y ?? 0) + (button?.height ?? 0)), "directly above the bottom bar").toBeLessThan(12);
  expect((nav?.y ?? 0) - ((button?.y ?? 0) + (button?.height ?? 0))).toBeGreaterThanOrEqual(0);
  const hit = await show.evaluate((element) => { const box = element.getBoundingClientRect(); return element.contains(document.elementFromPoint(box.x + box.width / 2, box.y + box.height / 2)); });
  expect(hit, "nothing lies over it").toBe(true);
  const line = await main(page).getByRole("status").boundingBox();
  expect(line?.y ?? 0, "the sentence is not seen in part above it").toBeGreaterThanOrEqual((button?.y ?? 0) - 4);
  await expect(main(page).getByRole("status").filter({ hasText: apps(count) }), "the count is announced once").toHaveCount(1);
  await show.click();
  await expect(open(page, "Permissions")).toHaveCount(0);
  const top = (): Promise<number> => main(page).getByRole("status").evaluate((sentence) => sentence.getBoundingClientRect().top);
  await expect.poll(top).toBeLessThan(40);
  await expect.poll(top).toBeGreaterThanOrEqual(0);
  await expect(show).toHaveCount(0);
  await expect(page.locator(":focus")).toHaveCount(1);
  await page.evaluate(() => window.scrollTo(0, 0));
  await expect(show).toBeVisible();
});

test("with one app in the list, the way to it still goes once the sentence is at the top of a tall phone", async ({ page }) => {
  test.skip(isWide(page), "phone layout");
  const tokens = Object.values(PLACES).flatMap((all) => Object.keys(all));
  const found = tokens.flatMap((one) => tokens.map((two) => [one, two] as const)).find(([one, two]) => one < two && holding(one, two).length === 1);
  needs(found !== undefined, "two choices that leave one app");
  await page.setViewportSize({ width: 412, height: 915 });
  await launch(page, `#/phone?f=${found?.join(",")}`);
  const show = main(page).getByRole("button", { name: "Show 1 app", exact: true });
  await show.click();
  await expect(show).toHaveCount(0);
  await expect(appRows(page).first()).toBeInViewport({ ratio: 1 });
});

test("the choices that have no button in Android's dialog are worded as in the list", async ({ page }) => {
  needs(lives("Permissions"), "app that never asks for something");
  await launch(page, "#/phone");
  await openPermissions(page);
  for (const words of ["No internet", "No permissions but its own"]) await expect(open(page, "Permissions").getByText(words, { exact: true })).toBeVisible();
});

test("a place whose choice is made says how many apps it holds when it shows fewer, and leads to all of them", async ({ page }) => {
  needs(holding("text").length > 0, "app that accepts text");
  await page.emulateMedia({ reducedMotion: "reduce" });
  await launch(page, "#/phone?f=text");
  await place(page, "When you share").click();
  const count = holding("text").length;
  const links = open(page, "When you share").getByRole("list", { name: "Apps" }).getByRole("link");
  await expect.poll(() => links.count()).toBeGreaterThan(0);
  const all = open(page, "When you share").getByRole("button", { name: `All ${apps(count)}`, exact: true });
  await expect(all).toHaveCount((await links.count()) < count ? 1 : 0);
  if ((await all.count()) === 1) {
    await all.click();
    await expect(open(page, "When you share")).toHaveCount(0);
    await expect(main(page).getByRole("status")).toBeInViewport();
    expect(hashOf(page)).toBe("#/phone?f=text");
  }
});

test("the home screen counts the app drawn as the widget among all of its apps", async ({ page }) => {
  needs(holding("widget").length > 0, "app with a widget");
  await launch(page, "#/phone?f=widget");
  await place(page, "On the home screen").click();
  const said = open(page, "On the home screen").getByRole("button", { name: /^All / });
  await expect.poll(() => open(page, "On the home screen").getByRole("link").count()).toBeGreaterThan(0);
  if ((await said.count()) > 0) await expect(said).toHaveText(`All ${apps(holding("widget").length)}`);
});

test("a place with one choice leads to all of its apps by making it", async ({ page }) => {
  needs(holding("tile").length > 0, "app with a switch");
  await page.emulateMedia({ reducedMotion: "reduce" });
  await launch(page, "#/phone");
  await place(page, "In the quick settings").click();
  const switches = open(page, "In the quick settings").getByRole("button", { name: `All ${apps(holding("tile").length)}`, exact: true });
  await expect.poll(() => open(page, "In the quick settings").getByRole("list", { name: "Apps" }).getByRole("link").count()).toBeGreaterThan(0);
  const drawn = await open(page, "In the quick settings").getByRole("list", { name: "Apps" }).getByRole("link").count();
  await expect(switches).toHaveCount(drawn < holding("tile").length ? 1 : 0);
  if (drawn === holding("tile").length) return;
  await switches.click();
  await expect.poll(() => hashOf(page), "the place's one choice makes the list hold these apps").toBe("#/phone?f=tile");
  await expect(countStatus(page)).toHaveText(apps(holding("tile").length));
});

test("on a tablet the words and icons of the closed places grow with the drawing", async ({ page }) => {
  test.skip(isWide(page), "phone layout");
  const one = some("tasker");
  needs(one !== null, "app in a place on the phone");
  if (!one) return;
  const measured: number[][] = [];
  for (const [width, height] of [[390, 844], [820, 1180]] as const) {
    await page.setViewportSize({ width, height });
    await launch(page, "#/phone");
    const drawing = picture(page, one.name);
    const [box, name, icon, answer] = await Promise.all([page.locator(".ph"), drawing.locator(".ph-label > span"), drawing.locator(".ph-apps > *").first(), page.locator(".is-direct")].map((part) => part.boundingBox()));
    measured.push([name, icon, answer].map((part) => (part?.height ?? 0) / (box?.height ?? 1)));
  }
  const [phone = [], tablet = []] = measured;
  for (const [at, share] of tablet.entries()) expect(share, `part ${at} of the drawing's height`).toBeGreaterThan((phone[at] ?? 0) * 0.8);
});

test("a chosen button says so with a sign beside its color, at every width", async ({ page }) => {
  test.setTimeout(180_000);
  const widths = isWide(page) ? [[1024, 600], [1440, 900]] as const : [[320, 568], [340, 700], [390, 844], [820, 1180]] as const;
  const faults: string[] = [];
  for (const [width, height] of widths) {
    await page.setViewportSize({ width, height });
    for (const [name, tokens] of Object.entries(PLACES) as [PlaceName, Record<string, string>][]) {
      const possible = Object.entries(tokens).filter(([token]) => holding(token).length > 0);
      if (possible.length === 0) continue;
      await launchAnew(page, `#/phone?f=${possible.map(([token]) => token).join(",")}`);
      await place(page, name).click({ position: { x: 20, y: 12 } });
      for (const [, label] of possible) {
        const button = choice(open(page, name), label);
        await expect(button).toHaveAttribute("aria-pressed", "true");
        const sign = await button.locator("svg").first().boundingBox();
        if (!sign || sign.width < 12) faults.push(`${label} at ${width} × ${height}`);
      }
      await page.keyboard.press("Escape");
    }
  }
  expect(faults).toEqual([]);
});

test("by keyboard alone: reach a place, open it, choose, close it, and the focus comes back", async ({ page }) => {
  needs(holding("no-camera").length > 0, "app that never asks for the camera");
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
  const sizes = isWide(page) ? [[1280, 800], [1440, 900], [1920, 1080]] as const : [[390, 844], [384, 688], [320, 640], [320, 568], [320, 560]] as const;
  for (const [width, height] of sizes) {
    await page.setViewportSize({ width, height });
    await launch(page, "#/phone");
    const floor = isWide(page) ? height : (await page.getByRole("navigation", { name: "Primary" }).boundingBox())?.y ?? 0;
    for (const name of NAMES) {
      const box = await place(page, name).boundingBox();
      if (name === "Permissions") {
        const answer = await choice(main(page).getByRole("list", { name: "Places on a phone" }), "No internet").boundingBox();
        expect(answer?.height, `No internet at ${width}`).toBeGreaterThanOrEqual(44);
        expect((answer?.y ?? 0) - (box?.y ?? Infinity), `the strip that opens Permissions at ${width}`).toBeGreaterThanOrEqual(44);
      }
      expect(Math.min(box?.width ?? 0, box?.height ?? 0), `${name} at ${width}`).toBeGreaterThanOrEqual(44);
      expect((box?.y ?? Infinity) + (box?.height ?? 0), `${name} ends in the first view at ${width}`).toBeLessThanOrEqual(floor);
    }
    expect(await sideways(page), `${width} px`).toBeLessThanOrEqual(0);
    for (const name of NAMES.filter(lives)) {
      await place(page, name).click({ position: { x: 20, y: 12 } });
      for (const control of await open(page, name).getByRole("button").all()) {
        const box = await control.boundingBox();
        expect(Math.round(Math.min(box?.width ?? 0, box?.height ?? 0)), `${await control.getAttribute("aria-label")} at ${width}`).toBeGreaterThanOrEqual(44);
      }
      if (height > 600) expect(await open(page, name).evaluate((panel) => panel.scrollHeight - panel.clientHeight), `${name} needs no scrolling at ${width}`).toBeLessThanOrEqual(0);
      expect(await sideways(page), `${name} open at ${width}`).toBeLessThanOrEqual(0);
      await page.keyboard.press("Escape");
    }
  }
});

test("the focus is never lost: a choice that now holds nothing keeps it, and a place that cannot take it back gives it to the page", async ({ page }) => {
  const two = apart();
  needs(two !== null, "two choices no app has together");
  if (!two) return;
  const [one, other] = two;
  await launch(page, `#/phone?f=${one.token},${other.token}`);
  await place(page, other.name).click();
  const own = choice(open(page, other.name), other.label);
  await own.click();
  await expect(own).toHaveAttribute("aria-disabled", "true");
  await expect(own).toBeFocused();
  await own.click({ force: true });
  expect(hashOf(page)).toBe(`#/phone?f=${one.token}`);
  await page.keyboard.press("Escape");
  await expect(open(page, other.name)).toHaveCount(0);
  await expect(page.locator(":focus")).toHaveCount(1);
});

/** A word of the name a pin has for each choice `some` can give, written out. */
const PINNED: Record<string, string> = {
  tile: "switch", tasker: "Tasker", widget: "widget", shortcuts: "shortcuts", home: "home screen", wallpaper: "wallpaper",
  photo: "photo", text: "text", video: "video", sound: "sound file", document: "PDF", selection: "select", passwords: "passwords", keyboard: "keyboard",
};

test("what was asked on the drawn phone can be pinned beside its list, and the pin opens in Search with the same apps", async ({ page }) => {
  const one = some("photo");
  needs(one !== null, "app in a place on the phone");
  if (!one) return;
  await launch(page, "#/phone");
  await expect(main(page).getByRole("button", { name: "Pin", exact: true })).toHaveCount(0);
  await place(page, one.name).click();
  await choice(open(page, one.name), one.label).click();
  await page.keyboard.press("Escape");
  await main(page).getByRole("button", { name: "Pin", exact: true }).click();
  await expect(main(page).getByRole("button", { name: "Pinned", exact: true })).toHaveAttribute("aria-pressed", "true");
  expect(hashOf(page)).toBe(`#/phone?f=${one.token}`);
  await launch(page, "#/search");
  await page.getByRole("region", { name: "Pins" }).getByRole("button", { name: new RegExp(`${holding(one.token).length}$`) }).filter({ hasText: PINNED[one.token] ?? "" }).click();
  await expect.poll(() => hashOf(page)).toBe(`#/search?f=${one.token}`);
  await expect(countStatus(page)).toHaveText(apps(holding(one.token).length));
});

test("a window too low for the drawing has the list and its own question instead, and turned back it has the phone with the same choices", async ({ page }) => {
  needs(holding("no-camera").length > 0, "app that never asks for the camera");
  await launch(page, "#/phone");
  const upright = page.viewportSize() ?? { width: 384, height: 688 };
  await page.setViewportSize({ width: isWide(page) ? 1280 : 844, height: 390 });
  await expect(place(page, "Permissions")).toHaveCount(0);
  await main(page).getByRole("button", { name: "What should the app do?", exact: true }).click();
  const panel = page.getByRole("dialog", { name: "Filters" });
  await panel.getByRole("button", { name: new RegExp(`^No camera [\\d,]+$`) }).click();
  await page.keyboard.press("Escape");
  await expect(countStatus(page)).toHaveText(apps(holding("no-camera").length));
  expect(hashOf(page)).toBe("#/phone?f=no-camera");
  await page.setViewportSize(upright);
  await expect(place(page, "Permissions")).toHaveAccessibleName(`Permissions, ${apps(holding("no-camera").length)}`);
});

test("in a browser without close watchers, Back and the controls outside a place each do one thing", async ({ page }) => {
  needs(lives("Permissions"), "app that never asks for something");
  await page.addInitScript(() => { delete (window as { CloseWatcher?: unknown }).CloseWatcher; });
  await launch(page, "#/");
  await main(page).getByRole("link", { name: /^What should the app do\?/ }).click();
  await openPermissions(page);
  await page.evaluate(() => history.back());
  await expect(open(page, "Permissions")).toHaveCount(0);
  expect(hashOf(page)).toBe("#/phone");
  await openPermissions(page);
  await main(page).getByRole("button", { name: /^Filters/ }).click();
  await expect(page.getByRole("dialog", { name: "Filters" })).toBeVisible();
  await page.waitForTimeout(200);
  await page.evaluate(() => history.back());
  await expect(page.getByRole("dialog", { name: "Filters" })).toBeHidden();
  await expect(open(page, "Permissions")).toHaveCount(0);
  expect(hashOf(page)).toBe("#/phone");
  await openPermissions(page);
  await main(page).getByRole("button", { name: "Back", exact: true }).click();
  await expect.poll(() => hashOf(page)).toBe("#/");
  await page.waitForTimeout(200);
  expect(hashOf(page)).toBe("#/");
});

test("with an app's details on show, Escape closes the place opened last, then the details", async ({ page }) => {
  test.skip(!isWide(page), "wide layout");
  needs(lives("Permissions"), "app that never asks for something");
  await launch(page, "#/phone");
  await appRows(page).first().click();
  await expect(sheet(page)).toBeVisible();
  await openPermissions(page);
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
  const one = some("tile");
  needs(one !== null, "app in a place on the phone");
  if (!one) return;
  await launch(page, "#/phone");
  const duration = async (): Promise<number> => {
    await place(page, one.name).click();
    const seconds = await open(page, one.name).evaluate((panel) => Number.parseFloat(getComputedStyle(panel).animationDuration));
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
  await launch(page, "#/phone?f=open-source");
  for (const way of ["Show as a list", "See all apps"]) {
    await expect(main(page).getByRole("link", { name: way, exact: true }), "the choices that still work are kept").toHaveAttribute("href", "#/all?f=open-source");
  }
  await launch(page, "#/phone");
  await main(page).getByRole("link", { name: "See all apps", exact: true }).click();
  expect(hashOf(page)).toBe("#/all");
});

/** The contrast of each place's name with what is drawn behind it, which axe leaves out where the button over it is disabled. */
const nameContrast = (page: Page): Promise<{ name: string; contrast: number }[]> => page.locator(".ph-at .ph-label > *").evaluateAll((labels) => {
  const context = Object.assign(document.createElement("canvas"), { width: 1, height: 1 }).getContext("2d", { willReadFrequently: true });
  const over = (colors: string[]): number => {
    if (!context) return 0;
    context.clearRect(0, 0, 1, 1);
    for (const color of colors) {
      context.fillStyle = color;
      context.fillRect(0, 0, 1, 1);
    }
    const [r = 0, g = 0, b = 0] = [...context.getImageData(0, 0, 1, 1).data].map((part) => (part / 255 <= 0.04045 ? part / 255 / 12.92 : ((part / 255 + 0.055) / 1.055) ** 2.4));
    return 0.2126 * r + 0.7152 * g + 0.0722 * b;
  };
  return labels.filter((label) => label.textContent?.trim()).map((label) => {
    const behind: string[] = [];
    for (let around: Element | null = label; around; around = around.parentElement) behind.unshift(getComputedStyle(around).backgroundColor);
    const [low, high] = [over(behind), over([...behind, getComputedStyle(label).color])].sort((a, b) => a - b) as [number, number];
    return { name: label.textContent ?? "", contrast: Math.round(((high + 0.05) / (low + 0.05)) * 10) / 10 };
  });
});

for (const scheme of ["dark", "light"] as const) {
  test(`axe, ${scheme} theme: the phone and every place in it have no serious violation, and every name can be read, a disabled place's too`, async ({ page }) => {
    test.setTimeout(180_000);
    await page.emulateMedia({ colorScheme: scheme, reducedMotion: "reduce" });
    const check = async (where: string): Promise<void> => {
      const { violations } = await new AxeBuilder({ page }).analyze();
      expect(violations.filter(({ impact }) => impact === "serious" || impact === "critical").map(({ id, nodes }) => `${id}: ${nodes.slice(0, 3).map((node) => `${node.target.join(" ")} ${node.failureSummary}`).join("; ")}`), where).toEqual([]);
      expect((await nameContrast(page)).filter(({ contrast }) => contrast < 4.5), `${where}: names of the places`).toEqual([]);
    };
    const checked = new Set<PlaceName>();
    /* With nothing chosen every place has apps; with choices some have none, and the ones chosen in are filled. */
    for (const hash of ["#/phone", "#/phone?f=photo,no-camera", "#/phone?f=wallpaper,keyboard"]) {
      await launchAnew(page, hash);
      await check(`${hash}, closed`);
      for (const name of NAMES) {
        if (await place(page, name).isDisabled()) {
          await expect(place(page, name), "a disabled place says what it is").toHaveAccessibleName(new RegExp(`^${name}, (0 apps|not known)$`));
          continue;
        }
        await place(page, name).click({ position: { x: 20, y: 12 } });
        await check(`${hash}, ${name}`);
        checked.add(name);
        await page.keyboard.press("Escape");
        await expect(open(page, name)).toHaveCount(0);
      }
    }
    expect([...checked].sort(), "every place with an app was opened").toEqual(NAMES.filter(lives).sort());
  });
}
