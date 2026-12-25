/**
 * What the app should do: a person says it on a list, and a sentence with a
 * live count answers. Every count and every "left out" is compared with one
 * made here from the build's own files (`lib/catalog.ts`).
 */

import type { Locator, Page } from "@playwright/test";
import { expect, test } from "../lib/fixtures.ts";
import { ABILITY_TOKENS, detailsOf, hasAbility, idsByFit, isLink, matchingApps, packagesOf, type App } from "../lib/catalog.ts";
import { appRows, back, countStatus, entryOf, filtersSheet, hashOf, isWide, launch, openFilters, ready, renderedRowIds, resultList, rowOf, setRows, sheet, snapshot } from "../lib/app.ts";
import { serveChanged } from "../lib/inject.ts";
import { build, categoriesIn, needs, regionsBySize, SYNTHETIC } from "../lib/pick.ts";

const PACKAGES = packagesOf(build);

const APPS = build.apps.filter((app) => !isLink(app));

/** The words of each choice, written out: the group in the sheet, the choice in it, and the phrase in the sentence for several apps and for one. */
const WORDS: Record<(typeof ABILITY_TOKENS)[number], [group: string, choice: string, many: string, one: string]> = {
  tile: ["In the quick settings", "A switch", "put a switch in the quick settings", "puts a switch in the quick settings"],
  widget: ["On the home screen", "A widget", "put a widget on the home screen", "puts a widget on the home screen"],
  shortcuts: ["On the home screen", "Shortcuts when you hold its icon", "show shortcuts when you hold their icon", "shows shortcuts when you hold its icon"],
  home: ["On the home screen", "Replaces the home screen", "can be your home screen", "can be your home screen"],
  wallpaper: ["On the home screen", "A live wallpaper", "have a live wallpaper", "has a live wallpaper"],
  photo: ["When you share", "Accepts photos", "accept a photo you share", "accepts a photo you share"],
  text: ["When you share", "Accepts text", "accept text you share", "accepts text you share"],
  video: ["When you share", "Accepts videos", "accept a video you share", "accepts a video you share"],
  sound: ["When you share", "Accepts sound files", "accept a sound file you share", "accepts a sound file you share"],
  document: ["When you share", "Accepts PDFs", "accept a PDF you share", "accepts a PDF you share"],
  keyboard: ["When you type", "Its own keyboard", "can be your keyboard", "can be your keyboard"],
  selection: ["When you type", "Acts on text you select", "act on text you select", "acts on text you select"],
  passwords: ["When you type", "Fills in your passwords", "fill in your passwords", "fills in your passwords"],
  tasker: ["Automation", "Works with Tasker", "work with Tasker", "works with Tasker"],
  tv: ["On a TV or in a car", "TV", "show up on a TV", "shows up on a TV"],
  car: ["On a TV or in a car", "Android Auto", "show up in Android Auto", "shows up in Android Auto"],
  "no-internet": ["Permissions", "No internet", "never ask for the internet", "never asks for the internet"],
  "no-location": ["Permissions", "No location", "never ask for your location", "never asks for your location"],
  "no-camera": ["Permissions", "No camera", "never ask for the camera", "never asks for the camera"],
  "no-microphone": ["Permissions", "No microphone", "never ask for the microphone", "never asks for the microphone"],
  "no-contacts": ["Permissions", "No contacts", "never ask for your contacts", "never asks for your contacts"],
  "no-permissions": ["Permissions", "No permissions but its own", "ask for no permissions but their own", "asks for no permissions but its own"],
};
type Token = keyof typeof WORDS;

const holding = (...tokens: Token[]): App[] => APPS.filter((app) => tokens.every((token) => hasAbility(app, token)));

/** Two abilities, not both of permissions, that some app has together and that narrow each other. */
function pair(): [Token, Token] | null {
  for (const first of ABILITY_TOKENS.slice(0, 16)) {
    for (const second of ABILITY_TOKENS.slice(16)) {
      const both = holding(first, second).length;
      if (both > 0 && both < holding(first).length) return [first, second];
    }
  }
  return null;
}
const PAIR = pair();

const question = (page: Page): Locator => page.getByRole("main").getByRole("button", { name: "What should the app do?", exact: true });
const phrase = (page: Page, token: Token): Locator => page.getByRole("main").getByRole("button", { name: new RegExp(`^(${WORDS[token][2]}|${WORDS[token][3]}), remove$`) });
const sentence = (page: Page): Locator => page.getByRole("main").locator("p").filter({ has: page.getByRole("button", { name: "Add to what the app should do", includeHidden: true }) });

/** What the sentence has to say for these choices, in the order the choices are listed. */
function said(...tokens: Token[]): string {
  const count = holding(...tokens).length;
  const words = tokens.map((token) => WORDS[token][count === 1 ? 3 : 2]);
  const last = words.pop() ?? "";
  return `${count === 0 ? "No" : count.toLocaleString("en")} ${count === 1 ? "app" : "apps"} that ${words.length > 0 ? `${words.join(", ")} and ` : ""}${last}`;
}

/** The sentence over the list, or, given the filter sheet, the one that opens it. */
async function sentenceText(page: Page, panel?: Locator): Promise<string> {
  const said = panel ? panel.locator("p").filter({ has: page.getByRole("button", { name: /, remove$/ }) }) : sentence(page);
  return (await said.innerText()).replace(/\s+/g, " ").replace(/ Add$/, "").trim();
}

const option = (panel: Locator, token: Token): Locator =>
  panel.getByRole("region", { name: WORDS[token][0] }).getByRole("button", { name: new RegExp(`^${WORDS[token][1]} [\\d,]+$`) });

test.beforeEach(() => {
  needs(PACKAGES !== null, "packages part");
});

