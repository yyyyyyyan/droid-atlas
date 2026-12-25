/**
 * Entry pages (docs/ARCHITECTURE.md § Entry pages): what an address without
 * a "#" gives a crawler, a chat app, a reader without script and the app
 * itself, and which address the bar shows while the app is in use.
 *
 * The tags that need the site's own address are checked when the site under
 * test was built with one, which CI does.
 */

import AxeBuilder from "@axe-core/playwright";
import type { APIRequestContext, Page } from "@playwright/test";
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { servable } from "../../../app/src/router/address.ts";
import { expect, test } from "../lib/fixtures.ts";
import { back, closeSheetButton, isWide, launch, ready, resultList, rowOf, sheet, snapshot, typeHash } from "../lib/app.ts";
import { ABILITY_TOKENS, hasAbility, packagesOf, sheetHash } from "../lib/catalog.ts";
import { appsInCategory, build, featuredApp, regionName, requireShape, SYNTHETIC, TALL_LIST } from "../lib/pick.ts";
import { siteDir } from "../site.ts";

const APP = featuredApp();
const PAGE = `/app/${APP.id}`;
const CATEGORIES = [...build.categories.values()];
const SITEMAP = join(siteDir(), "sitemap.xml");
const LISTED = existsSync(SITEMAP) ? [...readFileSync(SITEMAP, "utf8").matchAll(/<loc>([^<]+)<\/loc>/g)].map((match) => match[1] ?? "") : [];
const SITE = LISTED[0] ?? null;
const ANSWERS = packagesOf(build);
const REAL_APPS = build.apps.filter((app) => app.listings.some((listing) => listing.kind === "app"));
/** The abilities some app has, each with its apps: the ones with a page. */
const ABLE = ANSWERS === null ? [] : ABILITY_TOKENS.map((id) => ({ id, apps: REAL_APPS.filter((app) => hasAbility(app, id)) })).filter(({ apps }) => apps.length > 0);
const CHOICE = ABLE.find(({ id }) => id === "tile") ?? ABLE[0];
const OTHER_CHOICE = ABLE.find((ability) => ability !== CHOICE);

const path = (page: Page): string => new URL(page.url()).pathname;
const shown = (page: Page): string => {
  const { pathname, hash } = new URL(page.url());
  return pathname + hash;
};
const attribute = (html: string, pattern: RegExp): string | null => pattern.exec(html)?.[1] ?? null;

async function inTurns<T>(items: readonly T[], work: (item: T) => Promise<void>): Promise<void> {
  const queue = [...items];
  await Promise.all(Array.from({ length: 16 }, async () => {
    for (let item = queue.shift(); item !== undefined; item = queue.shift()) await work(item);
  }));
}

const html = async (request: APIRequestContext, address: string): Promise<string> => (await request.get(address)).text();

