/**
 * The entry pages: one HTML file for each address the site can be entered
 * at, written from the built catalog, with `sitemap.xml`, `robots.txt`, the
 * page for an unknown address and the preview cards. Each is the app's own
 * index page with a title, a description, preview tags and a readable text
 * of its own (docs/ARCHITECTURE.md § Entry pages).
 *
 * `ENTRY_PAGES` is the table of them: a new kind of page is one row here and
 * its name in `ENTRY_PATHS` (`src/router/address.ts`).
 *
 * Everything a source states is untrusted: it reaches a page only through
 * `escape`, and a link only through `links.ts`.
 *
 * One source per page. An app's page carries the text of a single source with
 * that source's credit and license, because texts under different licenses do
 * not combine into one file (docs/LICENSING.md §2.C).
 */

import { createHash } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { joinCatalog, SOURCE_PRIORITY } from "../../schema/join.ts";
import type { App, Catalog, Category, Region } from "../../schema/catalog.ts";
import type { AtlasPart, GithubPart, IconRecord, IndexPart, Manifest, PackageAnswers, SourcePart } from "../../schema/parts.ts";
import { ABILITIES, abilityTitle, choiceLabel, PLACE_LABELS, QUESTION, readPackages, type AbilityId } from "../src/catalog/abilities.ts";
import { RENAMED_CATEGORIES } from "../src/catalog/former.ts";
import { cautionsFor } from "../src/catalog/cautions.ts";
import { iconOwner, iconSourceWords } from "../src/catalog/credits.ts";
import { abilityNote, buildVocabulary, EMPTY_QUERY, offeredAbilities, runQuery } from "../src/catalog/filters.ts";
import { buildModel, type Model } from "../src/catalog/model.ts";
import { compareText, fold, licenseName, monogram, plural } from "../src/lib/format.ts";
import { actionsFor, isResource, LINK_FORMS, safeWebUrl } from "../src/links.ts";
import { PRODUCT_DESCRIPTION, PRODUCT_NAME } from "../src/product.ts";
import { appPath, climb, servable, type EntryPath } from "../src/router/address.ts";
import { CARD, cardStore, drawCard, drawHomeCard, type CardText } from "./cards.ts";

/** What the pages are written from: the joined catalog, and what stands beside it in the build. */
export interface EntrySource {
  catalog: Catalog;
  /** Each catalog's credit line, from the header its part opens with. */
  attribution: Readonly<Record<string, string>>;
  /** Each app's icon record, by the app's id. */
  icons: ReadonlyMap<string, IconRecord>;
  /** What the apps' packages declare; null in a build that does not say. */
  packages: PackageAnswers | null;
  /** Whether the site ships the text of a license. */
  hasLicenseText(id: string): boolean;
}

export interface EntryPage {
  /** The address, relative to the site's root. */
  path: string;
  /** The address this page stands in for, when it is not its own: that of the successor of a retired app id or a renamed category. An app whose id can have no page has one behind the '#'. */
  canonical?: string;
  title: string;
  description: string;
  card: CardText;
  /** The names from the region down to this page, each with its address. */
  trail: { name: string; path: string }[];
  /** The readable text, with links written from the site's root ("./…"). */
  body: string;
}

const DESCRIPTION_LENGTH = 200;
const HEAD = /<!--head-->[\s\S]*?<!--\/head-->/;
const REGIONS = /<!--regions-->[\s\S]*?<!--\/regions-->/;
const NO_SCRIPT = /\s*<noscript>[\s\S]*?<\/noscript>/;
const TITLE = /<title>[\s\S]*?<\/title>/;
const DESCRIPTION = /<meta name="description" content="[^"]*">/;