test("from the full list: nothing is chosen, a choice changes the sentence and the count, and each phrase takes its choice back", async ({ page }) => {
  needs(PAIR !== null, "two abilities an app has together");
  if (!PAIR) return;
  const [first, second] = PAIR;
  await launch(page, "#/");
  await page.getByRole("main").getByRole("link", { name: /^All [\d,]+ apps?$/ }).click();
  await expect(countStatus(page)).toHaveText(`${APPS.length.toLocaleString("en")} apps`);
  const entry = entryOf(await snapshot(page)).idx;
  await question(page).click();
  const panel = filtersSheet(page);
  await expect(panel.getByText("What should the app do?", { exact: true })).toBeVisible();

  await option(panel, first).click();
  await expect.poll(() => sentenceText(page, panel)).toBe(said(first));
  await option(panel, second).click();
  await expect.poll(() => sentenceText(page, panel)).toBe(said(first, second));
  await panel.getByRole("button", { name: "Show them", exact: true }).click();
  await expect(panel).toBeHidden();

  await expect.poll(() => sentenceText(page)).toBe(said(first, second));
  expect(hashOf(page)).toBe(`#/all?f=${first},${second}`);
  expect(entryOf(await snapshot(page)).idx, "choosing adds no history entry").toBe(entry);
  const expected = holding(first, second);
  const rendered = await renderedRowIds(page);
  expect(rendered.length, "the first screen of the list is there").toBeGreaterThanOrEqual(Math.min(expected.length, 4));
  expect(rendered).toEqual(idsByFit(expected, [first, second]).slice(0, rendered.length));
  await expect(countStatus(page)).toHaveText(`${expected.length.toLocaleString("en")} ${expected.length === 1 ? "app" : "apps"}`);
  const rest = expected.some((app) => app.github) ? "GitHub stars" : "name";
  await expect(page.getByRole("main").getByText(new RegExp(`^(Apps made for this first, then by|By) ${rest}$`)), "the order is said once").toHaveCount(1);
  await expect(page.getByRole("main").getByText(/^[\d,]+ of [\d,]+/), "the count is said once").toHaveCount(0);

  await phrase(page, second).click();
  await expect.poll(() => sentenceText(page)).toBe(said(first));
  expect(hashOf(page)).toBe(`#/all?f=${first}`);
  await phrase(page, first).click();
  await expect(question(page)).toBeFocused();
  expect(hashOf(page)).toBe("#/all");
});

test("the first row stays in view on a phone under two choices, and nothing scrolls sideways at 320 px", async ({ page }, testInfo) => {
  test.skip(testInfo.project.name !== "phone", "phone layout");
  needs(PAIR !== null, "two abilities an app has together");
  if (!PAIR) return;
  for (const [width, height] of [[390, 844], [320, 640]] as const) {
    await page.setViewportSize({ width, height });
    await launch(page, `#/all?f=${PAIR.join(",")}`);
    const box = await appRows(page).first().boundingBox();
    const nav = await page.getByRole("navigation").last().boundingBox();
    expect((box?.y ?? Infinity) + (box?.height ?? 0), `the first row ends above the bottom bar at ${width} px`).toBeLessThanOrEqual(nav?.y ?? height);
    expect(await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)).toBeLessThanOrEqual(0);
    await expect(sentence(page).getByRole("button")).toHaveCount(PAIR.length + 1);
    for (const control of await sentence(page).getByRole("button").all()) {
      const target = await control.boundingBox();
      expect(Math.min(target?.width ?? 0, target?.height ?? 0), await control.innerText()).toBeGreaterThanOrEqual(44);
    }
  }
});

test("every choice in the sheet has the count of the catalog's files", async ({ page }) => {
  await launch(page, "#/all");
  const panel = await openFilters(page);
  for (const token of ABILITY_TOKENS) {
    const count = holding(token).length;
    if (count === 0) await expect(option(panel, token), token).toHaveCount(0);
    else await expect(option(panel, token), token).toHaveText(new RegExp(`^${WORDS[token][1]}\\s*${count.toLocaleString("en")}$`));
  }
});

test("an address with choices opens the same list after a reload and in another window, and Back leaves it whole", async ({ page, context }) => {
  needs(PAIR !== null, "two abilities an app has together");
  if (!PAIR) return;
  const text = said(...PAIR);
  await launch(page, "#/");
  await page.getByRole("main").getByRole("link", { name: /^All [\d,]+ apps?$/ }).click();
  await question(page).click();
  for (const token of PAIR) await option(filtersSheet(page), token).click();
  await page.keyboard.press("Escape");
  await expect.poll(() => sentenceText(page)).toBe(text);

  await page.waitForTimeout(400);
  await page.reload();
  await ready(page);
  await expect.poll(() => sentenceText(page)).toBe(text);

  await appRows(page).first().click();
  await expect(sheet(page)).toBeVisible();
  await back(page);
  await expect(sheet(page)).toBeHidden();
  await expect.poll(() => sentenceText(page)).toBe(text);

  const other = await context.newPage();
  await other.goto(page.url());
  await ready(other);
  await expect.poll(() => sentenceText(other)).toBe(text);
  await other.close();

  await back(page);
  expect(hashOf(page)).toBe("#/");
});

test("Explore's way in opens the choices on the full list, and Back closes them, then returns", async ({ page }) => {
  await launch(page, "#/");
  await page.getByRole("main").getByRole("link", { name: /^What should the app do\?/ }).click();
  await expect(filtersSheet(page)).toBeVisible();
  expect(hashOf(page)).toBe("#/all");
  await page.keyboard.press("Escape");
  await expect(filtersSheet(page)).toBeHidden();
  await expect(question(page)).toBeVisible();
  await back(page);
  expect(hashOf(page)).toBe("#/");
  await page.getByRole("main").getByRole("link", { name: /^All [\d,]+ apps?$/ }).click();
  await expect(question(page)).toBeVisible();
  await expect(filtersSheet(page), "the plain way in opens nothing").toBeHidden();
});