test.describe("without script", () => {
  test.use({ javaScriptEnabled: false });

  test("an app's page has its name, one source's text with credit, its category and plain links that lead on", async ({ page }) => {
    await page.goto(PAGE);
    await expect(page).toHaveTitle(new RegExp(`^${APP.name.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")} · .+ · Droid Atlas$`));
    const main = page.getByRole("main");
    await expect(main.getByRole("heading", { level: 1 })).toHaveText(APP.name);
    const listed = APP.listings.find((listing) => listing.source === "awesome-shizuku" && listing.description)?.description ?? null;
    const text = APP.fdroid?.summary || APP.izzy?.summary || listed;
    await expect(main.getByText(/^From /)).toHaveCount(text ? 1 : 0);
    if (text) await expect(main.getByText(text, { exact: true })).toBeVisible();
    if (APP.fdroid?.summary) await expect(main.getByText(/^From F-Droid · App: .+ · F-Droid data: AGPL-3\.0$/)).toBeVisible();
    else if (APP.izzy?.summary) await expect(main.getByText(/^From IzzyOnDroid · App: .+ · IzzyOnDroid data: AGPL-3\.0 or later$/)).toBeVisible();
    const category = CATEGORIES.find((entry) => entry.id === APP.atlas.category);
    await main.getByRole("link", { name: category?.name, exact: true }).click();
    await expect(page).toHaveURL(new RegExp(`/cat/${category?.id}$`));
    await expect(main.getByRole("heading", { level: 1 })).toHaveText(category?.name ?? "");
    await expect(main.getByRole("listitem")).toHaveCount(appsInCategory(category?.id ?? "").length);
    await main.getByRole("link", { name: regionName(category?.region ?? ""), exact: true }).click();
    await expect(page).toHaveURL(new RegExp(`/region/${category?.region}$`));
    await main.getByRole("link", { name: "Droid Atlas, the map" }).click();
    await page.getByRole("link", { name: regionName(category?.region ?? "") }).click();
    await expect(page).toHaveURL(new RegExp(`/region/${category?.region}$`));
  });

  test("every page's text ends with what the script adds, and only the start page says that it needs it", async ({ page }) => {
    for (const address of [PAGE, `/cat/${APP.atlas.category}`, ...(CHOICE ? ["/phone", `/can/${CHOICE.id}`] : [])]) {
      await page.goto(address);
      const line = page.getByRole("main").getByText("JavaScript adds search, filters and full details.", { exact: true });
      await expect(line).toBeVisible();
      await expect(page.locator(".noscript")).toHaveCount(0);
      const gap = await line.evaluate((node) => {
        const before = node.closest("noscript")?.previousElementSibling ?? node.previousElementSibling;
        return node.getBoundingClientRect().top - (before?.getBoundingClientRect().bottom ?? 0);
      });
      expect(gap, address).toBeLessThanOrEqual(32);
    }
    await page.goto("/");
    await expect(page.getByText("Droid Atlas needs JavaScript to read the catalog.", { exact: true })).toBeVisible();
  });

  for (const width of [360, 1280]) {
    test(`nothing is wider than a window of ${width} px, and every link of the page itself answers`, async ({ page, request }) => {
      await page.setViewportSize({ width, height: 800 });
      for (const address of [PAGE, `/cat/${APP.atlas.category}`, ...(CHOICE ? ["/phone", `/can/${CHOICE.id}`] : [])]) {
        await page.goto(address);
        const { overflow, links } = await page.locator("html").evaluate((root) => ({
          overflow: root.scrollWidth - root.clientWidth,
          links: [...root.querySelectorAll<HTMLElement>("[href], [src]")].map((node) => node.getAttribute("href") ?? node.getAttribute("src") ?? ""),
        }));
        expect(overflow).toBeLessThanOrEqual(0);
        const own = links.map((link) => new URL(link, page.url())).filter((url) => url.origin === new URL(page.url()).origin);
        expect(own.length).toBeGreaterThan(5);
        for (const url of own) expect((await request.get(url.href)).status(), url.href).toBe(200);
      }
    });
  }

  for (const scheme of ["dark", "light"] as const) for (const layout of ["none", "enabled"] as const) {
    test(`axe finds nothing serious, ${scheme}, laid out for scripting: ${layout}`, async ({ browser, baseURL }) => {
      /* axe itself is a script, so the page is read in a context that allows it with the app's own scripts refused, and the layout for readers without script is asked for in the stylesheet. */
      const context = await browser.newContext({ baseURL, javaScriptEnabled: true, colorScheme: scheme, serviceWorkers: "block" });
      const page = await context.newPage();
      await page.route("**/assets/*.js", (route) => route.abort());
      await page.route("**/assets/*.css", async (route) => {
        const response = await route.fetch();
        const css = await response.text();
        expect(css).toMatch(/\(scripting: ?enabled\)/);
        await route.fulfill({ response, body: layout === "enabled" ? css : css.replace(/\(scripting: ?enabled\)/g, "(scripting: none)") });
      });
      for (const address of [PAGE, `/cat/${APP.atlas.category}`, "/region/" + (CATEGORIES.find((entry) => entry.id === APP.atlas.category)?.region ?? ""), ...(CHOICE ? ["/phone", `/can/${CHOICE.id}`] : []), "/app/none"]) {
        await page.goto(address);
        const { violations } = await new AxeBuilder({ page }).analyze();
        expect(violations.filter((found) => found.impact === "serious" || found.impact === "critical").map((found) => `${found.id}: ${found.nodes[0]?.html}`), address).toEqual([]);
      }
      await context.close();
    });
  }
});

/** The apps the '#' address alone leads to, by the rule the page writer and the app go by. */
const PAGELESS = build.apps.filter((app) => !servable(app.id));

