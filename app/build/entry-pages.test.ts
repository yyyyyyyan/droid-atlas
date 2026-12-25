import { readFileSync } from "node:fs";
import { describe, expect, test } from "vitest";
import type { App, Catalog, IndexFacts, ListingTag, SourceInfo } from "../../schema/catalog.ts";
import type { IconRecord } from "../../schema/parts.ts";
import { app, catalog, listing } from "../src/catalog/fixtures.ts";
import { factsFor, privilegeWarning, sheetChips, TAG_LABELS } from "../src/catalog/facts.ts";
import { buildModel } from "../src/catalog/model.ts";
import { ENTRY_PATHS, servable } from "../src/router/address.ts";
import { NEUTRAL_TONE, REGION_TONES } from "../src/ui/place.ts";
import { clip, ENTRY_PAGES, entryPages, escape, iconsByApp, notFoundPage, renderPage, robots, siteAddress, sitemap, statementOf, type EntryPage, type EntrySource } from "./entry-pages.ts";
import { fillTemplate } from "./site-files.ts";

const TEMPLATE = fillTemplate(readFileSync(new URL("../index.html", import.meta.url), "utf8"));
const SITE = "https://atlas.example/";
const CARD = "cards/0123456789abcdef.png";

const index = (origin: "fdroid" | "izzy", pkg: string): IndexFacts => ({
  origin, pkg, version: "1", updatedAt: null, addedAt: null, minSdk: null, targetSdk: null, sizeBytes: null, author: null,
  antiFeatures: [], antiFeatureReasons: {}, permissionCount: 0, declaresShizuku: false, declaresInternet: false,
});
const SHIZUKU: SourceInfo = {
  id: "awesome-shizuku", name: "awesome-shizuku", url: "https://github.com/timschneeb/awesome-shizuku", license: "CC-BY-SA-3.0",
  licenseUrl: "https://creativecommons.org/licenses/by-sa/3.0/", commit: "0".repeat(40), committedAt: "2026-11-01T00:00:00Z", entries: 1, anomalies: [],
};

function source(apps: App[], more: Partial<Catalog> = {}): EntrySource {
  return {
    catalog: catalog({ apps, sources: [SHIZUKU], ...more }),
    attribution: { "awesome-shizuku": "awesome-shizuku by timschneeb and contributors" },
    icons: new Map(),
    packages: null,
    hasLicenseText: (id) => id !== "Custom",
  };
}

const base = catalog();
const place = { category: base.categories[0]?.id ?? "", region: base.categories[0]?.region ?? "" };
const make = (fields: Partial<App>): App => app({ ...place, ...fields });
const pageOf = (from: EntrySource, path: string): EntryPage => {
  const page = entryPages(from).find((candidate) => candidate.path === path);
  if (!page) throw new Error(`no page at ${path}`);
  return page;
};
const render = (from: EntrySource, path: string, site: string | null = SITE): string => renderPage(TEMPLATE, pageOf(from, path), siteAddress(site), site ? CARD : null);