test("by keyboard alone: ask, choose, read the sentence, take a phrase away, and the focus stays in it", async ({ page }) => {
  needs(PAIR !== null, "two abilities an app has together");
  if (!PAIR) return;
  const [first, second] = PAIR;
  await launch(page, "#/all");
  await question(page).focus();
  await page.keyboard.press("Enter");
  const panel = filtersSheet(page);
  await expect(panel).toBeVisible();
  for (const token of [first, second]) {
    for (let press = 0; press < 60 && !(await option(panel, token).evaluate((element) => element === document.activeElement)); press += 1) await page.keyboard.press("Tab");
    await expect(option(panel, token)).toBeFocused();
    await page.keyboard.press("Space");
    await expect(option(panel, token)).toHaveAttribute("aria-pressed", "true");
  }
  await page.keyboard.press("Escape");
  await expect(panel).toBeHidden();
  await expect(page.locator(":focus"), "the focus is not lost with the question").toHaveCount(1);
  /* From the closed sheet the focus is on the sentence's own control, which stands after its phrases. */
  await page.keyboard.press("Shift+Tab");
  await expect(phrase(page, second)).toBeFocused();
  await page.keyboard.press("Shift+Tab");
  await expect(phrase(page, first)).toBeFocused();
  await page.keyboard.press("Tab");
  await expect(phrase(page, second)).toBeFocused();
  await page.keyboard.press("Shift+Tab");
  await page.keyboard.press("Enter");
  await expect(phrase(page, second)).toBeFocused();
  await page.keyboard.press("Enter");
  await expect(question(page)).toBeFocused();
});

test("on a phone, a panel opened by the question gives its focus to the sentence that replaced it", async ({ page }, testInfo) => {
  test.skip(testInfo.project.name !== "phone", "the panel leaves the screen in its own time only here");
  needs(holding("no-camera").length > 0, "app that never asks for the camera");
  await launch(page, "#/all");
  await question(page).click();
  await option(filtersSheet(page), "no-camera").click();
  await filtersSheet(page).getByRole("button", { name: "Show them", exact: true }).click();
  await expect(filtersSheet(page)).toBeHidden();
  await expect(page.getByRole("main").getByRole("button", { name: "Add to what the app should do" })).toBeFocused();
});

test("one line says whose word it is and how many apps have no answer", async ({ page }) => {
  const token = ABILITY_TOKENS.slice(0, 16).find((candidate) => holding(candidate).length > 0 && APPS.some((app) => PACKAGES?.[app.id]?.unknown.includes(candidate) ?? true));
  needs(token !== undefined, "ability with a yes and an unknown");
  if (!token) return;
  const unknown = APPS.filter((app) => PACKAGES?.[app.id]?.unknown.includes(token) ?? true).length;
  await launch(page, `#/all?f=${token}`);
  await expect(page.getByText(`The apps’ packages state this. For ${unknown.toLocaleString("en")} other ${unknown === 1 ? "app" : "apps"} it is unknown.`, { exact: true })).toBeVisible();

  if (holding("no-internet").length === 0) return;
  const silent = APPS.filter((app) => PACKAGES?.[app.id]?.unknown.includes("no-internet") ?? app.atlas.facets.noInternet === null).length;
  await launch(page, "#/lens/no-internet");
  const answered = APPS.filter((app) => !(PACKAGES?.[app.id]?.unknown.includes("no-internet") ?? app.atlas.facets.noInternet === null));
  /* An index whose list is not whole still states what it names. */
  const states = (record: App["fdroid"]): boolean => record !== null && (!record.facts.noManifest || record.facts.declaresInternet);
  const names = [
    answered.some((app) => states(app.fdroid)) ? "F-Droid" : "",
    answered.some((app) => states(app.izzy)) ? "IzzyOnDroid" : "",
    answered.some((app) => PACKAGES?.[app.id]?.read?.permissions !== undefined) ? "the apps’ packages" : "",
  ].filter(Boolean);
  const who = `${names.join(", ").replace(/, ([^,]+)$/, " and $1").replace(/^t/, "T")} ${names.length === 1 && !names[0]?.startsWith("the") ? "states" : "state"} this`;
  await expect(page.getByText(`${who}.${silent > 0 ? ` For ${silent.toLocaleString("en")} other ${silent === 1 ? "app" : "apps"} it is unknown.` : ""}`, { exact: true })).toBeVisible();
});

test("a row says how many switches the app has, whole, in either density, at the height it had", async ({ page }) => {
  const [app] = holding("tile").filter((candidate) => (PACKAGES?.[candidate.id]?.read?.tiles ?? 0) > 1);
  needs(app !== undefined, "app with several switches");
  if (!app) return;
  const words = `${PACKAGES?.[app.id]?.read?.tiles} switches`;
  const query = `q=${encodeURIComponent(app.name.toLowerCase())}`;
  for (const density of ["Comfortable", "Compact"] as const) {
    await launch(page, `#/search?${query}`);
    await setRows(page, density);
    const before = await rowOf(page, app.id).boundingBox();
    await expect(rowOf(page, app.id)).not.toContainText(words);
    await launch(page, `#/search?${query}&f=tile`);
    await expect(rowOf(page, app.id).getByText(words, { exact: true })).toBeVisible();
    await expect(rowOf(page, app.id), "whose word it is stands over the list").not.toContainText(/declares|lists/);
    expect((await rowOf(page, app.id).boundingBox())?.height).toBe(before?.height);
  }
});