test("every category, region and app has a page of its own that answers 200, and a place in the sitemap, but for the apps whose id can have none, which have neither", async ({ request }) => {
  test.info().annotations.push({ type: "apps without a page", description: PAGELESS.map((app) => app.id).join(", ") || "none" });
  if (SYNTHETIC) expect(PAGELESS.map((app) => app.id)).toEqual(["org.fixture.html"]);
  const held = CATEGORIES.filter((category) => appsInCategory(category.id).length > 0);
  const paged = new Set(PAGELESS.map((app) => app.id));
  const addresses = [...build.apps.filter((app) => !paged.has(app.id)).map((app) => `/app/${app.id}`), ...held.map((category) => `/cat/${category.id}`), ...new Set(held.map((category) => `/region/${category.region}`)), ...ABLE.map(({ id }) => `/can/${id}`), ...(ABLE.length > 0 ? ["/phone"] : [])];
  const linked = new Set<string>();
  await inTurns(addresses, async (address) => {
    const response = await request.get(address, { maxRedirects: 0 });
    expect(response.status(), address).toBe(200);
    const text = await response.text();
    expect(text, address).toContain('<main id="entry"');
    for (const [, href = ""] of text.matchAll(/<a [^>]*href="(\.[^"#]*)/g)) linked.add(new URL(href, `http://site${address}`).pathname);
  });
  expect([...linked].filter((link) => link !== "/" && !addresses.includes(link) && !link.startsWith("/data/licenses/")), "links to a page that is not there").toEqual([]);
  if (SITE !== null) expect(LISTED.map((address) => `/${address.slice(SITE.length)}`).sort()).toEqual(["/", ...addresses].sort());
  for (const { id } of PAGELESS) expect((await request.get(`/app/${encodeURIComponent(id)}`)).status(), id).toBe(404);
});

/** One app for each mix of what a caution can rest on. */
const CAUTIONED = [...new Map(build.apps.filter((app) => servable(app.id)).map((app) => {
  const { openness, shizuku, root, paid, archived, staleLink } = app.atlas.facets;
  const tags = app.listings.flatMap((listing) => listing.tags).sort();
  return [JSON.stringify([openness, shizuku, root, paid, archived, staleLink, app.atlas.repoMissing, tags, [app.fdroid, app.izzy].map((index) => index?.facts.antiFeatures)]), app] as const;
})).values()].slice(0, 24);

test("a page states every caution the app's own details state, before its links", async ({ page, request }) => {
  let stated = 0;
  for (const app of CAUTIONED) {
    await launch(page, `#/app/${app.id}`);
    await expect(sheet(page, app.name)).toBeVisible();
    const cautions = await sheet(page).evaluate((panel) => [
      ...[...panel.querySelectorAll(".fchip-caution, .fchip-alert, .sheet-warning")].map((node) => [node.textContent?.trim() ?? ""]),
      ...[...panel.querySelectorAll(".fact-caution .fact-value")].map((node) => [node.textContent?.trim() ?? "", node.closest(".fact")?.querySelector("dt")?.textContent?.trim() ?? ""]),
    ]);
    const { said, unnamed } = await page.evaluate((text) => {
      const article = new DOMParser().parseFromString(text, "text/html").querySelector("article");
      const words = (selector: string): string[] => [...(article?.querySelectorAll(selector) ?? [])].map((node) => node.textContent?.trim() ?? "");
      const facts = [...words(".fact dt"), ...words(".fact-value")];
      const links = article?.querySelector("h2");
      return {
        said: [...(article?.querySelectorAll(".fchip, .sheet-warning, .fact-value") ?? [])]
          .filter((node) => !links || (node.compareDocumentPosition(links) & Node.DOCUMENT_POSITION_FOLLOWING) !== 0).map((node) => node.textContent?.trim() ?? ""),
        unnamed: [...words(".fchip").filter((label) => !facts.some((fact) => fact.startsWith(label))), ...words(".fact").filter((_, at) => !words(".fact-source")[at])],
      };
    }, await html(request, `/app/${app.id}`));
    stated += cautions.length;
    expect(unnamed, `${app.id}: a caution without its source`).toEqual([]);
    const sourceless = await sheet(page).evaluate((panel) => {
      const shared = panel.querySelector("#sheet-facts span") !== null;
      const facts = [...panel.querySelectorAll(".fact-caution")];
      const named = facts.filter((line) => shared || line.querySelector(".fact-source")).flatMap((line) => [line.querySelector(".fact-value")?.textContent?.trim() ?? "", line.closest(".fact")?.querySelector("dt")?.textContent?.trim() ?? ""]);
      return [...panel.querySelectorAll(".sheet-terms .fchip-caution, .sheet-terms .fchip-alert")].map((node) => node.textContent?.trim() ?? "").filter((label) => !named.includes(label));
    });
    expect(sourceless, `${app.id}: a label in the details without a fact that names its source`).toEqual([]);
    for (const words of cautions) {
      /* "Gone" marks a link, which the page leaves out; a list's own tag is worded "Uses root" where the details say "Root". */
      if (words[0] === "Gone") continue;
      expect(words.some((word) => said.includes(word)) || (words[0] === "Uses root" && said.includes("Root")), `${app.id}: ${words.join(" / ")} in ${said.join(" / ")}`).toBe(true);
    }
  }
  expect(stated).toBeGreaterThan(0);
});

test("an ability's page names every app that has it and says how many have no answer; the drawn phone's leads to each; neither stands in a build that does not say", async ({ request }) => {
  if (ANSWERS === null) {
    for (const address of ["/phone", "/can/no-internet", "/can/tile"]) expect((await request.get(address)).status(), address).toBe(404);
    expect(LISTED.filter((address) => /\/(phone|can\/.*)$/.test(address))).toEqual([]);
    return;
  }
  expect(ABLE.length).toBeGreaterThan(0);
  const phone = await html(request, "/phone");
  for (const { id, apps } of ABLE) {
    const text = await html(request, `/can/${id}`);
    const linked = [...text.matchAll(/<li dir="auto"><a href="\.\.\/app\/([^"]+)">/g)].map((match) => match[1]);
    expect(linked.sort(), id).toEqual(apps.filter((app) => servable(app.id)).map((app) => app.id).sort());
    expect(attribute(text, /<p class="head-sub">([^<]+)<\/p>/), id).toBe(`${apps.length.toLocaleString("en")} ${apps.length === 1 ? "app" : "apps"}`);
    const silent = REAL_APPS.filter((app) => ANSWERS[app.id]?.unknown.includes(id) ?? !(id === "no-internet" && app.atlas.facets.noInternet !== null)).length;
    const note = attribute(text, /<p class="credit">([^<]+)<\/p>/) ?? "";
    expect(note, id).toMatch(/packages state this/);
    if (silent > 0) expect(note, id).toContain(`For ${silent.toLocaleString("en")} other ${silent === 1 ? "app" : "apps"} it is unknown.`);
    else expect(note, id).not.toContain("unknown");
    expect(phone, id).toContain(`href="./can/${id}"`);
  }
  expect((await request.get("/can/none")).status()).toBe(404);
});

test("every address in the sitemap answers 200, names itself as canonical and names a picture the site has", async ({ request }) => {
  test.skip(SITE === null, "the site under test was built without its address");
  expect(LISTED.length).toBeGreaterThan(build.apps.length);
  expect(new Set(LISTED).size).toBe(LISTED.length);
  const pictures = new Set<string>();
  await inTurns(LISTED, async (address) => {
    const response = await request.get(`/${address.slice(SITE?.length)}`, { maxRedirects: 0 });
    expect(response.status(), address).toBe(200);
    const text = await response.text();
    expect(attribute(text, /<link rel="canonical" href="([^"]+)"/), address).toBe(address);
    expect(attribute(text, /<meta property="og:url" content="([^"]+)">/), address).toBe(address);
    pictures.add(attribute(text, /<meta property="og:image" content="([^"]+)">/) ?? `none on ${address}`);
  });
  for (const picture of pictures) {
    const response = await request.get(`/${picture.slice(SITE?.length)}`);
    expect([response.status(), response.headers()["content-type"]], picture).toEqual([200, "image/png"]);
  }
  expect(await html(request, "/robots.txt")).toContain(`Sitemap: ${SITE}sitemap.xml`);
});

test("a cold visit to an app's address opens what the '#' form opens, as one entry, and keeps the address", async ({ page }) => {
  await launch(page, `#/app/${APP.id}`);
  await expect(sheet(page, APP.name)).toBeVisible();
  const old = await snapshot(page);
  expect(shown(page), "an old link comes to the same address").toBe(PAGE + sheetHash(APP));

  await page.goto(`${PAGE}?utm_source=chat`);
  await ready(page);
  await expect(sheet(page, APP.name)).toBeVisible();
  const cold = await snapshot(page);
  expect([cold.hash, cold.state?.idx, cold.state?.under]).toEqual([old.hash, old.state?.idx, old.state?.under]);
  expect(path(page)).toBe(PAGE);
});

test("a category's or region's address opens it and stays while it is on screen, narrowed, loaded again and left", async ({ page }) => {
  const region = CATEGORIES.find((category) => category.id === APP.atlas.category)?.region;
  for (const place of [`cat/${APP.atlas.category}`, `region/${region}`]) {
    await page.goto(`/${place}`);
    await ready(page);
    await expect(resultList(page)).toBeVisible();
    expect(shown(page)).toBe(`/${place}#/${place}`);
    await launch(page, `#/${place}?sort=stars`);
    expect(shown(page), "an old link comes to the same address").toBe(`/${place}#/${place}?sort=stars`);
    if (SITE !== null) await expect(page.locator("link[rel=canonical]")).toHaveAttribute("href", SITE + place);
    await page.reload();
    await ready(page);
    expect(shown(page)).toBe(`/${place}#/${place}?sort=stars`);
    await page.getByRole("navigation", { name: "Primary" }).getByRole("link", { name: "Search" }).click();
    await expect.poll(() => shown(page)).toBe("/#/search");
    await back(page);
    await expect.poll(() => shown(page)).toBe(`/${place}#/${place}?sort=stars`);
  }
});

test("an ability's address opens the list of every app that has it, the drawn phone's opens the phone, and the path follows what is asked", async ({ page }) => {
  requireShape(ANSWERS === null || Boolean(CHOICE && OTHER_CHOICE), "two abilities some app has");
  test.skip(ANSWERS === null, "the build does not say what apps do");
  if (!CHOICE || !OTHER_CHOICE) return;
  const { id, apps } = CHOICE;
  await page.goto(`/can/${id}`);
  const title = await page.title();
  await ready(page);
  expect(shown(page)).toBe(`/can/${id}#/all?f=${id}`);
  await expect(page.locator(".list > .say > [role=status]")).toHaveText(`${apps.length.toLocaleString("en")} ${apps.length === 1 ? "app" : "apps"}`);
  await expect(page, "a browser's own Share hands out the title the page has").toHaveTitle(title);
  if (SITE !== null) await expect(page.locator("link[rel=canonical]")).toHaveAttribute("href", `${SITE}can/${id}`);
  await page.reload();
  await ready(page);
  expect(shown(page)).toBe(`/can/${id}#/all?f=${id}`);

  await page.getByRole("link", { name: "Show on a phone" }).click();
  await expect.poll(() => shown(page)).toBe(`/can/${id}#/phone?f=${id}`);
  await page.locator(".view-phone .list > .say [role=button]").first().click();
  await expect.poll(() => shown(page)).toBe("/phone#/phone");
  if (SITE !== null) await expect(page.locator("link[rel=canonical]")).toHaveAttribute("href", `${SITE}phone`);

  for (const [hash, address] of [[`#/all?f=${id},${OTHER_CHOICE.id}`, "/"], [`#/all?q=a&f=${id}`, "/"], [`#/all?f=${id}&sort=stars`, "/"], ["#/all", "/"], [`#/search?f=${id}`, "/"], [`#/all?f=${id}`, `/can/${id}`]] as const) {
    await launch(page, hash);
    expect(path(page), hash).toBe(address);
  }
  await page.goto("/phone");
  await ready(page);
  expect(shown(page)).toBe("/phone#/phone");
  await expect(page.locator(".view-phone")).toBeVisible();
});

test("an ability's text stays until its list draws, and goes at once when the '#' asks for more than that choice", async ({ page }) => {
  test.skip(!CHOICE || !OTHER_CHOICE, "no two abilities some app has");
  await page.route("**/data/version.json", () => undefined);
  for (const [address, stays] of [[`/can/${CHOICE?.id}`, true], [`/can/${CHOICE?.id}#/all?f=${CHOICE?.id}`, true], ["/phone#/phone", true], [`/can/${CHOICE?.id}#/all?f=${CHOICE?.id},${OTHER_CHOICE?.id}`, false], ["/phone#/about", false]] as const) {
    await page.goto("about:blank");
    await page.goto(address, { waitUntil: "commit" });
    await expect(page.getByRole("navigation", { name: "Primary" })).toBeVisible();
    await expect(page.locator("#entry"), address).toHaveCount(stays ? 1 : 0);
  }
});

test("the last place, a category, is resumed at the site's root and comes back to its own address", async ({ page }) => {
  const place = `cat/${APP.atlas.category}`;
  await launch(page, `#/${place}`);
  await page.goto("about:blank");
  await launch(page);
  expect(shown(page)).toBe(`/${place}#/${place}`);
});

test("an address that ends in .html, which the host turns into the one without, opens the app", async ({ page }) => {
  await page.goto(`${PAGE}.html`);
  await ready(page);
  await expect(sheet(page, APP.name)).toBeVisible();
  expect(shown(page)).toBe(PAGE + sheetHash(APP));
});

test("the last place is resumed at the site's root only", async ({ page }) => {
  await launch(page, "#/about");
  await page.goto(PAGE);
  await ready(page);
  await expect(sheet(page, APP.name)).toBeVisible();
  await page.goto("/");
  await ready(page);
  expect(shown(page)).toBe(PAGE + sheetHash(APP));
});

test("the address is the app's while its details are open, through stepping, Back, closing and reload", async ({ page }) => {
  const category = CATEGORIES.find((entry) => appsInCategory(entry.id).filter((app) => app.listings.some((listing) => listing.kind === "app")).length > 1);
  test.skip(!category, "no category with two apps");
  await launch(page, `#/cat/${category?.id}`);
  expect(path(page)).toBe(`/cat/${category?.id}`);
  const rows = await resultList(page).locator("[data-row]").evaluateAll((all) => all.map((row) => row.getAttribute("data-row") ?? ""));
  const [first = "", second = ""] = rows;
  await rowOf(page, first).click();
  await expect(sheet(page)).toBeVisible();
  expect(shown(page)).toBe(`/app/${first}#/cat/${category?.id}?app=${first}`);

  await page.getByRole("button", { name: /^Next/ }).click();
  await expect.poll(() => shown(page)).toBe(`/app/${second}#/cat/${category?.id}?app=${second}`);

  const left = (await snapshot(page)).state;
  await page.reload();
  await ready(page);
  await expect(sheet(page)).toBeVisible();
  expect(shown(page)).toBe(`/app/${second}#/cat/${category?.id}?app=${second}`);
  expect((await snapshot(page)).state, "the entry is the one that was left").toMatchObject({ id: left?.id, idx: left?.idx });

  await back(page);
  await expect(sheet(page)).toBeHidden();
  expect(shown(page)).toBe(`/cat/${category?.id}#/cat/${category?.id}`);

  await rowOf(page, first).click();
  await closeSheetButton(page).click();
  await expect(sheet(page)).toBeHidden();
  expect(shown(page)).toBe(`/cat/${category?.id}#/cat/${category?.id}`);
});

test("Copy, Share and the title's canonical address follow the app on screen, with nothing behind a '#'", async ({ page, context, baseURL }) => {
  await context.grantPermissions(["clipboard-read", "clipboard-write"]);
  await page.addInitScript(() => {
    const shared: unknown[] = [];
    Object.assign(window, { shared });
    Object.defineProperty(navigator, "share", { configurable: true, value: (data: unknown) => Promise.resolve(void shared.push(data)) });
  });
  await launch(page, sheetHash(APP));
  const address = `${baseURL?.replace(/\/$/, "")}${PAGE}`;
  await sheet(page).getByRole("button", { name: "Copy link to this page" }).click();
  expect(await page.evaluate(() => navigator.clipboard.readText())).toBe(address);
  await sheet(page).getByRole("button", { name: "Share", exact: true }).click();
  expect(await page.evaluate(() => (window as unknown as { shared: { url: string }[] }).shared.map((data) => data.url))).toEqual([address]);
  const handOn = sheet(page).getByRole("button", { name: "Share this app", exact: true });
  await expect(handOn, "in sight as the details open").toBeInViewport({ ratio: 1 });
  await handOn.click();
  expect(await page.evaluate(() => (window as unknown as { shared: { url: string }[] }).shared.map((data) => data.url))).toEqual([address, address]);
  if (SITE !== null) {
    await expect(page.locator("link[rel=canonical]")).toHaveAttribute("href", `${SITE}${PAGE.slice(1)}`);
    await closeSheetButton(page).click();
    await expect(page.locator("link[rel=canonical]")).toHaveAttribute("href", `${SITE}cat/${APP.atlas.category}`);
  }
});

test("details opened by a link stand without a ring nobody's keyboard asked for", async ({ page }) => {
  test.skip(!isWide(page), "the panel of the wide layout");
  await page.goto(PAGE);
  await ready(page);
  await expect(sheet(page, APP.name)).toBeFocused();
  expect(await sheet(page, APP.name).evaluate((panel) => panel.matches(":focus-visible"))).toBe(false);
});

test("where the browser has no share sheet, the control at the top of the details copies the app's address", async ({ page, context, baseURL }) => {
  await context.grantPermissions(["clipboard-read", "clipboard-write"]);
  await page.addInitScript(() => Object.defineProperty(navigator, "share", { configurable: true, value: undefined }));
  await launch(page, sheetHash(APP));
  await sheet(page).getByRole("button", { name: "Copy link to this app", exact: true }).click();
  await expect(sheet(page).getByText("Copied", { exact: true })).toBeVisible();
  await expect.poll(() => page.evaluate(() => navigator.clipboard.readText())).toBe(`${baseURL?.replace(/\/$/, "")}${PAGE}`);
});

test("what the control at the top says belongs to the app that was copied, not to the next one", async ({ page, context }) => {
  await context.grantPermissions(["clipboard-read", "clipboard-write"]);
  await page.addInitScript(() => Object.defineProperty(navigator, "share", { configurable: true, value: undefined }));
  /* The words go after 1.8 seconds, which the clock does not reach by itself. */
  await page.clock.install();
  requireShape(CATEGORIES.some((category) => appsInCategory(category.id).length > 2), "a category with three apps");
  const category = CATEGORIES.find(({ id }) => appsInCategory(id).length > 2);
  await launch(page, `#/cat/${category?.id}`);
  await resultList(page).locator("[data-row] .row-link").first().click();
  const said = sheet(page).getByText("Copied", { exact: true });
  const copy = sheet(page).getByRole("button", { name: "Copy link to this app", exact: true });
  await copy.click();
  await expect(said).toBeVisible();
  await page.clock.pauseAt(Date.now() + 60_000);
  await copy.click();
  await expect(said).toBeVisible();
  await sheet(page).getByRole("button", { name: "Next result" }).click();
  await expect(said).toBeHidden();
  await page.clock.runFor(1000);
  await copy.click();
  await expect(said).toBeVisible();
  await page.clock.runFor(1000);
  await expect(said, "for its own 1.8 seconds").toBeVisible();
  await page.clock.runFor(1000);
  await expect(said).toBeHidden();
});

test("the manifest and the icons are found from every address the app shows", async ({ page, request }) => {
  /* The stylesheet is read once, as the page loads; these are looked up whenever the browser needs them. */
  const links = (): Promise<string[]> => page.locator("link:not([rel=canonical], [rel=stylesheet])").evaluateAll((all) => all.map((link) => (link as HTMLLinkElement).href));
  await launch(page, sheetHash(APP));
  const open = await links();
  await closeSheetButton(page).click();
  await expect.poll(() => path(page)).toBe(`/cat/${APP.atlas.category}`);
  expect(await links(), "the same addresses once the path has changed").toEqual(open);
  await page.goto(PAGE);
  await ready(page);
  expect(await links(), "and on a page one level down").toEqual(open);
  expect(open).toHaveLength(3);
  for (const address of open) expect((await request.get(address)).status(), address).toBe(200);
});

test("an app whose id can have no page is opened, shared, gone back to and loaded again by the form behind the '#', a retired id that leads to it included", async ({ page, context, baseURL }) => {
  const id = `${APP.id}.html`;
  const retired = "org.example.retired";
  await page.route("**/data/c/*/**", async (route) => {
    const response = await route.fetch();
    const body = (await response.text()).replaceAll(`"${APP.id}"`, `"${id}"`).replace('"redirects":{', `"redirects":{"${retired}":"${id}",`).replace(",}", "}");
    await route.fulfill({ response, body });
  });
  /* The parts no longer match the manifest, which only a page without `crypto.subtle` accepts. */
  await page.addInitScript(() => Object.defineProperty(crypto, "subtle", { value: undefined }));
  await context.grantPermissions(["clipboard-read", "clipboard-write"]);
  const list = `/cat/${APP.atlas.category}#/cat/${APP.atlas.category}`;
  const open = `/#/cat/${APP.atlas.category}?app=${id}`;
  const address = `#/app/${id}`;
  for (const asked of [address, `#/app/${retired}`]) {
    await page.goto("about:blank");
    await launch(page, asked);
    await expect(sheet(page, APP.name)).toBeVisible();
    expect(shown(page), asked).toBe(open);
    await sheet(page).getByRole("button", { name: "Copy link to this page" }).click();
    expect(await page.evaluate(() => navigator.clipboard.readText())).toBe(baseURL + address);
    if (SITE !== null) await expect(page.locator("link[rel=canonical]")).toHaveAttribute("href", SITE + address);
  }

  await closeSheetButton(page).click();
  await expect.poll(() => shown(page)).toBe(list);
  await rowOf(page, id).click();
  await expect.poll(() => shown(page)).toBe(open);
  await expect(sheet(page, APP.name)).toBeVisible();
  await page.reload();
  await ready(page);
  await expect(sheet(page, APP.name)).toBeVisible();
  expect(shown(page)).toBe(open);
  await back(page);
  await expect(sheet(page)).toBeHidden();
  expect(shown(page)).toBe(list);
});

test("a '#' typed on an app's page goes where it says", async ({ page }) => {
  await page.goto(PAGE);
  await ready(page);
  await typeHash(page, "#/about");
  await expect(page.getByRole("heading", { level: 1, name: "About" })).toBeVisible();
  expect(shown(page)).toBe("/#/about");
});

test("an address nothing stands at answers 404 with the way back to the map", async ({ page }) => {
  for (const address of ["/app/org.example.none", "/app", "/some/old/path", `${PAGE}/x`]) {
    const response = await page.goto(address);
    expect(response?.status(), address).toBe(404);
    await expect(page.getByRole("heading", { level: 1, name: "Not found" })).toBeVisible();
  }
  await launch(page, `#/cat/${APP.atlas.category}`);
  await page.goto("/app/org.example.none");
  await page.getByRole("link", { name: "Back to the map" }).click();
  await ready(page);
  await expect.poll(() => shown(page), "the map, not the last place").toBe("/#/");
});

test("an address of no app says so with the same way back without a service worker, and with one online and offline", async ({ browser, baseURL }) => {
  const context = await browser.newContext({ baseURL, serviceWorkers: "allow" });
  const page = await context.newPage();
  /* A region's id under cat/ and a source's category lead on behind the '#'; no page stands at either. */
  const pageless = [`/cat/${[...APP.regions][0]}`, `/cat/${encodeURIComponent(APP.listings[0]?.category ?? "")}`];
  const visit = async (address = "/app/unknown.app"): Promise<{ status: number | undefined; worker: boolean | undefined }> => {
    const response = await page.goto(address);
    await expect(page.getByRole("main").getByRole("heading", { level: 1 })).toHaveText("Not found");
    const seen = { status: response?.status(), worker: response?.fromServiceWorker() };
    await expect(page).toHaveTitle("Not found · Droid Atlas");
    await page.getByRole("link", { name: "Back to the map", exact: true }).click();
    await ready(page);
    await expect.poll(() => shown(page)).toBe("/#/");
    await expect(page.getByRole("heading", { level: 1, name: "Droid Atlas" })).toBeVisible();
    return seen;
  };
  for (const address of pageless) expect((await page.request.get(address)).status(), address).toBe(404);
  expect(await visit()).toEqual({ status: 404, worker: false });
  await page.evaluate(async () => {
    await navigator.serviceWorker.ready;
    if (!navigator.serviceWorker.controller) await new Promise((resolve) => navigator.serviceWorker.addEventListener("controllerchange", resolve, { once: true }));
  });
  for (const address of ["/app/unknown.app", ...pageless]) expect(await visit(address), address).toEqual({ status: 200, worker: true });
  await page.goto(pageless[0] ?? "");
  await ready(page);
  await page.reload();
  await expect(page.getByRole("main").getByRole("heading", { level: 1 }), "loaded again").toHaveText("Not found");
  await context.setOffline(true);
  expect(await visit()).toEqual({ status: 200, worker: true });
  await context.close();
});

test("the page's text stays until the app draws, is never followed by an empty screen, and focus stays where a launch leaves it", async ({ page }) => {
  let release = (): void => undefined;
  const held = new Promise<void>((resolve) => { release = resolve; });
  await page.route("**/data/version.json", async (route) => {
    await held;
    await route.continue();
  });
  await page.addInitScript(() => {
    const seen: string[] = [];
    Object.assign(window, { seen });
    const look = (): void => {
      const entry = document.getElementById("entry");
      const app = document.getElementById("main");
      if (document.body && (entry || seen.length)) seen.push(entry && app ? "both" : entry ? "entry" : app ? "app" : "none");
      if (seen.at(-1) !== "app") requestAnimationFrame(look);
    };
    requestAnimationFrame(look);
  });
  await page.goto(PAGE, { waitUntil: "commit" });
  await expect(page.getByRole("navigation", { name: "Primary" })).toBeVisible();
  await expect(page.locator("#entry").getByRole("heading", { level: 1, name: APP.name })).toBeVisible();
  await expect(page.getByText("Loading…"), "said once, where the details' buttons will stand").toHaveCount(1);
  await expect(page.locator(".entry-wait")).toBeInViewport({ ratio: 1 });
  const stood = await page.locator("#entry article").boundingBox();
  release();
  await ready(page);
  await expect(sheet(page, APP.name)).toBeVisible();
  expect(await page.evaluate(() => [...new Set((window as unknown as { seen: string[] }).seen)])).toEqual(["entry", "app"]);
  const settled = (await sheet(page, APP.name).boundingBox())?.y;
  expect(Math.abs((settled ?? 0) - (stood?.y ?? -99)), "the details stand where the text stood").toBeLessThanOrEqual(1);
  const focused = (): Promise<string> => page.evaluate(() => document.activeElement?.id || document.activeElement?.tagName || "");
  const here = await focused();
  await page.goto("about:blank");
  await launch(page, sheetHash(APP));
  await expect(sheet(page, APP.name)).toBeVisible();
  expect(here).toBe(await focused());
});

test("the details that took the text's place stay where they stand", async ({ page }) => {
  await page.addInitScript(() => {
    const tops: number[] = [];
    Object.assign(window, { tops });
    const look = (): void => {
      const details = document.querySelector("dialog[open].sheet, .sheet.is-panel")?.getBoundingClientRect();
      if (details) tops.push(Math.round(details.top + details.left));
      requestAnimationFrame(look);
    };
    requestAnimationFrame(look);
  });
  await page.goto(PAGE);
  await ready(page);
  await expect(sheet(page, APP.name)).toBeVisible();
  await page.waitForTimeout(1500);
  const places = await page.evaluate(() => [...new Set((window as unknown as { tops: number[] }).tops)]);
  expect(places, "one place, from the first frame to well after the last timer").toHaveLength(1);
});

test("trying again after a failed load says that it is loading, where the page's text no longer stands", async ({ page }) => {
  let failing = true;
  await page.route("**/data/version.json", (route) => (failing ? route.abort() : undefined));
  await page.goto(PAGE);
  const again = page.getByRole("button", { name: "Try again" });
  await expect(again).toBeVisible();
  failing = false;
  await again.click();
  await expect(page.getByText("Loading…")).toBeVisible();
});

test("a page whose '#' asks for another place shows none of its text on the way there, an app whose id only begins alike included", async ({ page }) => {
  await page.route("**/data/version.json", () => undefined);
  for (const hash of ["#/about", `#/search?q=${APP.id}`, `#/cat/${APP.atlas.category}?app=${APP.id}.other`]) {
    await page.goto("about:blank");
    await page.goto(PAGE + hash, { waitUntil: "commit" });
    await expect(page.getByText("Loading…")).toBeVisible();
    await expect(page.locator("#entry")).toHaveCount(0);
  }
});

test("a list read down to an app before the app has started stays at that app", async ({ page }) => {
  const tall = CATEGORIES.map((category) => ({ id: category.id, size: appsInCategory(category.id).length })).sort((a, b) => b.size - a.size)[0];
  test.skip(!tall || tall.size < TALL_LIST, "no list taller than a screen");
  let release = (): void => undefined;
  const held = new Promise<void>((resolve) => { release = resolve; });
  await page.route("**/data/version.json", async (route) => {
    await held;
    await route.continue();
  });
  await page.goto(`/cat/${tall?.id}`);
  await expect(page.getByRole("navigation", { name: "Primary" })).toBeVisible();
  const { id, top } = await page.evaluate(() => {
    const link = document.querySelectorAll<HTMLAnchorElement>("#entry li a")[10];
    window.scrollTo(0, (link?.getBoundingClientRect().top ?? 0) - 200);
    return { id: link?.pathname.split("/").pop() ?? "", top: [...document.querySelectorAll("#entry li a")].findIndex((other) => other.getBoundingClientRect().top >= 0) };
  });
  const first = await page.evaluate((index) => document.querySelectorAll<HTMLAnchorElement>("#entry li a")[index]?.pathname.split("/").pop() ?? "", top);
  release();
  await ready(page);
  await expect(resultList(page).locator(`[data-row="${first}"]`)).toBeInViewport();
  expect(await page.evaluate(() => window.scrollY)).toBeGreaterThan(0);
  expect(id).not.toBe("");
});
