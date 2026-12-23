/**
 * The full list: Explore's count of apps leads to every app the catalog
 * holds, by name, with nothing narrowing it. The page is a level like any
 * other: Back returns to Explore, and its address opens it again.
 */

import { expect, test } from "../lib/fixtures.ts";
import { isLink } from "../lib/catalog.ts";
import { build } from "../lib/pick.ts";
import { back, countStatus, currentSort, hashOf, launch, parseCount, ready, resultList, snapshot } from "../lib/app.ts";

const APPS = build.apps.filter((app) => !isLink(app));
const TOTAL = `${APPS.length.toLocaleString("en")} ${APPS.length === 1 ? "app" : "apps"}`;

test("from Explore, by keyboard: every app is listed with nothing narrowing it, a reload keeps it, and Back returns", async ({ page }) => {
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
  await rows.first().getByRole("link").first().focus();
  await page.keyboard.press("End");
  await expect(resultList(page).locator(`[aria-posinset="${APPS.length}"] .row-link`)).toBeFocused();

  await page.reload();
  await ready(page);
  await expect(heading).toBeVisible();
  await expect(countStatus(page)).toHaveText(TOTAL);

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