test("on a phone, what the rows say for two choices is never cut, in either density, and what the sentence says of every app stands on none", async ({ page }, testInfo) => {
  test.skip(testInfo.project.name !== "phone", "phone layout");
  const read = (app: App) => PACKAGES?.[app.id]?.read;
  /** Whether a row has something of its own app to say for the choice, as the reading states it. */
  const particular: Partial<Record<Token, (app: App) => boolean>> = {
    tile: (app) => (read(app)?.tiles ?? 0) > 1, widget: (app) => (read(app)?.widgets ?? 0) > 1, tasker: (app) => (read(app)?.tasker?.length ?? 0) > 0, photo: (app) => read(app)?.types?.photo === "*/*",
  };
  const told = Object.keys(particular) as Token[];
  const pairs = told.flatMap((one, at) => told.slice(at + 1).map((two): [Token, Token] => [one, two])).filter((two) => {
    const first = idsByFit(holding(...two), two).slice(0, 3);
    return holding(...two).some((app) => first.includes(app.id) && two.some((token) => particular[token]?.(app)));
  });
  needs(pairs.length > 0, "two abilities of which a row at the top has something to say");
  for (const width of [390, 320]) {
    await page.setViewportSize({ width, height: 844 });
    for (const density of ["Comfortable", "Compact"] as const) {
      await launch(page, "#/all");
      await setRows(page, density);
      let said = 0;
      for (const tokens of pairs) {
        await launch(page, `#/all?f=${tokens.join(",")}`);
        await expect(appRows(page).first()).toBeVisible();
        said += await page.locator(".row-said").count();
        const cut = await appRows(page).evaluateAll((rows) => rows.flatMap((row) => {
          const edge = row.querySelector(".row-body")?.getBoundingClientRect().right ?? 0;
          return [...row.querySelectorAll(".row-said")].filter((words) => words.scrollWidth > words.clientWidth + 1 || words.getBoundingClientRect().right > edge + 1).map((words) => words.textContent);
        }));
        expect(cut, `${tokens.join(" and ")} at ${width} px, ${density}`).toEqual([]);
      }
      expect(said, `some row says it at ${width} px, ${density}`).toBeGreaterThan(0);
    }
  }
  await launch(page, "#/all?f=no-internet,no-contacts");
  if (holding("no-internet", "no-contacts").length > 0) await expect(appRows(page).first()).not.toContainText(/No (internet|contacts)/);
});

test("the sentence is set as running text: a phrase breaks across lines, its mark stays with its last word, and it wraps as its words do", async ({ page }) => {
  needs(holding("shortcuts").length > 0, "app with shortcuts");
  await launch(page, "#/all?f=shortcuts");
  if (!isWide(page)) await page.setViewportSize({ width: 320, height: 640 });
  await expect(phrase(page, "shortcuts")).toBeVisible();
  const set = await sentence(page).evaluate((line) => {
    const mark = line.querySelector("[role=button] svg")?.getBoundingClientRect();
    const words = line.querySelector("[role=button]") as HTMLElement;
    const range = document.createRange();
    range.selectNodeContents(words);
    const lines = new Set([...range.getClientRects()].filter((box) => box.width > 20).map((box) => Math.round(box.bottom / 8))).size;
    const last = [...words.querySelectorAll("u")].at(-1)?.getBoundingClientRect();
    return { lines, lineHeight: Number.parseFloat(getComputedStyle(line).lineHeight) / Number.parseFloat(getComputedStyle(line).fontSize), together: Boolean(mark && last && mark.top < last.bottom && mark.bottom > last.top && mark.left >= last.right - 1) };
  });
  if (!isWide(page)) expect(set.lines, "lines the phrase stands on").toBeGreaterThan(1);
  expect(set.lineHeight).toBeLessThan(1.45);
  expect(set.together, "the mark follows the last word on its line").toBe(true);
});

test("an app's details say what the version read can do, with its source and day once, and each fact leads to its list", async ({ page }) => {
  const app = holding("tile").find((candidate) => PACKAGES?.[candidate.id]?.read);
  const read = app && PACKAGES?.[app.id]?.read;
  needs(read !== undefined, "app read with a switch");
  if (!app || !read) return;
  await launch(page, `#/all?app=${app.id}`);
  const block = sheet(page).getByRole("region", { name: "What it can do", exact: true });
  await expect(block).toBeVisible();
  const day = new Intl.DateTimeFormat("en-US", { month: "short", day: "numeric", year: "numeric", timeZone: "UTC" }).format(new Date(read.on));
  await expect(block.getByText(["Read from its package", read.version, read.from === "fdroid" ? "F-Droid" : "GitHub", day].filter(Boolean).join(" · "), { exact: true })).toHaveCount(1);
  const can = PACKAGES?.[app.id]?.yes.filter((token) => !token.startsWith("no-")) ?? [];
  const offline = PACKAGES?.[app.id]?.yes.includes("no-internet") && read.permissions !== undefined;
  await expect(block.getByRole("link")).toHaveCount(can.length + (offline ? 1 : 0));
  expect(await block.getByRole("link").evaluateAll((links) => links.map((link) => link.firstChild?.textContent).filter((words) => /\s$/.test(words ?? ""))), "links whose underline runs on under a space").toEqual([]);
  await expect(block.getByRole("link", { name: /^Never asks for the internet, / })).toHaveCount(offline ? 1 : 0);
  const [quiet] = holding("no-internet");
  if (quiet) {
    await launch(page, `#/all?app=${quiet.id}`);
    await expect(sheet(page).getByText("No internet permission", { exact: true }), "said in sight as the details open").toBeInViewport({ ratio: 1 });
    await launch(page, `#/all?app=${app.id}`);
  }
  const count = holding("tile").length;
  await block.getByRole("link", { name: `Puts a switch in the quick settings, ${count.toLocaleString("en")} ${count === 1 ? "app" : "apps"}`, exact: true }).click();
  await expect.poll(() => sentenceText(page)).toBe(said("tile"));
  expect(hashOf(page)).toBe("#/search?f=tile");
});

