/**
 * The full list: Explore's count of apps leads to every app the catalog
 * holds, by name, with nothing narrowing it. The page is a level like any
 * other: Back returns to Explore, and its address opens it again, a reload at
 * the same place in the list. Any number of regions and categories can be
 * chosen on it, and each stays in reach.
 */

import { expect, test } from "../lib/fixtures.ts";
import { isLink } from "../lib/catalog.ts";
import { build } from "../lib/pick.ts";
import { appRows, back, countStatus, currentSort, firstVisibleRowId, hashOf, launch, parseCount, ready, renderedRowIds, resultList, sheet, snapshot, sortButton } from "../lib/app.ts";

const APPS = build.apps.filter((app) => !isLink(app));
const TOTAL = `${APPS.length.toLocaleString("en")} ${APPS.length === 1 ? "app" : "apps"}`;
const names = new Intl.Collator("en", { sensitivity: "base", numeric: true });
/** The ids of every app in the order of their names, sorted here from the catalog's own order. */
const BY_NAME = [...APPS].sort((a, b) => names.compare(a.name, b.name) || names.compare(a.id, b.id)).map((app) => app.id);

test("from Explore, by keyboard: every app is listed by name with nothing narrowing it, a reload returns to the same place, and Back to Explore", async ({ page }) => {
  await launch(page, "#/");
  const root = await snapshot(page);
  const door = page.getByRole("main").getByRole("link", { name: `All ${TOTAL}`, exact: true });
  await expect(door).toBeInViewport();
  await door.focus();
  await page.keyboard.press("Enter");

  const heading = page.getByRole("main").getByRole("heading", { level: 1, name: "All apps", exact: true });
  await expect(heading).toBeVisible();
  await expect(page).toHaveTitle(/^All apps · /);
  expect(hashOf(page)).toBe("#/all");
  expect((await snapshot(page)).length - root.length).toBe(1);
  await expect(countStatus(page)).toHaveText(TOTAL);
  await expect(page.getByRole("button", { name: /, remove filter$/ })).toHaveCount(0);
  expect(await currentSort(page)).toBe("Name");

  /* End reaches the last app, and the set size a screen reader is given is the catalog's. */
  const rows = resultList(page).getByRole("listitem");
  await expect(rows.first()).toHaveAttribute("aria-setsize", String(APPS.length));
  const top = await renderedRowIds(page);
  expect(top, "the rows from the first on are in the order of the names").toEqual(BY_NAME.slice(0, top.length));
  await rows.first().getByRole("link").first().focus();
  await page.keyboard.press("End");
  const last = resultList(page).locator(`[aria-posinset="${APPS.length}"]`);
  await expect(last).toHaveAttribute("data-row", BY_NAME.at(-1) ?? "");
  await expect(last.locator(".row-link")).toBeFocused();

  await page.waitForTimeout(1300);
  const place = { row: await firstVisibleRowId(page), y: (await snapshot(page)).scrollY };
  expect(place.row, "End left the top of the list").not.toBe(BY_NAME[0]);
  await page.reload();
  await ready(page);
  await expect(heading).toBeVisible();
  await expect(countStatus(page)).toHaveText(TOTAL);
  await expect.poll(() => firstVisibleRowId(page), "the first row in view after the reload").toBe(place.row);
  expect(Math.abs((await snapshot(page)).scrollY - place.y), "px between the two places").toBeLessThanOrEqual(2);

  await back(page);
  expect(hashOf(page)).toBe("#/");
  await expect(door).toBeVisible();
});

test("a region chosen on the full list narrows it to that region's apps, and All regions brings every app back", async ({ page }) => {
  await launch(page, "#/all");
  const regions = page.getByRole("group", { name: "Narrow to regions" });
  const all = regions.getByRole("button", { name: `All regions ${APPS.length.toLocaleString("en")}`, exact: true });
  await expect(all).toHaveAttribute("aria-pressed", "true");
  /* The first chip after All regions: the wide layout leaves out the ones that do not fit. */
  const region = build.atlas.regions
    .map(({ id, name }) => ({ name, size: APPS.filter((app) => app.regions.has(id)).length }))
    .find(({ size }) => size > 0);
  if (!region) throw new Error("the catalog has no region");
  await regions.getByRole("button", { name: `${region.name} ${region.size}`, exact: true }).click();
  await expect.poll(async () => parseCount(await countStatus(page).innerText())).toBe(region.size);
  await all.click();
  await expect(countStatus(page)).toHaveText(TOTAL);
  expect(hashOf(page)).toBe("#/all");
});

test("with every region and category chosen beside an app's details, Tab reaches each active filter, whole on the screen and clear of the count, and half the window is left to the list", async ({ page }, testInfo) => {
  test.skip(testInfo.project.name !== "desktop", "wide layout");
  await page.setViewportSize({ width: 1024, height: 600 });
  const places = [
    ...build.atlas.regions.filter(({ id }) => APPS.some((app) => app.regions.has(id))).map(({ id }) => `r:${id}`),
    ...build.atlas.categories.filter(({ id }) => APPS.some((app) => app.categories.has(id))).map(({ id }) => `c:${id}`),
  ];
  await launch(page, `#/all?f=${places.join(",")}`);
  await appRows(page).first().click();
  await expect(sheet(page)).toBeVisible();
  await page.waitForTimeout(300);

  const filters = page.getByRole("group", { name: "Active filters" }).getByRole("button");
  await expect(filters).toHaveCount(places.length);
  const bar = await page.getByRole("group", { name: "Filters and sorting" }).boundingBox();
  const count = await countStatus(page).boundingBox();
  if (!bar || !count) throw new Error("no bar, or no count in it");
  expect(bar.height, "px of the window the bar takes").toBeLessThanOrEqual(300);
  await sortButton(page).focus();
  for (const filter of await filters.all()) {
    await page.keyboard.press("Tab");
    await expect(filter).toBeFocused();
    await expect(filter).toBeInViewport({ ratio: 1 });
    const box = await filter.boundingBox();
    if (!box) throw new Error("an active filter has no box");
    expect(box.x + box.width <= count.x || box.y >= count.y + count.height, `${await filter.innerText()}: clear of the count`).toBe(true);
  }
});