/** Text for markup and for attributes, without the control characters markup forbids. */
export function escape(text: string): string {
  return text
    .replace(/[\u0000-\u0008\u000b-\u001f\u007f-\u009f]/g, "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

/** Text on one line for a tag, where no element holds its direction: without the characters that would turn what follows it. */
function flat(text: string): string {
  return text.replace(/[\u200e\u200f\u202a-\u202e\u2066-\u2069]/g, "").replace(/\s+/g, " ").trim();
}

/** One line for a tag, cut at a word and marked where it is cut. */
export function clip(text: string, length: number = DESCRIPTION_LENGTH): string {
  const line = flat(text);
  const letters = [...line];
  if (letters.length <= length) return line;
  const kept = letters.slice(0, length - 1).join("");
  return `${kept.replace(/\s+\S{0,30}$/, "")}…`;
}

const link = (href: string, text: string): string => `<a href="${escape(href)}">${escape(text)}</a>`;
/** An ordinary web page, opened as the app opens one (docs/ARCHITECTURE.md § External links). A page holds no hand-off: the platform its links are built for has none. */
const outside = (href: string | null, text: string): string => (href ? `<a href="${escape(href)}" target="_blank" rel="noopener">${escape(text)}</a>` : escape(text));

const MARK = readFileSync(new URL("../icons/d1-mark-dark.svg", import.meta.url), "utf8")
  .replace(/^[\s\S]*?<svg[^>]*>|<\/svg>\s*$/g, "").replace(/ fill="[^"]*"/g, "");
const TO_MAP = `<a class="icon-btn" href="./#/" aria-label="${escape(PRODUCT_NAME)}, the map"><span class="mark" aria-hidden="true"><svg viewBox="136 104 256 304" focusable="false">${MARK}</svg></span></a>`;

/** For a reader without script, after the text the page has. */
const SCRIPT_ADDS = '<noscript><p class="entry-script">JavaScript adds search, filters and full details.</p></noscript>';

/** The page in the app's own frame: the header where the app draws it, in the color of a category's or region's place, then `content`. */
function view(region: string | null, over: string | null, name: string, sub: string | null, content: string): string {
  return `<main id="entry" class="main entry"><div class="view view-list place${region === null ? "" : ` has-region" data-tone="${escape(region)}`}">
<header class="place-head">${TO_MAP}<div class="head-main">${over ? `<p class="overline">${over}</p>` : ""}${name}</div>${sub ? `<p class="head-sub">${sub}</p>` : ""}</header>
${content}
${SCRIPT_ADDS}
</div></main>`;
}

interface Statement {
  text: string;
  /** The credit under the text, as markup. */
  credit: string;
}

/**
 * The one text an app's page carries, with its source's credit and license:
 * the summary of the first index that has one, else awesome-shizuku's
 * description, else none. GitHub's repository descriptions are not used.
 */
export function statementOf(app: App, source: Pick<EntrySource, "catalog" | "attribution" | "hasLicenseText">): Statement | null {
  const license = (id: string): string => (source.hasLicenseText(id) ? link(`./data/licenses/${id}.txt`, licenseName(id)) : escape(licenseName(id)));
  const { summary } = app;
  if (summary && (summary.origin === "fdroid" || summary.origin === "izzy")) {
    const form = LINK_FORMS[summary.origin];
    const pkg = app.index.find((index) => index.origin === summary.origin)?.pkg;
    const stated = app.licenses.find((entry) => entry.origin === summary.origin)?.value;
    const data = summary.origin === "fdroid" ? "AGPL-3.0-only" : "AGPL-3.0-or-later";
    return {
      text: summary.value,
      credit: `From ${outside(pkg ? form.href(pkg) : null, form.name)} · App: ${stated ? license(stated) : "no license stated"} · ${form.name} data: ${license(data)}`,
    };
  }
  const listing = app.listings.find((entry) => entry.source === "awesome-shizuku" && entry.description);
  const list = source.catalog.sources.find((entry) => entry.id === "awesome-shizuku");
  if (!listing?.description || !list) return null;
  const excerpt = /(…|\.\.\.)\s*$/.test(listing.description) ? " · Excerpt" : "";
  return {
    text: listing.description,
    credit: `From ${outside(safeWebUrl(list.url), source.attribution[list.id] ?? list.name)} · ${outside(safeWebUrl(list.licenseUrl), licenseName(list.license))}${excerpt}`,
  };
}

interface Places {
  /** The app's own model of the catalog, so that a page says, counts and links what the app does. */
  model: Model;
  regions: Map<string, Region>;
  categories: Map<string, Category>;
  /** The apps of each category that has any, by name. */
  held: Map<string, App[]>;
  /** The abilities some app has, in the app's order, each with its apps by name and the line the app shows over them. */
  abilities: Map<AbilityId, { apps: App[]; note: string }>;
}

/** Asked of the app's own model and filters, so that a page counts and says what the list it opens does. */
function abilitiesOf(model: Model): Places["abilities"] {
  if (!model.abilities) return new Map();
  const vocabulary = buildVocabulary(model);
  const scope = model.entries.filter((entry) => !entry.resource);
  return new Map(offeredAbilities(model, vocabulary).map((id) => {
    const query = { ...EMPTY_QUERY, filters: [id] };
    return [id, { apps: runQuery(vocabulary, scope, query).map((entry) => entry.app), note: abilityNote(vocabulary, scope, query) ?? "" }];
  }));
}

function placesOf(source: EntrySource): Places {
  const { catalog } = source;
  const model = buildModel(catalog, 0, source.packages);
  const held = new Map<string, App[]>();
  const named = catalog.apps.map((app) => ({ app, key: fold(app.name) })).sort((a, b) => compareText(a.key, b.key) || compareText(a.app.id, b.app.id));
  for (const { app } of named) held.set(app.category, [...(held.get(app.category) ?? []), app]);
  return {
    model,
    regions: new Map(catalog.regions.map((region) => [region.id, region])),
    categories: new Map(catalog.categories.map((category) => [category.id, category])),
    held,
    abilities: abilitiesOf(model),
  };
}

const titled = (...names: string[]): string => [...names.map(flat), PRODUCT_NAME].join(" · ");
const categoryPath = (id: string): string => `cat/${encodeURIComponent(id)}`;
const regionPath = (id: string): string => `region/${encodeURIComponent(id)}`;

function counted(apps: readonly App[]): string {
  return apps.every(isResource) ? plural(apps.length, "link", "links") : plural(apps.length, "app", "apps");
}

/** What the app's details caution about, before the links. The reason an index gives is that index's text, and is left to the app. */
function cautionParts(app: App, model: Model): { head: string; lines: string } {
  const entry = model.byId.get(app.id);
  if (!entry) return { head: "", lines: "" };
  const { badges, warning, lines } = cautionsFor(model, entry);
  return {
    head: (badges.length ? `<p class="sheet-terms">${badges.map(({ text, tone }) => `<span class="fchip fchip-${tone}">${escape(text)}</span>`).join("")}</p>` : "")
      + (warning ? `<p class="sheet-warning" role="note">${escape(warning)}</p>` : ""),
    lines: lines.length ? `<dl class="facts">${lines.map(({ label, value, sources }) => `<div class="fact"><dt>${escape(label)}</dt><dd class="fact-line fact-caution has-source"><span class="fact-value" dir="auto">${escape(value)}</span><span class="fact-source">${escape(sources.join(", "))}</span></dd></div>`).join("")}</dl>` : "",
  };
}

function appPage(app: App, source: EntrySource, places: Places): EntryPage {
  const category = places.categories.get(app.category);
  const region = places.regions.get(app.region);
  const statement = statementOf(app, source);
  const resource = isResource(app);
  const icon = !resource && app.icon && /^icons\/[0-9a-f]+\.webp$/.test(app.icon) ? app.icon : null;
  const record = icon ? source.icons.get(app.id) : undefined;
  const authors = app.index.filter((index) => index.author);
  const author = (authors.find((index) => index.origin === app.summary?.origin) ?? authors[0])?.author ?? null;
  /* What a catalog calls a link or a store's variant is that catalog's text: the links it adds are left to the app, and a variant is told by its package. The labels go after the actions are chosen, since which build a listing is of decides about them. */
  const plain = new Map(app.channels.map(({ type, pkg }) => [`${type}:${pkg}`, LINK_FORMS[type].name]));
  const links = actionsFor(app, "desktop", false, places.model.byId.get(app.id)?.sharesRepo)
    .filter((action) => action.webHref && !action.stale && !action.id.startsWith("extra-"))
    .map((action) => ({ ...action, label: plain.get(action.id) ?? action.label }));
  const { head, lines } = cautionParts(app, places.model);
  const picture = icon
    ? `<span class="ico has-img"><img src="./data/${icon}" alt="" width="56" height="56"></span>`
    : resource ? "" : `<span class="ico is-mono"><span class="mono" aria-hidden="true">${escape(monogram(app.name))}</span></span>`;
  const content = `<article>
<header class="sheet-head">${picture}<div class="sheet-title"><h1 dir="auto">${escape(app.name)}</h1>${author ? `<p class="sheet-meta" dir="auto">${escape(author)}</p>` : ""}</div></header>
${statement || head || lines ? `<div class="sheet-section">${head}${statement ? `<p class="sheet-summary" dir="auto">${escape(statement.text)}</p><p class="credit">${statement.credit}</p>` : ""}${lines}</div>` : ""}
${links.length ? `<div class="sheet-section"><h2 class="overline">Links</h2><ul class="entry-list">${links.map((action) => `<li>${outside(action.webHref, action.label)}${action.detail ? ` <span dir="ltr">${escape(action.detail)}</span>` : ""}</li>`).join("")}</ul></div>` : ""}
${record ? `<p class="credit">Icon: ${escape(iconOwner(record.author))} · ${escape(iconSourceWords(record.rule))} · ${record.license === "not stated" ? "no license stated" : escape(licenseName(record.license))}</p>` : ""}
</article>`;
  const place = [category?.name, region?.name].filter((name) => name !== undefined);
  return {
    path: appPath(app.id),
    title: titled(app.name, ...place.slice(0, 1)),
    description: statement ? clip(statement.text) : place.join(" · "),
    card: { over: category?.name ?? null, title: flat(app.name), corner: region?.name ?? null, region: app.region },
    trail: [
      ...(region ? [{ name: region.name, path: regionPath(region.id) }] : []),
      ...(category ? [{ name: category.name, path: categoryPath(category.id) }] : []),
      { name: app.name, path: appPath(app.id) },
    ],
    body: view(app.region, region ? link(`./${regionPath(region.id)}`, region.name) : null, category ? `<p class="entry-place">${link(`./${categoryPath(category.id)}`, category.name)}</p>` : "", listedBy(source.catalog, places.held.get(app.category) ?? []), content),
  };
}

function appPages(source: EntrySource, places: Places): EntryPage[] {
  const pages = source.catalog.apps.filter((app) => servable(app.id)).map((app) => appPage(app, source, places));
  const written = new Map(pages.map((page) => [page.path, page]));
  for (const retired of Object.keys(source.catalog.redirects)) {
    const successor = places.model.byId.has(retired) || !servable(retired) ? null : places.model.resolve(retired);
    if (!successor) continue;
    const address = appPath(successor.app.id);
    pages.push({ ...(written.get(address) ?? appPage(successor.app, source, places)), path: appPath(retired), canonical: address });
  }
  return pages;
}

/** The catalogs that list any of these apps, by name: the line the app shows under a category's name. */
function listedBy(catalog: Catalog, apps: readonly App[]): string {
  return SOURCE_PRIORITY.filter((id) => apps.some((app) => app.listings.some((listing) => listing.source === id)))
    .map((id) => escape(catalog.sources.find((source) => source.id === id)?.name ?? id)).join(" · ");
}

/** The names of apps, each a link to its page where its id can have one. */
function nameList(apps: readonly App[]): string {
  return `<ul class="entry-list">${apps.map((app) => `<li dir="auto">${servable(app.id) ? link(`./${appPath(app.id)}`, app.name) : escape(app.name)}</li>`).join("")}</ul>`;
}

function categoryPages({ catalog }: EntrySource, places: Places): EntryPage[] {
  return catalog.categories.flatMap((category) => {
    const apps = places.held.get(category.id);
    if (!apps) return [];
    const region = places.regions.get(category.region);
    return [{
      path: categoryPath(category.id),
      title: titled(category.name),
      description: [counted(apps), region?.name].filter(Boolean).join(" · "),
      card: { over: region?.name ?? null, title: category.name, corner: null, region: category.region },
      trail: [...(region ? [{ name: region.name, path: regionPath(region.id) }] : []), { name: category.name, path: categoryPath(category.id) }],
      body: view(category.region, region ? link(`./${regionPath(region.id)}`, region.name) : null, `<h1>${escape(category.name)}</h1>`, listedBy(catalog, apps), nameList(apps)),
    }];
  });
}

function regionPages({ catalog }: EntrySource, places: Places): EntryPage[] {
  return catalog.regions.flatMap((region) => {
    const categories = catalog.categories.filter((category) => category.region === region.id && places.held.has(category.id));
    if (!categories.length) return [];
    const apps = categories.flatMap((category) => places.held.get(category.id) ?? []);
    const rows = categories.map((category) => `<li>${link(`./${categoryPath(category.id)}`, category.name)} <span>${places.held.get(category.id)?.length ?? 0}</span></li>`).join("");
    const holds = plural(categories.length, "category", "categories");
    return [{
      path: regionPath(region.id),
      title: titled(region.name),
      description: `${counted(apps)} · ${holds}`,
      card: { over: null, title: region.name, corner: null, region: region.id },
      trail: [{ name: region.name, path: regionPath(region.id) }],
      body: view(region.id, null, `<h1>${escape(region.name)}</h1>`, holds, `<ul class="entry-list">${rows}</ul>`),
    }];
  });
}

const PHONE_PATH = "phone" satisfies EntryPath;
const abilityPath = (id: AbilityId): string => `can/${id}`;

/** The drawn phone in words: its places, and in each what can be chosen, as links to the choices' own pages. */
function phonePages(_: EntrySource, { abilities }: Places): EntryPage[] {
  if (abilities.size === 0) return [];
  const offered = ABILITIES.filter(({ id }) => abilities.has(id));
  const shown = [...new Set(offered.map(({ place }) => place))];
  const sections = shown.map((place) => `<h2 class="overline">${escape(PLACE_LABELS[place])}</h2><ul class="entry-list">${offered.filter((ability) => ability.place === place)
    .map(({ id }) => `<li>${link(`./${abilityPath(id)}`, choiceLabel(id))} <span>${(abilities.get(id)?.apps.length ?? 0).toLocaleString("en")}</span></li>`).join("")}</ul>`);
  return [{
    path: PHONE_PATH,
    title: titled(QUESTION),
    description: shown.map((place) => PLACE_LABELS[place]).join(" · "),
    card: { over: null, title: QUESTION, corner: null, region: null },
    trail: [{ name: QUESTION, path: PHONE_PATH }],
    body: view(null, null, `<h1>${escape(QUESTION)}</h1>`, null, sections.join("\n")),
  }];
}

function abilityPages(_: EntrySource, { abilities }: Places): EntryPage[] {
  return [...abilities].map(([id, { apps, note }]) => {
    const title = abilityTitle(id);
    const place = ABILITIES.find((ability) => ability.id === id)?.place;
    return {
      path: abilityPath(id),
      title: titled(title),
      description: `${counted(apps)} · ${note}`,
      card: { over: place ? PLACE_LABELS[place] : null, title, corner: null, region: null },
      trail: [{ name: QUESTION, path: PHONE_PATH }, { name: title, path: abilityPath(id) }],
      body: view(null, link(`./${PHONE_PATH}`, QUESTION), `<h1>${escape(title)}</h1>`, counted(apps), `<p class="credit">${escape(note)}</p>\n${nameList(apps)}`),
    };
  });
}

/** The table of entry pages: who writes the pages of each address. */
export const ENTRY_PAGES: Readonly<Record<EntryPath, (source: EntrySource, places: Places) => EntryPage[]>> = {
  "app/*": appPages,
  "cat/*": categoryPages,
  "region/*": regionPages,
  phone: phonePages,
  "can/*": abilityPages,
};

/**
 * A page at each address a renamed category had, standing in for where the app
 * leads from it (`catalog/former.ts`): the category that replaced it while
 * that holds an app, else its region.
 */
function renamedPages({ catalog }: EntrySource, written: ReadonlyMap<string, EntryPage>): EntryPage[] {
  return Object.entries(RENAMED_CATEGORIES).flatMap(([old, now]) => {
    const region = catalog.categories.find((category) => category.id === now)?.region;
    const page = written.get(categoryPath(now)) ?? (region === undefined ? undefined : written.get(regionPath(region)));
    return page && !written.has(categoryPath(old)) ? [{ ...page, path: categoryPath(old), canonical: page.path }] : [];
  });
}

export function entryPages(source: EntrySource): EntryPage[] {
  const places = placesOf(source);
  const pages = Object.values(ENTRY_PAGES).flatMap((write) => write(source, places));
  return [...pages, ...renamedPages(source, new Map(pages.map((page) => [page.path, page])))];
}

/** The site's absolute address with one trailing slash, or null for a build that was given none. */
export function siteAddress(given: string | null): string | null {
  if (!given) return null;
  const url = new URL(given);
  if ((url.protocol !== "https:" && url.protocol !== "http:") || url.search || url.hash || url.username) throw new Error(`not a site address: ${given}`);
  return url.href.replace(/\/*$/, "/");
}

interface HeadTags {
  title: string;
  description: string;
  path: string;
  alt: string;
  trail: EntryPage["trail"];
  card: string;
}

function headTags({ title, description, path, alt, trail, card }: HeadTags, site: string | null): string {
  const property = (name: string, value: string): string => `<meta property="${name}" content="${escape(value)}">`;
  const tags = [
    property("og:type", "website"),
    property("og:site_name", PRODUCT_NAME),
    property("og:title", title),
    property("og:description", description),
  ];
  if (site) {
    tags.unshift(`<link rel="canonical" href="${escape(site + path)}" data-site="${escape(site)}">`);
    tags.push(
      property("og:url", site + path),
      property("og:image", `${site}${card}`),
      property("og:image:type", "image/png"),
      property("og:image:width", String(CARD.width)),
      property("og:image:height", String(CARD.height)),
      property("og:image:alt", flat(alt)),
      `<meta name="twitter:card" content="summary_large_image">`,
    );
    if (trail.length) {
      const crumbs = {
        "@context": "https://schema.org",
        "@type": "BreadcrumbList",
        itemListElement: trail.map((step, index) => ({ "@type": "ListItem", position: index + 1, name: flat(step.name), item: site + step.path })),
      };
      tags.push(`<script type="application/ld+json">${JSON.stringify(crumbs).replace(/</g, "\\u003c")}</script>`);
    }
  }
  return tags.join("\n  ");
}

function put(html: string, slot: RegExp, content: string): string {
  if (!slot.test(html)) throw new Error(`the index page has no place for ${slot.source}`);
  return html.replace(slot, () => content);
}

/** One page: the app's index page with this entry's head and text. `card` is the picture's path, null where none is drawn. */
export function renderPage(template: string, page: EntryPage, site: string | null, card: string | null): string {
  const canonical = page.canonical ?? page.path;
  let html = put(template, TITLE, `<title>${escape(page.title)}</title>`);
  html = put(html, DESCRIPTION, `<meta name="description" content="${escape(page.description)}">`);
  html = put(html, HEAD, headTags({ ...page, path: canonical, alt: page.card.over ? `${page.card.title} · ${page.card.over}` : page.card.title, card: card ?? "" }, card === null ? null : site));
  html = put(html, NO_SCRIPT, "");
  return climb(html.replace('<div id="app"></div>', (app) => `${app}\n${page.body}`), page.path);
}

function homePage(template: string, regions: readonly Region[], site: string | null, card: string): string {
  const list = regions.map((region) => `<li>${link(`./${regionPath(region.id)}`, region.name)}</li>`).join("");
  const tags = headTags({ title: PRODUCT_NAME, description: PRODUCT_DESCRIPTION, path: "", alt: PRODUCT_NAME, trail: [], card }, site);
  const html = put(template, HEAD, `<!--head-->\n  ${tags}\n  <!--/head-->`);
  return put(html, REGIONS, `<!--regions--><ul class="entry-list">${list}</ul><!--/regions-->`);
}

/**
 * The page for an address nothing stands at. The host sends it for any
 * depth, so its links lead from the origin: from the site's own path when the
 * address is known, else from the top.
 */
export function notFoundPage(template: string, site: string | null): string {
  const root = site ? new URL(site).pathname : "/";
  let html = put(template, TITLE, `<title>${escape(titled("Not found"))}</title>`);
  html = put(put(html, HEAD, '<meta name="robots" content="noindex">'), NO_SCRIPT, "");
  html = html.replace(/\s*<script type="module"[^>]*><\/script>/g, "");
  html = html.replace('<div id="app"></div>', '<main class="status"><div class="status-inner"><h1 class="status-title">Not found</h1><div class="status-actions"><a class="btn" href="./#/">Back to the map</a></div></div></main>');
  return html.replaceAll('="./', () => `="${root}`);
}

/** The sitemap: the map, then every page that is its own canonical address. */
export function sitemap(pages: readonly EntryPage[], site: string): string {
  const paths = ["", ...pages.filter((page) => page.canonical === undefined).map((page) => page.path)];
  return `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${paths.map((path) => `<url><loc>${escape(site + path)}</loc></url>`).join("\n")}\n</urlset>\n`;
}

export function robots(site: string | null): string {
  return `User-agent: *\nAllow: /\n${site ? `\nSitemap: ${site}sitemap.xml\n` : ""}`;
}

/** The icon records by app: two apps may show the same file, each with a credit of its own. */
export function iconsByApp(records: readonly IconRecord[]): EntrySource["icons"] {
  return new Map(records.map((record) => [record.app, record]));
}

/** Reads the build a version file of a site's `data/` directory names, as the app would load it. */
export function readSource(data: string, version = "version.json"): EntrySource {
  const json = (path: string): unknown => JSON.parse(readFileSync(join(data, path), "utf8"));
  const { manifest: manifestPath } = json(version) as { manifest: string };
  const base = dirname(manifestPath);
  const { files } = json(manifestPath) as Manifest;
  const parts = <T>(role: string): T[] => files.filter((file) => file.role === role).map((file) => json(join(base, file.path)) as T);
  const [atlas] = parts<AtlasPart>("atlas");
  const [github] = parts<GithubPart>("github");
  const [credits] = parts<{ icons: IconRecord[] }>("icons");
  if (!atlas || !github) throw new Error(`${manifestPath} lists no atlas or no GitHub part`);
  const sources = parts<SourcePart>("source");
  const [packages] = parts<unknown>("packages");
  return {
    catalog: joinCatalog({ atlas, github, sources, indexes: parts<IndexPart>("index") }),
    attribution: Object.fromEntries(sources.map((part) => [part.info.id, part.header.attribution])),
    packages: packages === undefined ? null : readPackages(packages, atlas.apps),
    icons: iconsByApp(credits?.icons ?? []),
    hasLicenseText: (id) => /^[A-Za-z0-9.+-]+$/.test(id) && existsSync(join(data, "licenses", `${id}.txt`)),
  };
}

export interface EntryReport {
  pages: number;
  pageBytes: number;
  cards: number;
  cardBytes: number;
  /** Pictures found in the card store instead of drawn. */
  reused: number;
  /** Ids no page could be written for. */
  skipped: string[];
  milliseconds: number;
}

const CARDS = "cards";
const AT_ONCE = 16;

/**
 * Writes every entry page of a built site in place, from its own `index.html`
 * and catalog. Running it again gives the same files. Without the site's
 * address the pages carry no canonical and no preview address, no card is
 * drawn and no sitemap written: those need an absolute one. `cards` is a
 * directory that keeps the pictures between runs.
 */
export async function writeEntryPages(root: string, address: string | null, cards: string | null = null): Promise<EntryReport> {
  const start = performance.now();
  const site = siteAddress(address);
  const source = readSource(join(root, "data"));
  const template = readFileSync(join(root, "index.html"), "utf8");
  const pages = entryPages(source);
  const earlier = Object.keys(ENTRY_PAGES).map((path) => (path.endsWith("/*") ? path.slice(0, -2) : `${path}.html`));
  for (const path of [...earlier, CARDS]) rmSync(join(root, path), { recursive: true, force: true });
  rmSync(join(root, "sitemap.xml"), { force: true });

  const report: EntryReport = { pages: 0, pageBytes: 0, cards: 0, cardBytes: 0, reused: 0, skipped: source.catalog.apps.map((app) => app.id).filter((id) => !servable(id)), milliseconds: 0 };
  const write = (path: string, content: string | Buffer): void => {
    mkdirSync(dirname(join(root, path)), { recursive: true });
    writeFileSync(join(root, path), content);
  };
  const store = site && cards ? cardStore(cards) : undefined;
  const drawn = new Set<string>();
  const keep = (picture: Buffer): string => {
    const path = `${CARDS}/${createHash("sha256").update(picture).digest("hex").slice(0, 16)}.png`;
    if (!drawn.has(path)) {
      drawn.add(path);
      write(path, picture);
      report.cards += 1;
      report.cardBytes += picture.length;
    }
    return path;
  };

  const { apps } = source.catalog;
  const shown = source.catalog.regions.filter((region) => apps.some((app) => app.region === region.id));
  const mapped = shown.filter((region) => apps.some((app) => app.region === region.id && !isResource(app)));
  write("index.html", homePage(template, shown, site, site ? keep(await drawHomeCard(mapped, store)) : ""));
  write("404.html", notFoundPage(template, site));
  write("robots.txt", robots(site));
  if (site) write("sitemap.xml", sitemap(pages, site));

  const queue = [...pages];
  await Promise.all(Array.from({ length: AT_ONCE }, async () => {
    for (let page = queue.shift(); page; page = queue.shift()) {
      const html = renderPage(template, page, site, site ? keep(await drawCard(page.card, store)) : null);
      write(`${page.path}.html`, html);
      report.pages += 1;
      report.pageBytes += Buffer.byteLength(html);
    }
  }));
  report.reused = store?.finish() ?? 0;
  report.milliseconds = Math.round(performance.now() - start);
  return report;
}