test("in the details, what an app never asks for and the source that says so do not run into each other", async ({ page }) => {
  const never = (app: App): number => PACKAGES?.[app.id]?.yes.filter((token) => token.startsWith("no-")).length ?? 0;
  const [app] = APPS.filter((candidate) => PACKAGES?.[candidate.id]?.read && never(candidate) >= 4).sort((a, b) => never(b) - never(a));
  needs(app !== undefined, "app read that never asks for four things");
  if (!app) return;
  for (const width of isWide(page) ? [1280] : [320, 360, 390]) {
    await page.setViewportSize({ width, height: 844 });
    await launch(page, `#/all?app=${app.id}`);
    const line = sheet(page).locator(".fact").filter({ hasText: "Never asks for" });
    await expect(line.getByRole("link")).toHaveCount(never(app));
    const overlaps = await line.evaluate((row) => {
      const boxes = [...row.querySelectorAll(".fact-link, .fact-source .whole, .fact-source")].filter((part) => !part.querySelector(".whole")).map((part) => ({ text: part.textContent, box: part.getBoundingClientRect() }));
      return boxes.flatMap((one, at) => boxes.slice(at + 1).filter(({ box }) => box.left < one.box.right - 1 && box.right > one.box.left + 1 && box.top < one.box.bottom - 7 && box.bottom > one.box.top + 7).map((two) => `${one.text} and ${two.text}`));
    });
    expect(overlaps, `at ${width} px`).toEqual([]);
  }
});

test("a region joins the sentence and leaves it; a filter that is not a place stays a chip", async ({ page }) => {
  const region = build.atlas.regions.find(({ id }) => matchingApps(build, "", ["no-camera", "open", `r:${id}`]).length > 0);
  needs(region !== undefined, "region with an open-source app that never asks for the camera");
  if (!region) return;
  const tokens = ["no-camera", "open", `r:${region.id}`];
  const count = matchingApps(build, "", tokens).length;
  await launch(page, `#/search?f=${tokens.join(",")}`);
  await expect.poll(() => sentenceText(page)).toBe(`${count.toLocaleString("en")} ${count === 1 ? "app" : "apps"} in ${region.name} that ${WORDS["no-camera"][count === 1 ? 3 : 2]}`);
  await expect(page.getByRole("group", { name: "Active filters" }).getByRole("button", { name: /, remove filter$/ })).toHaveCount(1);
  await page.getByRole("main").getByRole("button", { name: `${region.name}, remove`, exact: true }).click();
  await expect(sentence(page)).not.toContainText(` in ${region.name}`);
});

test("in the filters, the kind of app is asked right after what it does", async ({ page }) => {
  needs(ABILITY_TOKENS.slice(16).some((token) => holding(token).length > 0), "app that never asks for something");
  await launch(page, "#/search");
  await question(page).click();
  const headings = await filtersSheet(page).getByRole("heading", { level: 3 }).allInnerTexts();
  const at = (name: string): number => headings.findIndex((heading) => heading.toLowerCase() === name);
  expect(at("permissions")).toBeGreaterThanOrEqual(0);
  expect([at("region"), at("category")]).not.toContain(-1);
  expect(at("category")).toBeLessThanOrEqual(at("permissions") + 2);
  expect(at("access"), "before what most people do not know").toBeGreaterThan(at("category"));
});

test("choices are kept in a pin and named by what they say", async ({ page }) => {
  needs(holding("no-camera").length > 0, "app that never asks for the camera");
  await launch(page, "#/search?f=no-camera");
  await page.getByRole("button", { name: "Pin", exact: true }).click();
  await phrase(page, "no-camera").click();
  await page.getByRole("button", { name: new RegExp(`^Never asks for the camera\\s*${holding("no-camera").length}$`) }).click();
  await expect.poll(() => sentenceText(page)).toBe(said("no-camera"));
});

test("wherever a list is asked what an app should do, the question can be pinned, and the pin opens in Search with the same apps", async ({ page }) => {
  const category = build.atlas.categories.find(({ id }) => matchingApps(build, "", ["no-camera", `c:${id}`]).length > 0);
  needs(category !== undefined, "category with an app that never asks for the camera");
  if (!category) return;
  const pin = page.getByRole("main").getByRole("button", { name: "Pin", exact: true });
  await launch(page, "#/all");
  await expect(pin, "nothing asked, nothing to pin").toHaveCount(0);
  const lists = [["#/all?f=no-camera", "no-camera"], [`#/cat/${category.id}?f=no-camera`, `no-camera,c:${category.id}`], ["#/lens/no-internet?f=no-camera", "no-internet,no-camera"]] as const;
  for (const [hash, tokens] of lists) {
    const count = matchingApps(build, "", tokens.split(",")).length;
    if (count === 0) continue;
    await launch(page, hash);
    await pin.click();
    await expect(page.getByRole("main").getByRole("button", { name: "Pinned", exact: true })).toHaveAttribute("aria-pressed", "true");
    await launch(page, "#/search");
    const kept = page.getByRole("region", { name: "Pins" }).getByRole("button", { name: new RegExp(`Never asks for the camera.*${count}$`) });
    await expect(kept, hash).toBeVisible();
    await kept.click();
    await expect.poll(async () => new URLSearchParams(hashOf(page).split("?")[1]).get("f")?.split(",").sort()).toEqual(tokens.split(",").sort());
    await expect(countStatus(page)).toHaveText(`${count.toLocaleString("en")} ${count === 1 ? "app" : "apps"}`);
    await page.getByRole("main").getByRole("button", { name: "Pinned", exact: true }).click();
    await expect(pin).toBeVisible();
  }
});