describe("the table of entry pages", () => {
  test("has a writer for every entry address, and each writes only under its own", () => {
    expect(Object.keys(ENTRY_PAGES).sort()).toEqual([...ENTRY_PATHS].sort());
    const paths = entryPages(source([make({ id: "org.a", name: "A" })])).filter((page) => page.canonical === undefined).map((page) => page.path);
    expect(paths).toEqual(["app/org.a", `cat/${place.category}`, `region/${place.region}`]);
  });

  test("a category or region that holds nothing has no page", () => {
    expect(entryPages(source([]))).toEqual([]);
  });

  test("a retired id has its successor's page under the successor's address, and none without a successor", () => {
    const from = source([make({ id: "org.new", name: "New" })], { redirects: { "org.old": "org.new", "org.gone": null } });
    expect(entryPages(from).filter((page) => page.path.startsWith("app/")).map((page) => [page.path, page.canonical])).toEqual([["app/org.new", undefined], ["app/org.old", "app/org.new"]]);
    expect(render(from, "app/org.old")).toContain('<link rel="canonical" href="https://atlas.example/app/org.new"');
    expect(sitemap(entryPages(from), SITE)).not.toContain("org.old");
  });

  test.each(["org.new.html", "a".repeat(251)])("a retired id whose successor can have no page keeps one of its own, which leads to the successor's address behind the '#' (%s)", (successor) => {
    const from = source([make({ id: successor, name: "New" })], { redirects: { "org.old": successor, "org.older": "org.old" } });
    const pages = entryPages(from);
    expect(pages.filter((page) => page.path.startsWith("app/")).map((page) => [page.path, page.canonical])).toEqual([["app/org.old", `#/app/${successor}`], ["app/org.older", `#/app/${successor}`]]);
    const html = render(from, "app/org.old");
    expect(html).toContain(`<link rel="canonical" href="https://atlas.example/#/app/${successor}"`);
    expect(html).toContain('<h1 dir="auto">New</h1>');
    for (const page of pages) expect(render(from, page.path)).not.toMatch(/href="\.[^"#]*app\//);
    expect(sitemap(pages, SITE)).not.toMatch(/app\//);
  });

  test("a renamed category's address has the page of the one that replaced it, or of its region while that holds nothing", () => {
    const categories = [{ id: "movie-tv-trackers", name: "Movie & TV Trackers", region: "personal", remainder: false }, { id: "music-making", name: "Music Making", region: "personal", remainder: false }];
    const from = source([make({ id: "org.a", name: "A", category: "movie-tv-trackers", region: "personal" })], { categories });
    const renamed = entryPages(from).filter((page) => page.canonical !== undefined).map((page) => [page.path, page.canonical]);
    expect(renamed).toEqual([["cat/music-tools", "region/personal"], ["cat/movies-tv", "cat/movie-tv-trackers"]]);
    expect(sitemap(entryPages(from), SITE)).not.toContain("movies-tv");
  });

  test("a category's card does not change with the number of its apps", () => {
    const one = pageOf(source([make({ id: "org.a", name: "A" })]), `cat/${place.category}`);
    const two = pageOf(source([make({ id: "org.a", name: "A" }), make({ id: "org.b", name: "B" })]), `cat/${place.category}`);
    expect(two.card).toEqual(one.card);
    expect(two.description).not.toBe(one.description);
  });

  test("ids that differ only in case are two pages; an id the host reads as another address has none", () => {
    const every = "Aa0._-Zz9";
    const from = source(["org.App", "org.app", every, "index", "Index", "..", "x.html"].map((id) => make({ id, name: id })));
    expect(entryPages(from).map((page) => page.path).filter((path) => path.startsWith("app/"))).toEqual(["app/org.App", "app/org.app", `app/${every}`]);
    expect(servable("a".repeat(251))).toBe(false);
  });
});

describe("what an app should do", () => {
  const read = { version: "1", from: "fdroid", on: "2026-11-01" } as const;
  const from: EntrySource = {
    ...source([
      make({ id: "org.b", name: "Beta <b>", summary: { value: "Text of the index.", origin: "fdroid" }, index: [index("fdroid", "org.b")] }),
      make({ id: "org.a", name: "Alpha" }), make({ id: "org.c", name: "Gamma" }), make({ id: "org.d", name: "Unread" }),
      make({ id: "guide", name: "Guide", listings: [listing({ kind: "resource" })] }),
    ]),
    packages: {
      "org.b": { yes: ["tile", "no-camera"], unknown: [], read }, "org.a": { yes: ["tile"], unknown: ["photo"], read },
      "org.c": { yes: [], unknown: ["photo"], read }, guide: { yes: ["widget"], unknown: [] },
    },
  };
  const asked = (all: EntryPage[]): string[] => all.map((page) => page.path).filter((path) => /^(phone|can\/)/.test(path));

  test("a page for each ability some app has and one for the drawn phone, and none in a build that does not say", () => {
    expect(asked(entryPages(from))).toEqual(["phone", "can/tile", "can/no-camera"]);
    expect(asked(entryPages({ ...from, packages: null }))).toEqual([]);
    expect(asked(entryPages({ ...from, packages: {} }))).toEqual([]);
    expect(sitemap(entryPages(from), SITE)).toContain("<loc>https://atlas.example/can/tile</loc>");
  });

  test("an ability's page has its sentence, the number and names of its apps, whose word it is and how many have no answer, and no source's text", () => {
    const page = pageOf(from, "can/tile");
    expect(page.title).toBe("Apps that put a switch in the quick settings · Droid Atlas");
    expect(page.description).toBe("2 apps · The apps’ packages state this. For 1 other app it is unknown.");
    expect(page.card).toEqual({ over: "In the quick settings", title: "Apps that put a switch in the quick settings", corner: null, region: null });
    const html = render(from, "can/tile");
    expect(html).toContain("<h1>Apps that put a switch in the quick settings</h1>");
    expect(html).toContain('<ul class="entry-list"><li dir="auto"><a href="../app/org.a">Alpha</a></li><li dir="auto"><a href="../app/org.b">Beta &lt;b&gt;</a></li></ul>');
    expect(html).toContain("The apps’ packages state this. For 1 other app it is unknown.</p>");
    expect(html).not.toContain("Text of the index.");
    expect(html).toContain('<a href="../phone">What should the app do?</a>');
    expect(pageOf(from, "can/no-camera").description, "who states it, and nobody else").toBe("1 app · F-Droid states this. For 1 other app it is unknown.");
  });

  test("the drawn phone's page has its places and in each what can be chosen, as links from the site's root", () => {
    const html = render(from, "phone");
    expect(html).toContain('<link rel="canonical" href="https://atlas.example/phone"');
    expect(html).toContain('<h2 class="overline">In the quick settings</h2><ul class="entry-list"><li><a href="./can/tile">A switch</a> <span>2</span></li></ul>');
    expect(html).toContain('<h2 class="overline">Permissions</h2><ul class="entry-list"><li><a href="./can/no-camera">No camera</a> <span>1</span></li></ul>');
    expect(html).not.toMatch(/When you share|On the home screen/);
  });
});

describe("one source per page", () => {
  const listed = listing({ source: "awesome-shizuku", description: "Text of the list." });
  const statement = (fields: Partial<App>): { text: string; credit: string } | null => statementOf(make({ listings: [listed], ...fields }), source([]));

  test("an index's summary comes first, with the app's license as that index states it and the index's own", () => {
    const text = statement({
      summary: { value: "Text of the index.", origin: "fdroid" }, index: [index("fdroid", "org.a")],
      licenses: [{ value: "MIT", origin: "github" }, { value: "GPL-3.0-only", origin: "fdroid" }],
    });
    expect(text?.text).toBe("Text of the index.");
    expect(text?.credit).toBe('From <a href="https://f-droid.org/packages/org.a/" target="_blank" rel="noopener">F-Droid</a> · App: <a href="./data/licenses/GPL-3.0-only.txt">GPL-3.0</a> · F-Droid data: <a href="./data/licenses/AGPL-3.0-only.txt">AGPL-3.0</a>');
    const izzy = statement({ summary: { value: "Izzy.", origin: "izzy" }, index: [index("izzy", "org.a")], licenses: [] });
    expect(izzy?.credit).toContain("no license stated · IzzyOnDroid data: ");
    expect(izzy?.credit).toContain("AGPL-3.0 or later");
  });

  test("then awesome-shizuku's description, credited to its authors under its license, and marked where it is an excerpt", () => {
    const text = statement({ summary: { value: "Text of the list.", origin: "awesome-shizuku" } });
    expect(text?.text).toBe("Text of the list.");
    expect(text?.credit).toBe('From <a href="https://github.com/timschneeb/awesome-shizuku" target="_blank" rel="noopener">awesome-shizuku by timschneeb and contributors</a> · <a href="https://creativecommons.org/licenses/by-sa/3.0/" target="_blank" rel="noopener">CC BY-SA 3.0</a>');
    expect(statement({ summary: null, listings: [listing({ source: "awesome-shizuku", description: "Cut…" })] })?.credit).toMatch(/ · Excerpt$/);
  });

  test("GitHub's description is not used: such a page has facts only", () => {
    const from = source([make({ id: "org.a", name: "A", summary: { value: "Text of GitHub.", origin: "github" }, listings: [listing({ description: null })] })]);
    const html = render(from, "app/org.a");
    expect(html).not.toContain("Text of GitHub.");
    expect(pageOf(from, "app/org.a").description).toBe(`${base.categories[0]?.name} · ${base.regions.find((region) => region.id === place.region)?.name}`);
  });

  test("the texts of two sources never stand on one page, nor a link's name from a list", () => {
    const from = source([make({
      id: "org.a", name: "A", summary: { value: "Text of the index.", origin: "fdroid" }, index: [index("fdroid", "org.a")],
      listings: [{ ...listed, extraLinks: [{ name: "Name of a link", url: "https://example.org/x" }] }],
    })]);
    expect(render(from, "app/org.a")).toContain("Text of the index.");
    expect(render(from, "app/org.a")).not.toMatch(/Text of the list|Name of a link/);
  });

  test("a list's name for a store's variant is left out, and the variant's own package tells it", () => {
    const channel = { type: "fdroid", pkg: "org.a", variant: null, listed: true } as const;
    const from = source([make({ id: "org.a", name: "A", channels: [channel, { ...channel, pkg: "org.a.beta", variant: "Words of a list" }] })]);
    const html = render(from, "app/org.a");
    expect(html).not.toContain("Words of a list");
    expect(html).toContain('packages/org.a.beta/" target="_blank" rel="noopener">F-Droid</a> <span dir="ltr">org.a.beta</span>');
  });

  test("the links are the ones the app offers on a computer: the releases only where Obtainium's source rule takes them", () => {
    const listed = { type: "fdroid", pkg: "org.a", variant: null, listed: true } as const;
    const repo = { host: "github", url: "https://github.com/a/a", slug: "a/a" } as const;
    const github = { stars: 1, pushedAt: "2026-10-01T00:00:00Z", archived: false, movedTo: null, forkOf: null, release: { tag: "1", publishedAt: "2026-10-01T00:00:00Z", hasApk: true } };
    const offers = (fields: Partial<App>, others: App[] = []): boolean =>
      render(source([make({ id: "org.a", name: "A", packages: ["org.a"], channels: [listed], repo, github, ...fields }), ...others]), "app/org.a").includes('href="https://github.com/a/a/releases"');
    expect(offers({}), "one app, one id").toBe(true);
    expect(offers({ repo: { ...repo, multiPackage: true } }), "a repository of several apps").toBe(false);
    expect(offers({}, [make({ id: "org.b", name: "B", repo })]), "one that two entries share").toBe(false);
    expect(offers({ github: { ...github, forkOf: "b/a" } }), "a fork").toBe(false);
    expect(offers({ github: { ...github, forkOf: "b/a" }, channels: [{ ...listed, pkg: "org.a.beta", variant: "Beta" }] }), "a fork of which only another build is listed").toBe(true);
  });

  test("the author is the one named by the index whose text the page carries, where it names one", () => {
    const named = (origin: "fdroid" | "izzy"): string => render(source([make({
      id: "org.a", name: "A", summary: { value: "Text.", origin }, index: [{ ...index("fdroid", "org.a"), author: "By F-Droid" }, { ...index("izzy", "org.a"), author: "By Izzy" }],
    })]), "app/org.a");
    expect(named("fdroid")).toContain("By F-Droid");
    expect(named("izzy")).toContain("By Izzy");
    expect(named("izzy")).not.toContain("By F-Droid");
  });
});

describe("cautions", () => {
  const evidence = (fields: Partial<App["evidence"]>): App["evidence"] => ({ ...base.apps[0]?.evidence, shizuku: [], root: [], archived: [], noInternet: [], openness: [], pricing: [], repository: [], ...fields });
  const facets = (fields: Partial<App["facets"]>): App["facets"] => ({ ...app().facets, ...fields });
  const foss = "android-foss" as const;
  const tagged = (tag: ListingTag, kind: "app" | "resource" = "app"): App => make({ listings: [listing({ kind, tags: [tag] })] });
  const closed = { openness: [{ value: "closed-source", origin: foss }] } as const;
  const KINDS: Record<string, [App, ...string[]]> = {
    "closed source": [make({ facets: facets({ openness: "closed-source" }), evidence: evidence({ openness: [...closed.openness] }) }), "Closed source"],
    "closed source with root": [make({ facets: facets({ openness: "closed-source", root: true }), evidence: evidence({ openness: [...closed.openness], root: [foss] }) }), "Closed source, with root access.", "Closed source", "Root"],
    "closed source with Shizuku": [make({ facets: facets({ openness: "closed-source", shizuku: true }), evidence: evidence({ openness: [...closed.openness], shizuku: [foss] }) }), "Closed source, with ADB-level access through Shizuku."],
    "closed source with both": [make({ facets: facets({ openness: "closed-source", shizuku: true, root: true }) }), "Closed source, with root and Shizuku access."],
    "source-available": [make({ facets: facets({ openness: "source-available" }) }), "Source-available"],
    "one of two sources says it is closed": [make({ facets: facets({ openness: "open-source" }), evidence: evidence({ openness: [...closed.openness, { value: "open-source", origin: "fdroid" }] }) }), "Closed source"],
    root: [make({ facets: facets({ root: true }), evidence: evidence({ root: [foss] }) }), "Root"],
    paid: [make({ facets: facets({ paid: true }), evidence: evidence({ pricing: [{ value: "paid", origin: foss }, { value: "trial", origin: foss }] }) }), "Paid", "Free trial"],
    "in-app purchases": [make({ facets: facets({ paid: true }), evidence: evidence({ pricing: [{ value: "iap", origin: foss }] }) }), "In-app purchases"],
    archived: [make({ facets: facets({ archived: true }), evidence: evidence({ archived: ["github"] }) }), "Archived"],
    "a repository that is gone": [make({ repoMissing: true }), "No longer exists"],
    "a listing that is gone": [make({ facets: facets({ staleLink: true }), channels: [{ type: "fdroid", pkg: "org.a", variant: null, listed: false }] }), "No longer in F-Droid"],
    "anti-features": [make({ index: [{ ...index("fdroid", "org.a"), antiFeatures: ["Tracking", "Else"], antiFeatureReasons: { Tracking: "Words of the index." } }] }), "Tracking", "Else"],
    ...Object.fromEntries((["paid", "iap", "trial", "ads", "root", "source-available", "closed-source", "archived"] as const).flatMap((tag) => [
      [`a list's tag: ${tag}`, [tagged(tag), TAG_LABELS[tag]]], [`a list's tag on a link: ${tag}`, [tagged(tag, "resource"), TAG_LABELS[tag]]],
    ])),
  };
  /** The whole texts of a page's elements, down to where its links begin. */
  const said = (html: string): string[] => html.slice(html.indexOf("<article>"), html.includes(">Links</h2>") ? html.indexOf(">Links</h2>") : undefined).split(/<[^>]*>/).map((text) => text.trim()).filter(Boolean);

  test.each(Object.entries(KINDS))("%s", (_, [subject, ...words]) => {
    const from = source([{ ...subject, id: "org.a" }]);
    const html = render(from, "app/org.a");
    for (const word of words) expect(said(html)).toContain(word);
    expect(html).not.toContain("Words of the index.");
    const model = buildModel(from.catalog, 0, null);
    const [entry] = model.entries;
    if (!entry || entry.resource) return;
    const texts = said(html);
    const warning = privilegeWarning(entry);
    /* "Shizuku" is no caution, and stands there only as the fact a warning that names it rests on. */
    const behind = (text: string): boolean => text === "Shizuku" && Boolean(warning?.includes(text)) && entry.app.evidence.shizuku.length > 0;
    for (const chip of sheetChips(entry)) expect(texts.includes(chip.text), chip.text).toBe(chip.tone === "caution" || chip.tone === "alert" || behind(chip.text));
    if (warning !== null) expect(texts).toContain(warning);
    for (const fact of factsFor(model, entry)) for (const line of fact.lines) {
      if (line.tone === "caution" || line.tone === "alert") expect(texts.includes(line.value) || texts.includes(fact.label), `${fact.label}: ${line.value}`).toBe(true);
    }
  });

  test.each(Object.entries(KINDS))("%s: the page names who says so", (_, [subject]) => {
    const { evidence: stated, facets: { archived, root, openness, paid } } = subject;
    const unstated = (openness !== "open-source" && openness !== null && stated.openness.length === 0) || (paid && stated.pricing.length === 0) || (root && stated.root.length === 0) || (archived && stated.archived.length === 0);
    const list: SourceInfo = { ...SHIZUKU, id: foss, name: "Android FOSS" };
    const html = render(source([{ ...subject, id: "org.a" }], { sources: [SHIZUKU, list] }), "app/org.a");
    const badges = [...html.matchAll(/<span class="fchip[^"]*">([^<]+)<\/span>/g)].map((match) => match[1] ?? "");
    const facts = [...html.matchAll(/<dt>([^<]+)<\/dt><dd[^>]*><span[^>]*>([^<]+)<\/span><span class="fact-source">([^<]*)<\/span>/g)].map(([, label, value, by]) => ({ label, value, by }));
    for (const badge of unstated ? [] : badges) expect(facts.some(({ label, value }) => label === badge || value === badge || value?.startsWith(badge)), badge).toBe(true);
    for (const { by } of facts) expect(["Android FOSS", "GitHub", "F-Droid"]).toContain(by);
  });

  test("a warning that names Shizuku says whether a list placed the app there or an index found the permission in its package", () => {
    const of = (shizuku: App["evidence"]["shizuku"], openness = "closed-source" as App["facets"]["openness"]): string[] => said(render(source([make({
      id: "org.a", name: "A", facets: facets({ openness, shizuku: true }), evidence: evidence({ openness: openness === "closed-source" ? [...closed.openness] : [], shizuku }),
    })]), "app/org.a"));
    const from = (texts: string[]): string[] => texts.slice(texts.indexOf("Shizuku")).filter((text) => !text.startsWith("<"));
    expect(from(of([foss]))).toEqual(["Shizuku", "Listed", foss]);
    expect(from(of(["fdroid"]))).toEqual(["Shizuku", "Requests the permission", "F-Droid"]);
    expect(from(of(["fdroid", foss]))).toEqual(["Shizuku", "Requests the permission", "F-Droid", "Shizuku", "Listed", foss]);
    expect(of([foss], "open-source"), "without the warning Shizuku is no caution").not.toContain("Shizuku");
  });

  test("a warning is one label and one fact with its source, whoever repeats it, and an app that calls for none has none", () => {
    const [subject] = KINDS["closed source with root"] ?? [];
    const texts = said(render(source([{ ...(subject as App), id: "org.a", listings: [listing({ tags: ["root", "closed-source"] })] }]), "app/org.a"));
    expect(texts.filter((text) => /root|closed|code|foss/i.test(text))).toEqual(["Closed source", "Root", "Closed source, with root access.", "Code", "Closed source", foss, "Root", "Uses root access", foss]);
    expect(render(source([make({ id: "org.a", name: "A", listings: [listing({ tags: ["recommended"] })] })]), "app/org.a")).not.toMatch(/fchip|sheet-warning|class="fact|Recommended/);
  });
});

describe("what a page says to a reader without script", () => {
  test("is what the script adds, in the page's own text, and the start page keeps its line", () => {
    const from = source([make({ id: "org.a", name: "A" })]);
    for (const path of ["app/org.a", `cat/${place.category}`, `region/${place.region}`]) {
      const html = render(from, path);
      expect(html).toMatch(/<noscript><p class="entry-script">JavaScript adds search, filters and full details\.<\/p><\/noscript>\n<\/div><\/main>/);
      expect(html.match(/<noscript>/g)).toHaveLength(1);
      expect(html).not.toContain("needs JavaScript");
    }
    expect(TEMPLATE).toContain("needs JavaScript to read the catalog.");
  });
});

describe("whose icon it is", () => {
  const SHARED = "icons/0123456789abcdef.webp";
  const record = (id: string, author: string, license: string): IconRecord => ({
    file: SHARED, fileLarge: SHARED, app: id, name: id, rule: "repo-launcher", original: { url: "https://example.org/icon.png", sha256: "0".repeat(64) },
    revision: null, retrieved: "2026-11-01T00:00:00Z", author, license, project: null, changes: "Resized.",
  });

  test("two apps that show the same picture each keep their own credit and license, in whatever order the records come", () => {
    const records = [record("org.a", "the First developers", "MIT"), record("org.b", "the Second developers", "Apache-2.0")];
    for (const given of [records, records.toReversed()]) {
      const from = { ...source([make({ id: "org.a", name: "A", icon: SHARED }), make({ id: "org.b", name: "B", icon: SHARED })]), icons: iconsByApp(given) };
      expect(render(from, "app/org.a")).toContain('<p class="credit">Icon: First developers · repository · MIT</p>');
      expect(render(from, "app/org.b")).toContain('<p class="credit">Icon: Second developers · repository · Apache-2.0</p>');
    }
  });

  test("an app without a record of its own is given nobody else's credit", () => {
    const from = { ...source([make({ id: "org.a", name: "A", icon: SHARED })]), icons: iconsByApp([record("org.b", "the Second developers", "MIT")]) };
    expect(render(from, "app/org.a")).not.toContain("Icon:");
  });
});

describe("hostile names and texts", () => {
  const NAME = `"><script>alert(1)</script></title>' onload=x $& $' $\` ="./ <!--/head-->`;
  const TEXT = `</p></main><script src=//evil.example></script> "quoted" & <img src=x onerror=y> \u0000\u0007`;
  const hostile = make({ id: "org.a", name: NAME, summary: { value: TEXT, origin: "fdroid" }, index: [{ ...index("fdroid", "org.a"), author: NAME }], licenses: [{ value: NAME, origin: "fdroid" }], website: "javascript:alert(1)" });

  test.each(["app/org.a", `cat/${place.category}`])("nothing of them is markup on %s", (path) => {
    const html = render(source([hostile]), path);
    const plain = render(source([make({ id: "org.a", name: "A", summary: { value: "B", origin: "fdroid" }, index: [{ ...index("fdroid", "org.a"), author: "C" }], licenses: [{ value: "D", origin: "fdroid" }] })]), path);
    const tags = (text: string): string[] => (text.match(/<\/?[a-z!][^\s>]*/gi) ?? []);
    expect(tags(html)).toEqual(tags(plain));
    expect(html).not.toMatch(/[\u0000-\u0008]|javascript:/);
    expect(html).toContain("$&amp; $&#39; $`");
  });

  test("a text that begins or goes on like a relative address is written as it is, in the tags and in the page", () => {
    const text = './run.sh starts it, as href="./run.sh" does';
    const html = render(source([make({ id: "org.a", name: "./A", summary: { value: text, origin: "fdroid" }, index: [index("fdroid", "org.a")] })]), "app/org.a");
    expect(html).toContain(`<meta name="description" content="${escape(text)}">`);
    expect(html).toContain(`<meta property="og:description" content="${escape(text)}">`);
    expect(html).toMatch(/<meta property="og:title" content="\.\/A · /);
    expect(html).toContain(`<p class="sheet-summary" dir="auto">${escape(text)}</p>`);
    expect(html).toContain('<script src="../theme.js">');
  });

  test.each(["constructor", "toString", "__proto__"])("a license, an icon's license and an anti-feature called %s are written as they are", (word) => {
    const id = "org.a";
    const from: EntrySource = {
      ...source([make({ id, name: "A", icon: "icons/0123456789abcdef.webp", summary: { value: "Text.", origin: "fdroid" }, index: [{ ...index("fdroid", id), antiFeatures: [word] }], licenses: [{ value: word, origin: "fdroid" }] })]),
      icons: iconsByApp([{ file: "", fileLarge: "", app: id, name: "A", rule: "fdroid-index", original: { url: "", sha256: "" }, revision: null, retrieved: "", author: "Ann", license: word, project: null, changes: "" }]),
      hasLicenseText: () => false,
    };
    const html = render(from, "app/org.a");
    expect(html).toContain(` · App: ${word} · `);
    expect(html).toContain(`<p class="credit">Icon: Ann · F-Droid · ${word}</p>`);
  });

  test("the structured data parses back to the name", () => {
    const json = /<script type="application\/ld\+json">([\s\S]*?)<\/script>/.exec(render(source([hostile]), "app/org.a"))?.[1] ?? "";
    const crumbs = JSON.parse(json) as { itemListElement: { name: string; item: string }[] };
    expect(crumbs.itemListElement.at(-1)).toMatchObject({ name: NAME, item: `${SITE}app/org.a` });
  });

  test("right-to-left text sets its own direction and cannot turn the tags around it", () => {
    const from = source([make({ id: "org.a", name: "\u202eمتصفح\u202c", summary: { value: "\u2067نص\u2069", origin: "fdroid" }, index: [index("fdroid", "org.a")] })]);
    const html = render(from, "app/org.a");
    expect(html).toContain('<h1 dir="auto">');
    expect(html).toContain('<p class="sheet-summary" dir="auto">');
    expect(html.slice(0, html.indexOf("</head>"))).not.toMatch(/[\u202a-\u202e\u2066-\u2069]/);
    expect(pageOf(from, "app/org.a").title.startsWith("متصفح · ")).toBe(true);
  });

  test("600 characters are whole in the page and one marked line in the tags", () => {
    const long = `${"word ".repeat(119)}ends.`;
    const from = source([make({ id: "org.a", name: "A", summary: { value: long, origin: "fdroid" }, index: [index("fdroid", "org.a")] })]);
    const { description } = pageOf(from, "app/org.a");
    expect([...description].length).toBeLessThanOrEqual(200);
    expect(description).toMatch(/ word…$/);
    expect(render(from, "app/org.a")).toContain(long);
    expect(clip("x".repeat(600))).toBe(`${"x".repeat(199)}…`);
    expect(clip("short\n text")).toBe("short text");
  });

  test("escaping covers both quotes and both brackets", () => {
    expect(escape(`<a b="c" d='e'>&`)).toBe("&lt;a b=&quot;c&quot; d=&#39;e&#39;&gt;&amp;");
  });
});

describe("addresses", () => {
  const from = source([make({ id: "org.a", name: "A" })]);

  test("every link of a page leads from one level down, so it works under any path", () => {
    const html = render(from, "app/org.a", "https://atlas.example/some/path");
    expect(html).not.toMatch(/(href|src)="\.\//);
    const local = [...html.matchAll(/(?:href|src)="(\.\.\/[^"]*)"/g)].map((match) => new URL(match[1] ?? "", "https://atlas.example/some/path/app/org.a").href);
    expect(local.length).toBeGreaterThan(6);
    for (const href of local) expect(href.startsWith("https://atlas.example/some/path/")).toBe(true);
    expect(html).toContain('<link rel="canonical" href="https://atlas.example/some/path/app/org.a"');
    expect(html).toContain(`content="https://atlas.example/some/path/${CARD}"`);
  });

  test("a link to another site opens beside the page without a way back into it, and the page's own links stay in the window", () => {
    const html = render(source([make({
      id: "org.a", name: "A", packages: ["org.a"], website: "https://example.org/", repo: { host: "github", url: "https://github.com/a/a", slug: "a/a" },
      summary: { value: "Text.", origin: "fdroid" }, index: [index("fdroid", "org.a")], licenses: [{ value: "MIT", origin: "fdroid" }], channels: [{ type: "fdroid", pkg: "org.a", variant: null, listed: true }],
    })]), "app/org.a");
    const links = [...html.slice(html.indexOf('id="entry"')).matchAll(/<a [^>]*href="([^"]*)"[^>]*>/g)].map(([tag, href = ""]) => ({ tag, away: /^\w+:/.test(href) }));
    expect(links.filter((link) => link.away)).toHaveLength(5);
    for (const { tag, away } of links) expect(tag.includes(' target="_blank" rel="noopener"'), tag).toBe(away);
  });

  test("without the site's address there is no absolute one: no canonical, no preview picture, no structured data", () => {
    const html = render(from, "app/org.a", null);
    expect(html).not.toMatch(/canonical|og:image|og:url|twitter:|ld\+json|null/);
    expect(html).toContain('<meta property="og:title"');
    expect(robots(null)).toBe("User-agent: *\nAllow: /\n");
  });

  test("the site's address is taken with or without its last slash, and nothing else is", () => {
    expect(siteAddress("https://atlas.example")).toBe(SITE);
    expect(siteAddress("https://atlas.example/sub")).toBe("https://atlas.example/sub/");
    expect(siteAddress("")).toBeNull();
    for (const bad of ["ftp://x.example/", "https://x.example/?a", "https://x.example/#a", "https://u@x.example/"]) expect(() => siteAddress(bad), bad).toThrow();
    expect(() => siteAddress("nonsense")).toThrow();
  });

  test("the sitemap lists the map and each page once; robots.txt names it", () => {
    const text = sitemap(entryPages(from), SITE);
    expect([...text.matchAll(/<loc>([^<]+)<\/loc>/g)].map((match) => match[1])).toEqual([SITE, `${SITE}app/org.a`, `${SITE}cat/${place.category}`, `${SITE}region/${place.region}`]);
    expect(robots(SITE)).toContain("Sitemap: https://atlas.example/sitemap.xml");
  });

  test("the page for an unknown address links from the site's root at any depth, and does not start the app", () => {
    const html = notFoundPage(TEMPLATE, "https://atlas.example/some/path/");
    expect(html).toContain('<a class="btn" href="/some/path/#/">');
    expect(html).not.toMatch(/="\.\.?\/|type="module"/);
    expect(notFoundPage(TEMPLATE, null)).toContain('<a class="btn" href="/#/">');
  });
});

test("the stylesheet gives each region on an entry page the tone the app gives it", () => {
  const css = readFileSync(new URL("../src/styles/base.css", import.meta.url), "utf8");
  const tones = Object.fromEntries([...css.matchAll(/\.entry \[data-tone="([a-z]+)"\] \{ --h: ([\d.]+); --cs: ([\d.]+); \}/g)].map((match) => [match[1], { h: Number(match[2]), cs: Number(match[3]) }]));
  expect({ ...tones, guides: NEUTRAL_TONE }).toEqual(REGION_TONES);
});

test("writing refuses an index page without the places it fills", () => {
  expect(() => renderPage("<!doctype html>", pageOf(source([make({ id: "org.a", name: "A" })]), "app/org.a"), null, null)).toThrow(/no place for/);
});
