import { describe, expect, test } from "vitest";
import { app, catalog, listing } from "../catalog/fixtures.ts";
import { buildModel } from "../catalog/model.ts";
import type { PackageAnswers } from "../../../schema/parts.ts";
import type { App, Channel } from "../catalog/schema.ts";
import { actionsFor } from "../links.ts";
import { obtainiumExport } from "./obtainium.ts";
import { createSaved, createSavedStore, type SavedItem } from "./saved.ts";

type Imported = { id: string; url: string; author: string; name: string; source: string };

/**
 * What Obtainium makes of a file, by its own rules: `import` and
 * `ExportSchema.fromJson` (lib/providers/apps_provider_import_export.dart),
 * `App.fromJson` (lib/models/app.dart), `_migrateFdroidOverrides`
 * (lib/providers/app_json_migration.dart), `isValidAppId`
 * (lib/utils/app_id_utils.dart) and each source's address pattern
 * (lib/app_sources/). It throws where Obtainium refuses the whole file.
 */
function importAsObtainium(text: string): Imported[] {
  const file = JSON.parse(text) as Record<string, unknown>;
  if (!Number.isInteger(file.schemaVersion) || (file.schemaVersion as number) > 2) throw new Error("schemaVersion");
  if (!Array.isArray(file.apps)) throw new Error("apps");
  return (file.apps as Record<string, unknown>[]).map((entry) => {
    for (const key of ["id", "url", "author", "name", "additionalSettings"]) if (typeof entry[key] !== "string") throw new Error(`${key} is not a string`);
    const { id, url, author, name, additionalSettings } = entry as Record<string, string>;
    if (!id || id.length > 255 || /[/\\\0]/.test(id) || id === "." || id === "..") throw new Error(`id ${id}`);
    const settings = JSON.parse(additionalSettings ?? "") as unknown;
    if (typeof settings !== "object" || settings === null || Array.isArray(settings)) throw new Error("additionalSettings is not a map");
    const repository = !("overrideSource" in entry) && /^https?:\/\/.+\/fdroid\/([^/]+(\/|\?)|[^/]+$)/.test(url ?? "") ? "FDroidRepo" : entry.overrideSource;
    const patterns: [string, RegExp][] = [
      ["GitHub", /^https?:\/\/(www\.)?github\.com\/[^/]+\/[^/]+$/i],
      ["FDroid", /^https?:\/\/(www\.)?f-droid\.org\/+packages\/+[^/?#]+$/i],
      ["IzzyOnDroid", /^https?:\/\/apt\.izzysoft\.de\/fdroid\/index\/apk\/[^/]+$/i],
    ];
    const source = repository ?? patterns.find(([, pattern]) => pattern.test(url ?? ""))?.[0];
    if (typeof source !== "string") throw new Error(`no source takes ${url}`);
    return { id: id ?? "", url: url ?? "", author: author ?? "", name: name ?? "", source };
  });
}

const channel = (type: Channel["type"], pkg: string, more: Partial<Channel> = {}): Channel => ({ type, pkg, variant: null, listed: true, ...more });

/** An app with releases on GitHub that carry an APK. */
function onGithub(slug: string, packages: string[], more: Partial<App> = {}): App {
  return app({ id: slug.replace("/", "-"), name: slug, packages, repo: { host: "github", url: `https://github.com/${slug}`, slug }, ...more } as Parameters<typeof app>[0]);
}

/** An app only a store has. */
function inStore(type: "fdroid" | "izzy", pkg: string, more: Partial<App> = {}): App {
  return app({ id: pkg, name: pkg, packages: [pkg], repo: null, github: null, channels: [channel(type, pkg)], ...more } as Parameters<typeof app>[0]);
}

/** What the catalog says of a release that was read: the APK's own id, by app id. */
const read = (ids: Record<string, string>): PackageAnswers =>
  Object.fromEntries(Object.entries(ids).map(([app, id]) => [app, { yes: [], unknown: [], read: { version: "1.0", from: "github", on: "2026-12-01", package: id } }]));

/** Every release read, each with the app's first id. */
const allRead = (apps: App[]): PackageAnswers => read(Object.fromEntries(apps.flatMap((one) => (one.packages[0] ? [[one.id, one.packages[0]]] : []))));

const exportedRead = (apps: App[], items?: SavedItem[], redirects?: Record<string, string>) => exported(apps, items, redirects, allRead(apps));

const savedInTurn = (apps: App[]): SavedItem[] => apps.map((one, at) => ({ id: one.id, packages: one.packages, repo: null, savedAt: 1000 - at }));

/** Exports what is stored: every app of the catalog, saved in turn with the first most recent, unless a test names the items. */
function exported(apps: App[], items: SavedItem[] = savedInTurn(apps), redirects: Record<string, string> = {}, stated: PackageAnswers = {}) {
  const model = buildModel(catalog({ apps, redirects }), 0, stated);
  const store = createSavedStore(null);
  store.update(() => ({ v: 1, items }));
  const saved = createSaved(model, store);
  const result = obtainiumExport(saved.view.value);
  return { ...result, model, apps: importAsObtainium(result.text), left: result.left.map(({ why, name }) => [why, name]) };
}

describe("the file for Obtainium, read by the rules of Obtainium v1.7.6 (9f0bb2c8), the same in v1.7.5 (fe2479d7)", () => {
  test("each source is taken for what it is, with its own id, address and author", () => {
    const { apps, count, left } = exportedRead([onGithub("owner/one", ["org.example.one"]), inStore("fdroid", "org.example.two"), inStore("izzy", "org.example.three")]);
    expect(apps).toEqual([
      { id: "org.example.one", url: "https://github.com/owner/one", author: "owner", name: "owner/one", source: "GitHub" },
      { id: "org.example.two", url: "https://f-droid.org/packages/org.example.two", author: "F-Droid", name: "org.example.two", source: "FDroid" },
      { id: "org.example.three", url: "https://apt.izzysoft.de/fdroid/index/apk/org.example.three", author: "IzzyOnDroid", name: "org.example.three", source: "IzzyOnDroid" },
    ]);
    expect([count, left]).toEqual([3, []]);
  });

  test("the checker refuses what Obtainium refuses, and sees the wrong source where overrideSource is left out", () => {
    const entry = { id: "org.example.a", url: "https://apt.izzysoft.de/fdroid/index/apk/org.example.a", author: "a", name: "a", additionalSettings: "{}", overrideSource: null };
    const file = (apps: object[], schemaVersion = 2): string => JSON.stringify({ schemaVersion, apps });
    expect(importAsObtainium(file([entry]))[0]?.source).toBe("IzzyOnDroid");
    const { overrideSource: _, ...without } = entry;
    expect(importAsObtainium(file([without]))[0]?.source).toBe("FDroidRepo");
    expect(() => importAsObtainium(file([entry], 3))).toThrow("schemaVersion");
    for (const key of ["id", "url", "author", "name"]) expect(() => importAsObtainium(file([{ ...entry, [key]: undefined }]))).toThrow(key);
  });

  test("where the release was read, the address is the one the app's own Add to Obtainium link gives, for every shape of source", () => {
    const moved = onGithub("old/name", ["org.example.moved"]);
    const shapes = [
      { ...moved, github: moved.github && { ...moved.github, movedTo: "new/name" } },
      onGithub("owner/both", ["org.example.both"], { channels: [channel("fdroid", "org.example.both")] }),
      onGithub("suite/apps", ["org.suite.mail"], { id: "mail", channels: [channel("fdroid", "org.suite.mail")] }),
      onGithub("suite/apps", ["org.suite.calendar"], { id: "calendar", channels: [channel("izzy", "org.suite.calendar")] }),
      inStore("izzy", "org.example.izzy"),
    ];
    const { apps, model } = exportedRead(shapes);
    const links = model.catalog.apps.map((one) => actionsFor(one, "android", false, model.byId.get(one.id)?.sharesRepo).find((action) => action.id === "obtainium")?.copyText);
    expect(apps.map((one) => one.url)).toEqual(links);
    expect(links).toEqual([
      "https://github.com/new/name", "https://github.com/owner/both", "https://f-droid.org/packages/org.suite.mail",
      "https://apt.izzysoft.de/fdroid/index/apk/org.suite.calendar", "https://apt.izzysoft.de/fdroid/index/apk/org.example.izzy",
    ]);
  });

  test("nothing the reader wrote or chose is in the file, whatever is on the device", () => {
    const [kept, removed] = [onGithub("owner/kept", ["org.example.kept"]), onGithub("owner/removed", ["org.example.removed"])];
    const { text } = exportedRead([kept, removed], [
      { id: kept.id, packages: [], repo: null, savedAt: 1_712_345_678_901, note: "a private note", noteAt: 1_712_345_678_902 },
      { id: removed.id, packages: [], repo: null, savedAt: 5, removedAt: 6, note: "another" },
    ]);
    expect(Object.keys(JSON.parse(text) as object)).toEqual(["schemaVersion", "apps"]);
    expect((JSON.parse(text) as { apps: object[] }).apps.map((entry) => Object.keys(entry))).toEqual([["id", "url", "author", "name", "additionalSettings", "overrideSource"]]);
    expect(text).not.toMatch(/private|another|removed|17123456789|settings"/);
  });
});

describe("what stays behind, and why", () => {
  test("no release on GitHub with an APK and no listing: nothing to track, another forge included; a guide is left out as one", () => {
    const guide = app({ id: "guide", name: "Guide", packages: ["org.example.guide"], listings: [listing({ kind: "resource" })] });
    const forge = app({ id: "forge", name: "Forge", packages: ["org.example.forge"], github: null, repo: { host: "codeberg", url: "https://codeberg.org/a/b", slug: "a/b" } });
    const play = app({ id: "play", name: "Play", packages: ["org.example.play"], github: null, repo: null, channels: [channel("play", "org.example.play", { listed: null })] });
    const delisted = inStore("fdroid", "org.example.old", { channels: [channel("fdroid", "org.example.old", { listed: false })] });
    const { count, left } = exported([guide, forge, play, delisted]);
    expect([count, left]).toEqual([0, [["guide", "Guide"], ["source", "Forge"], ["source", "Play"], ["source", "org.example.old"]]]);
  });

  test("the releases are not written without a reading of one, whatever id the catalog has, nor for a shared repository with one", () => {
    const fork = onGithub("a/fork", []);
    const suite = [onGithub("b/suite", ["org.suite.a"], { id: "suite-a", name: "suite a" }), onGithub("b/suite", ["org.suite.b"], { id: "suite-b", name: "suite b" })];
    const { apps, left } = exported([
      onGithub("a/plain", ["org.example.plain"]),
      onGithub("a/none", []),
      onGithub("a/store-build", ["org.example.app.fdroid"]),
      onGithub("a/two-apps", ["org.example.first", "org.example.second"]),
      onGithub("a/variant", ["org.example.bare", "org.example.bare.fdroid"], { channels: [channel("play", "org.example.bare", { listed: null }), channel("fdroid", "org.example.bare.fdroid", { variant: "F-Droid build" })] }),
      onGithub("a/fork", ["org.upstream.app"], { github: fork.github && { ...fork.github, forkOf: "upstream/app" } }),
      onGithub("a/bad-id", ["../../etc"]),
      ...suite,
    ], undefined, undefined, { ...allRead(suite), ...read({ "a-bad-id": "../../etc" }) });
    expect(apps).toEqual([]);
    expect(left).toEqual(["a/plain", "a/none", "a/store-build", "a/two-apps", "a/variant", "a/fork", "a/bad-id", "suite a", "suite b"].map((name) => ["id", name]));
  });

  test("a release that was read goes with the id its APK states, also where the catalog has none, several, a build's or a fork's", () => {
    const fork = onGithub("a/fork", ["org.example.fork"]);
    const { apps, left } = exported([
      onGithub("a/plain", ["org.example.plain"], { channels: [channel("fdroid", "org.example.plain")] }),
      onGithub("a/none", []),
      onGithub("a/two", ["org.example.first", "org.example.second"]),
      onGithub("a/beta", ["org.example.app.beta"]),
      { ...fork, github: fork.github && { ...fork.github, forkOf: "upstream/app" } },
    ], undefined, undefined, read({ "a-plain": "org.example.plain", "a-none": "org.example.none", "a-two": "org.example.second", "a-beta": "org.example.app.beta", "a-fork": "org.example.fork" }));
    expect(apps.map(({ id, url }) => [id, url])).toEqual([
      ["org.example.plain", "https://github.com/a/plain"],
      ["org.example.none", "https://github.com/a/none"],
      ["org.example.second", "https://github.com/a/two"],
      ["org.example.app.beta", "https://github.com/a/beta"],
      ["org.example.fork", "https://github.com/a/fork"],
    ]);
    expect(left).toEqual([]);
  });

  test("without a reading a confirmed listing goes in place of the releases, though the app's own link, which states no id, gives those", () => {
    const listed = onGithub("a/direct", ["org.example.store"], { channels: [channel("izzy", "org.example.store")] });
    const unstated: PackageAnswers = { "a-direct": { yes: [], unknown: [], read: { version: "1.0", from: "github", on: "2026-12-01" } } };
    for (const stated of [undefined, unstated]) {
      const { apps, model } = exported([listed], undefined, undefined, stated);
      expect(apps.map(({ id, url, author }) => [id, url, author])).toEqual([["org.example.store", "https://apt.izzysoft.de/fdroid/index/apk/org.example.store", "IzzyOnDroid"]]);
      expect(model.catalog.apps.map((one) => actionsFor(one, "android", false).find((action) => action.id === "obtainium")?.copyText)).toEqual(["https://github.com/a/direct"]);
    }
  });

  test("where the released APK's id is in doubt, a confirmed listing of the app itself is the source, for the file and the app's own link alike", () => {
    const fork = onGithub("a/fork", ["org.example.fork"], { channels: [channel("fdroid", "org.example.fork")] });
    const { apps, left, model } = exported([
      { ...fork, github: fork.github && { ...fork.github, forkOf: "upstream/app" } },
      onGithub("a/build", ["org.example.app.fdroid"], { channels: [channel("fdroid", "org.example.app.fdroid")] }),
      onGithub("a/two", ["org.example.first", "org.example.second"], { channels: [channel("play", "org.example.first", { listed: null }), channel("izzy", "org.example.second")] }),
      onGithub("a/gone", ["org.example.gone.foss"], { channels: [channel("fdroid", "org.example.gone.foss", { listed: false })] }),
      onGithub("a/variant", ["org.example.x.beta"], { channels: [channel("izzy", "org.example.x.beta", { variant: "Beta" })] }),
      onGithub("a/unasked", ["org.example.y.foss"], { channels: [channel("play", "org.example.y.foss", { listed: null })] }),
    ]);
    expect(apps.map(({ id, url }) => [id, url])).toEqual([
      ["org.example.fork", "https://f-droid.org/packages/org.example.fork"],
      ["org.example.app.fdroid", "https://f-droid.org/packages/org.example.app.fdroid"],
      ["org.example.second", "https://apt.izzysoft.de/fdroid/index/apk/org.example.second"],
    ]);
    expect(left).toEqual([["id", "a/gone"], ["id", "a/variant"], ["id", "a/unasked"]]);
    const links = model.catalog.apps.map((one) => actionsFor(one, "android", false, model.byId.get(one.id)?.sharesRepo).find((action) => action.id === "obtainium")?.copyText);
    expect(links).toEqual([...apps.map((one) => one.url), "https://github.com/a/gone", "https://github.com/a/variant", "https://github.com/a/unasked"]);
  });

  test("an id that begins with another's is no variant of it: org.ex.mail.calendar is an app of its own", () => {
    const { count, left } = exported([onGithub("ex/mail", ["org.ex.mail", "org.ex.mail.calendar"], { channels: [channel("play", "org.ex.mail", { listed: null }), channel("play", "org.ex.mail.calendar", { listed: null })] })]);
    expect([count, left]).toEqual([0, [["id", "ex/mail"]]]);
  });

  test("a repository the catalog says ships several apps is treated as one that two entries share", () => {
    const suite = (id: string, more: Partial<App> = {}): App => onGithub(`ex/${id}`, [`org.ex.${id}`], { repo: { host: "github", url: `https://github.com/ex/${id}`, slug: `ex/${id}`, multiPackage: true }, ...more });
    const { apps, left } = exported([suite("listed", { channels: [channel("izzy", "org.ex.listed")] }), suite("unlisted")], undefined, undefined, read({ "ex-listed": "org.ex.listed", "ex-unlisted": "org.ex.unlisted" }));
    expect(apps.map((one) => one.url)).toEqual(["https://apt.izzysoft.de/fdroid/index/apk/org.ex.listed"]);
    expect(left).toEqual([["id", "ex/unlisted"]]);
  });

  test("every suffix that names one build of an app puts a listing before the releases, and a name that only ends like one does not", () => {
    const doubtful = ["fdroid", "foss", "floss", "oss", "libre", "play", "gplay", "playstore", "free", "reproducible", "stable", "beta", "alpha", "nightly", "preview", "canary", "edge", "FDroid"];
    const { apps } = exportedRead([...doubtful, "loss", "boss", "display", "fdroidtools"].map((end) => onGithub(`a/${end}`, [`org.example.${end}`], { channels: [channel("fdroid", `org.example.${end}`)] })));
    expect(apps.filter(({ author }) => author === "F-Droid").map((one) => one.id)).toEqual(doubtful.map((end) => `org.example.${end}`));
    expect(apps.filter(({ author }) => author === "a").map((one) => one.id)).toEqual(["org.example.loss", "org.example.boss", "org.example.display", "org.example.fdroidtools"]);
  });

  test("of two saved apps with one package id the last saved goes, since Obtainium holds one per id", () => {
    const { apps, left } = exportedRead([onGithub("a/fork", ["org.example.app"]), onGithub("b/original", ["org.example.app"])]);
    expect(apps.map((one) => one.url)).toEqual(["https://github.com/a/fork"]);
    expect(left).toEqual([["twin", "b/original"]]);
  });

  test("an app that left every catalog is named by its package, and one saved under a retired id goes under today's", () => {
    const { apps, left } = exportedRead([onGithub("a/now", ["org.example.now"])], [
      { id: "retired", packages: [], repo: null, savedAt: 1 },
      { id: "gone", packages: ["org.example.gone"], repo: "https://github.com/a/gone", savedAt: 2 },
    ], { retired: "a-now" });
    expect(apps.map((one) => one.id)).toEqual(["org.example.now"]);
    expect(left).toEqual([["gone", "org.example.gone"]]);
  });
});

test("an empty list is an empty file, and three hundred apps are three hundred entries", () => {
  expect(exported([])).toMatchObject({ count: 0, apps: [], left: [] });
  const many = exportedRead(Array.from({ length: 300 }, (_, at) => onGithub(`owner/app${at}`, [`org.example.app${at}`])));
  expect(many.count).toBe(300);
  expect(new Set(many.apps.map((one) => one.id)).size).toBe(300);
});

test("a name arrives as it is written: quotes, emoji, right-to-left text, markup and control characters", () => {
  const names = ['He said "hi" \\ {}', "👩‍👩‍👧 🚀", "\u202Eمرحبا\u202C", "</script><script>alert(1)</script>", "a\u0000b\nc", "100% #Intent;end"];
  const { apps } = exportedRead(names.map((name, at) => onGithub(`owner/app${at}`, [`org.example.app${at}`], { name })));
  expect(apps.map((one) => one.name)).toEqual(names);
});