test("a page whose address names a place outside it offers no pin, since none would reopen it", async ({ page }) => {
  const found = regionsBySize().flatMap((region) => build.atlas.categories.flatMap((category) => ABILITY_TOKENS.map((token) => ({ region, category, token }))))
    .find(({ region, category, token }) => category.region !== region.id && matchingApps(build, "", [token, `c:${category.id}`]).length > 0 && matchingApps(build, "", [token, `r:${region.id}`]).length > 0);
  needs(found !== undefined, "ability held in two regions");
  if (!found) return;
  const { region, category, token } = found;
  const pin = page.getByRole("main").getByRole("button", { name: "Pin", exact: true });
  await launch(page, `#/region/${region.id}?f=${token}`);
  await expect(pin).toBeVisible();
  await launch(page, `#/region/${region.id}?f=${token},c:${category.id}`);
  await expect(sentence(page)).toContainText("No apps");
  await expect(pin).toHaveCount(0);
});

test("over a list the regions count what each would show, and a category's button has no number that could be taken for the answer", async ({ page }) => {
  const token = ABILITY_TOKENS.find((one) => {
    const regions = regionsBySize().filter(({ id }) => APPS.some((app) => app.regions.has(id)));
    const held = regions.map(({ id }) => matchingApps(build, "", [one, `r:${id}`]).length);
    return held.some((count) => count > 0) && held.some((count, at) => count !== (regions[at]?.size ?? 0));
  });
  needs(token !== undefined, "ability only some apps of a region have");
  if (!token) return;
  const count = (text: string, filters: string[]): string => matchingApps(build, text, filters).filter((app) => !isLink(app)).length.toLocaleString("en");
  const word = matchingApps(build, "", [token])[0]?.name.split(/\s+/).at(-1) ?? "";
  for (const [text, filters] of [["", [token]], ["", ["fdroid"]], [word, [token]]] as [string, string[]][]) {
    await launch(page, `#/all?${text ? `q=${encodeURIComponent(text)}&` : ""}f=${filters.join(",")}`);
    const regions = page.getByRole("group", { name: "Narrow to regions" });
    await expect(regions.getByRole("button", { name: `All regions ${count(text, filters)}`, exact: true })).toBeVisible();
    for (const region of build.atlas.regions.filter(({ id }) => APPS.some((app) => app.regions.has(id)))) {
      const chip = regions.getByRole("button", { name: new RegExp(`^${region.name} [\\d,]+$`), includeHidden: true });
      await expect(chip).toHaveText(`${region.name}${count(text, [...filters, `r:${region.id}`])}`);
    }
  }
  const region = regionsBySize().find(({ id }) => categoriesIn(id).length > 1 && matchingApps(build, "", [token, `r:${id}`]).length > 0);
  needs(region !== undefined, "region of several categories with the ability");
  if (!region) return;
  const [category] = categoriesIn(region.id);
  for (const hash of [`#/region/${region.id}`, `#/cat/${category?.id}`]) {
    const chips = page.getByRole("main").getByRole("navigation").getByRole("link");
    await launch(page, hash);
    await expect(chips.first()).toHaveText(/\d$/);
    await launch(page, `${hash}?f=${token}`);
    await expect(chips.first()).toBeVisible();
    for (const text of await chips.allTextContents()) expect(text).not.toMatch(/\d$/);
  }
});

test("the line over the list names the order in force: a search by its match, a chosen order by its name", async ({ page }) => {
  const [token] = ABILITY_TOKENS.filter((one) => holding(one).length > 0);
  needs(token !== undefined, "ability");
  if (!token) return;
  const word = holding(token)[0]?.name.split(/\s+/).at(-1) ?? "";
  const line = page.getByRole("main").locator("p.sort-note");
  await launch(page, `#/all?q=${encodeURIComponent(word)}&f=${token}`);
  await expect(line).toHaveText("Best match first");
  for (const [sort, words] of [["name", "By name"], ["stars", "By GitHub stars"], ["added", "Recently added first"]] as const) {
    await launch(page, `#/all?f=${token}&sort=${sort}`);
    await expect(line).toHaveText(words);
  }
});

test("the example under the question claims no more than the permission, and fits at 320 and 390 px", async ({ page }, testInfo) => {
  test.skip(testInfo.project.name !== "phone", "phone layout");
  needs(holding("photo").length > 0 && holding("no-internet").length > 0, "app for each half of the example");
  for (const [width, most] of [[320, 2], [390, 2]] as const) {
    await page.setViewportSize({ width, height: 700 });
    await launch(page, "#/");
    const example = page.getByRole("main").getByText("“Accepts shared photos, never asks for the internet”", { exact: true });
    await expect(example).toBeVisible();
    const lines = await example.evaluate((element) => {
      const range = document.createRange();
      range.selectNodeContents(element);
      const widths = [...range.getClientRects()].map((line) => line.width);
      return { count: widths.length, cut: element.scrollWidth > element.clientWidth, even: Math.min(...widths) > Math.max(...widths) / 2 };
    });
    expect(lines, `at ${width} px`).toEqual({ count: most, cut: false, even: true });
  }
});

test("the filters say once whose word the choices rest on", async ({ page }) => {
  needs(ABILITY_TOKENS.some((token) => holding(token).length > 0), "ability");
  await launch(page, "#/all");
  const panel = await openFilters(page);
  await expect(panel.getByText(/state these/)).toHaveText(["F-Droid, IzzyOnDroid and the apps’ packages state these, so apps without answers are left out."]);
});

test("a pinned question stands in Saved too, where kept things are looked for, and leads to its apps", async ({ page }) => {
  needs(holding("no-camera").length > 0, "app that never asks for the camera");
  await launch(page, "#/saved");
  await expect(page.getByRole("region", { name: "Pins" }), "the pins a first visit starts with are nobody's own").toHaveCount(0);
  await launch(page, "#/all?f=no-camera");
  await page.getByRole("main").getByRole("button", { name: "Pin", exact: true }).click();
  await launch(page, "#/saved");
  await page.getByRole("region", { name: "Pins" }).getByRole("link", { name: new RegExp(`camera\\s*${holding("no-camera").length}$`) }).click();
  await expect.poll(() => hashOf(page)).toBe("#/search?f=no-camera");
  await expect(countStatus(page)).toHaveText(`${holding("no-camera").length.toLocaleString("en")} ${holding("no-camera").length === 1 ? "app" : "apps"}`);
  await back(page);
  expect(hashOf(page)).toBe("#/saved");
});

test("a region narrowed to one of its categories: the line counts that category's apps alone, and the pin keeps them alone", async ({ page }) => {
  const silent = (app: App, token: Token): boolean => PACKAGES?.[app.id]?.unknown.includes(token) ?? true;
  const cases = regionsBySize().flatMap((region) => categoriesIn(region.id).flatMap((category) => ABILITY_TOKENS.slice(0, 16).map((token) => {
    const inside = APPS.filter((app) => app.categories.has(category.id));
    const around = APPS.filter((app) => app.regions.has(region.id));
    return { region, category, token, held: inside.filter((app) => hasAbility(app, token)), left: inside.filter((app) => silent(app, token)).length, all: around.filter((app) => silent(app, token)).length, wide: around.filter((app) => hasAbility(app, token)).length };
  })));
  const found = cases.find(({ held, left, all, wide }) => held.length > 0 && left < all && held.length < wide) ?? cases.find(({ held, left, all }) => held.length > 0 && left < all);
  needs(found !== undefined, "category with an ability in a region where more apps have no answer");
  if (!found) return;
  const { region, category, token, held, left } = found;
  await launch(page, `#/region/${region.id}?f=${token},c:${category.id}`);
  const text = `${held.length.toLocaleString("en")} ${held.length === 1 ? "app" : "apps"}`;
  await expect(countStatus(page)).toHaveText(text);
  await expect(page.locator(".list-note")).toHaveText(`The apps’ packages state this.${left > 0 ? ` For ${left.toLocaleString("en")} other ${left === 1 ? "app" : "apps"} it is unknown.` : ""}`);
  await page.getByRole("main").getByRole("button", { name: "Pin", exact: true }).click();
  await launch(page, "#/search");
  await page.getByRole("region", { name: "Pins" }).getByRole("button", { name: new RegExp(`${held.length}$`) }).filter({ hasText: category.name }).first().click();
  await expect.poll(() => hashOf(page)).toBe(`#/search?f=${token},c:${category.id}`);
  await expect(countStatus(page)).toHaveText(text);
});

test("a version name as long as one can be wraps in an app's details and widens nothing", async ({ page }) => {
  const app = APPS.find((candidate) => candidate.fdroid && PACKAGES?.[candidate.id]?.read?.permissions !== undefined);
  needs(app !== undefined, "app on F-Droid whose package was read with its permissions");
  if (!app) return;
  const version = "9".repeat(256);
  await serveChanged(page, build, [{
    role: "packages",
    change(part) {
      const read = (part.apps as ({ read?: { version: string; permissions: number } } | null)[])[build.atlas.apps.findIndex(({ id }) => id === app.id)]?.read;
      if (read) Object.assign(read, { version, permissions: 987 });
    },
  }]);
  if (!isWide(page)) await page.setViewportSize({ width: 320, height: 640 });
  await launch(page, `#/all?app=${app.id}`);
  await expect(sheet(page).getByRole("region", { name: /^Details/ })).toContainText(version);
  const wide = await sheet(page).evaluate((panel) => {
    const { left, right } = panel.getBoundingClientRect();
    const outside = (element: Element): boolean => {
      const box = element.getBoundingClientRect();
      return box.width > 0 && (box.right > right + 1 || box.left < left - 1);
    };
    return [...panel.querySelectorAll(".sheet-section, .sheet-section *")].filter((element) => outside(element) && !element.closest(".fade-x")).map((element) => element.className);
  });
  expect(wide, "what reaches past an edge of the details").toEqual([]);
  expect(await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)).toBeLessThanOrEqual(0);
});

test("a build without the part offers no ability, and its lists work as before", async ({ page }) => {
  const manifest = JSON.parse(JSON.stringify(build.manifest)) as typeof build.manifest;
  manifest.files = manifest.files.filter((file) => file.role !== "packages");
  await page.route(`**/data/${build.version.manifest}`, (route) => route.fulfill({ json: manifest }));
  await launch(page, "#/");
  await expect(page.getByRole("link", { name: "What should the app do?" })).toHaveCount(0);
  await launch(page, "#/all?f=tile,no-internet");
  await expect(question(page)).toHaveCount(0);
  const indexed = APPS.filter((app) => app.atlas.facets.noInternet === true).length;
  needs(indexed > 0, "app an index lists without the internet permission");
  await expect(countStatus(page)).toHaveText(`${indexed.toLocaleString("en")} of ${APPS.length.toLocaleString("en")} apps`);
  const panel = await openFilters(page);
  await expect(panel.getByRole("button", { name: `No internet permission ${indexed.toLocaleString("en")}`, exact: true })).toHaveAttribute("aria-pressed", "true");
  await expect(panel.getByRole("region", { name: "In the quick settings" })).toHaveCount(0);
  await expect(panel.getByText("What should the app do?")).toHaveCount(0);
});

test("on a wide screen the choices stand beside the list, which changes as they are made", async ({ page }) => {
  test.skip(!isWide(page), "wide layout");
  needs(holding("no-camera").length > 0, "app that never asks for the camera");
  await launch(page, "#/all");
  await question(page).click();
  const panel = await filtersSheet(page).boundingBox();
  const row = await appRows(page).first().boundingBox();
  expect(row && panel ? panel.x - row.x : 0, "px of the first row left clear").toBeGreaterThan(300);
  await option(filtersSheet(page), "no-camera").click();
  await expect(resultList(page).getByRole("listitem", { includeHidden: true }).first()).toHaveAttribute("aria-setsize", String(holding("no-camera").length));
});

test("one source that asks is enough for a no, and without a package's own list the indexes' lists decide", async ({ page: _page }, testInfo) => {
  test.skip(testInfo.project.name !== "desktop", "reads files only; run once");
  const ASKED = { "no-internet": "INTERNET", "no-camera": "CAMERA", "no-microphone": "RECORD_AUDIO" } as const;
  const wrong = APPS.flatMap((app) => {
    const lists = (["fdroid", "izzy"] as const).filter((origin) => app[origin]).map((origin) => ({ ...detailsOf(build, app.id, origin), count: app[origin]?.facts.noManifest ? Infinity : app[origin]?.facts.permissionCount ?? 0 }));
    if (lists.length === 0) return [];
    const whole = lists.every(({ permissions = [], count }) => permissions.length >= count);
    const answers = PACKAGES?.[app.id];
    /* A package read and found disabled as a whole leaves every ability open, whatever an index lists. */
    const packageRead = answers?.read !== undefined && (answers.read.permissions !== undefined || ABILITY_TOKENS.slice(0, 16).every((token) => answers.unknown.includes(token)));
    return (Object.entries(ASKED) as [keyof typeof ASKED, string][]).flatMap(([token, name]) => {
      const asks = lists.some(({ permissions = [] }) => permissions.includes(`android.permission.${name}`));
      const never = hasAbility(app, token);
      return (asks && never) || (!asks && !never && whole && !packageRead) ? [`${app.id}: ${token}`] : [];
    });
  });
  expect(wrong).toEqual([]);
});

test("a package that asks for the camera is not among the apps that never do, though the index lists nothing", async ({ page }) => {
  const app = APPS.find((candidate) => {
    const answers = PACKAGES?.[candidate.id];
    return answers?.read?.permissions && [candidate.fdroid, candidate.izzy].every((record) => (record?.facts.permissionCount ?? 0) === 0) && candidate.fdroid && !hasAbility(candidate, "no-camera") && !answers.unknown.includes("no-camera");
  });
  if (!SYNTHETIC) test.skip(!app, "no app differs so today");
  if (!app) throw new Error("the synthetic catalog has no such app");
  await launch(page, `#/search?q=${encodeURIComponent(app.name.toLowerCase())}`);
  await expect(rowOf(page, app.id)).toBeVisible();
  await launch(page, `#/search?q=${encodeURIComponent(app.name.toLowerCase())}&f=no-camera`);
  await expect(rowOf(page, app.id)).toHaveCount(0);
  await launch(page, `#/all?app=${app.id}`);
  const details = sheet(page).getByRole("region", { name: /^Details/ });
  const version = PACKAGES?.[app.id]?.read?.version;
  await expect(details).toContainText(version ? `Its package (${version})` : "Its package");
  await expect(details).not.toContainText("(null)");
  await expect(details.getByRole("link", { name: /^Camera/ })).toHaveCount(0);
});

test("a lens page's own phrase is taken away like the others: the list of all apps, the other choice kept, one step back from where it was", async ({ page }) => {
  const other = ABILITY_TOKENS.find((token) => token !== "no-internet" && holding(token, "no-internet").length > 0 && holding(token).length > holding(token, "no-internet").length);
  needs(other !== undefined, "ability that some apps have with the internet and some without");
  if (!other) return;
  await launch(page, "#/");
  await page.evaluate((hash) => { window.location.hash = hash; }, `#/lens/no-internet?f=${other}`);
  await expect(phrase(page, "no-internet")).toBeVisible();
  const both = ABILITY_TOKENS.filter((token) => token === other || token === "no-internet");
  await expect.poll(() => sentenceText(page)).toBe(said(...both));
  const before = entryOf(await snapshot(page));
  await phrase(page, "no-internet").click();
  await expect.poll(() => hashOf(page)).toBe(`#/all?f=${other}`);
  await expect.poll(() => sentenceText(page)).toBe(said(other));
  const controls = sentence(page).getByRole("button");
  await expect(controls.nth(Math.min(both.indexOf("no-internet"), 1)), "the focus is on what took its place, on the new page").toBeFocused();
  const after = entryOf(await snapshot(page));
  expect(after.idx, "a view that takes another's place adds no history entry").toBe(before.idx);
  expect(after.id, "and does not inherit its scroll position").not.toBe(before.id);
  await back(page);
  expect(hashOf(page)).toBe("#/");
});

test("in the filter sheet a phrase is taken away too, and the focus stays in the sheet", async ({ page }) => {
  needs(PAIR !== null, "two abilities an app has together");
  if (!PAIR) return;
  const [first, second] = PAIR;
  await launch(page, `#/all?f=${first},${second}`);
  const panel = await openFilters(page);
  const inPanel = (token: Token): Locator => panel.getByRole("button", { name: new RegExp(`^(${WORDS[token][2]}|${WORDS[token][3]}), remove$`) });
  await inPanel(first).click();
  await expect.poll(() => sentenceText(page, panel)).toBe(said(second));
  await expect(inPanel(second)).toBeFocused();
  await expect(option(panel, first)).toHaveAttribute("aria-pressed", "false");
  await page.keyboard.press("Enter");
  await expect(panel.getByText("What should the app do?", { exact: true })).toBeVisible();
  await expect(panel.getByRole("heading", { name: "Filters", exact: true })).toBeFocused();
  expect(hashOf(page)).toBe("#/all");
});

test("an app that asks for nothing but its own permission says so beside the figure", async ({ page }) => {
  const app = APPS.find((candidate) => hasAbility(candidate, "no-permissions") && ((PACKAGES?.[candidate.id]?.read?.permissions ?? 0) > 0));
  needs(app !== undefined, "app with only its own permission");
  if (!app) return;
  await launch(page, `#/all?app=${app.id}`);
  await expect(sheet(page).getByRole("region", { name: /^Details/ })).toContainText(/Permissions\s*\d+[\s\S]*the app’s own/i);
});
