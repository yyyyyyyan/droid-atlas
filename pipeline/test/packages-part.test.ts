import assert from "node:assert/strict";
import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { ABILITIES } from "../../schema/abilities.ts";
import type { App, IndexFacts } from "../../schema/catalog.ts";
import type { PackageReading } from "../../schema/package-reading.ts";
import { parseIndex } from "../enrich/index-v2.ts";
import { computeEvidence, computeFacets, type FacetInput } from "../facets.ts";
import { packageStatements, packagesHeader, packagesPart, readingsByApp, readPackageStatements } from "../packages-part.ts";
import { earlierReading, reading } from "./readings.ts";

const NO_DETAILS = { fdroid: {}, izzy: {} };
const TILE = { type: "service", name: "org.example.T", exported: true, enabled: null, permission: "android.permission.BIND_QUICK_SETTINGS_TILE" } as const;

function facts(origin: "fdroid" | "izzy", pkg: string, more: Partial<IndexFacts> = {}): IndexFacts {
  return {
    origin, pkg, version: "1.0", updatedAt: null, addedAt: null, minSdk: null, targetSdk: null, sizeBytes: null, author: null,
    antiFeatures: [], antiFeatureReasons: {}, permissionCount: 0, declaresShizuku: false, declaresInternet: false, ...more,
  };
}

/** An invented app with only the fields the part is made from. */
function app(id: string, spec: { index?: IndexFacts[]; packages?: string[]; slug?: string; kind?: "app" | "resource"; hasApk?: boolean } = {}): App {
  const index = spec.index ?? [];
  return {
    id,
    listings: [{ kind: spec.kind ?? "app" }],
    packages: spec.packages ?? index.map((i) => i.pkg),
    index,
    repo: spec.slug ? { host: "github", url: `https://github.com/${spec.slug}`, slug: spec.slug } : null,
    github: spec.slug ? { movedTo: null, release: { tag: "v1", publishedAt: "2026-11-01T00:00:00Z", hasApk: spec.hasApk ?? true } } : null,
    facets: { noInternet: index.length > 0 ? index.every((i) => !i.declaresInternet) : null },
  } as unknown as App;
}

const taken = (apps: App[], readings: PackageReading[]): Record<string, string> =>
  Object.fromEntries([...readingsByApp(apps, readings)].map(([id, one]) => [id, `${one.source.host}:${one.package}@${String(one.version.name)}`]));

test("a reading is an app's only through its own F-Droid package or its own repository", () => {
  const readings = [reading({ pkg: "org.example.a", version: "f" }), reading({ pkg: "org.example.a", slug: "o/a", version: "g" }), reading({ pkg: "org.example.z", version: "z" })];
  assert.deepEqual(taken([app("a", { index: [facts("fdroid", "org.example.a")], slug: "o/a" })], readings), { a: "fdroid:org.example.a@f" }, "F-Droid's before the repository's");
  assert.deepEqual(taken([app("a", { index: [facts("izzy", "org.example.a")], slug: "O/A" })], readings), { a: "github:org.example.a@g" });
  assert.deepEqual(taken([app("a", { index: [facts("izzy", "org.example.a")] })], readings), {}, "an F-Droid file is not an IzzyOnDroid app's");
  assert.deepEqual(taken([app("a", { slug: "o/a", hasApk: false })], readings), {});
});

test("a file of a repository that ships several apps goes to the app with its package id, or to none", () => {
  const photos = reading({ pkg: "org.example.photos", slug: "o/suite" });
  assert.deepEqual(taken([app("photos", { slug: "o/suite", packages: ["org.example.photos"] }), app("auth", { slug: "o/suite", packages: ["org.example.auth"] })], [photos]), { photos: "github:org.example.photos@1.0" });
  assert.deepEqual(taken([app("photos", { slug: "o/suite" }), app("auth", { slug: "o/suite" })], [photos]), {}, "two apps with no known package id: neither is guessed");
  assert.deepEqual(taken([app("auth", { slug: "o/suite", packages: ["org.example.auth"] })], [photos]), {});
  assert.deepEqual(taken([app("photos", { slug: "o/suite" })], [photos]), { photos: "github:org.example.photos@1.0" });
});

test("an app on F-Droid counts among those that have the repository", () => {
  const auth = reading({ pkg: "org.example.auth", slug: "o/suite" });
  assert.deepEqual(taken([app("auth", { index: [facts("fdroid", "org.example.auth")], slug: "o/suite" }), app("photos", { slug: "o/suite" })], [auth]), {});
});

test("of two readings of one app the newest is used", () => {
  const readings = [reading({ version: "new", readAt: "2026-11-21T08:00:00Z" }), reading({ version: "old", file: "z.apk", readAt: "2026-11-20T08:00:00.000Z" })];
  for (const order of [readings, [...readings].reverse()]) assert.deepEqual(taken([app("a", { index: [facts("fdroid", "org.example.app")] })], order), { a: "fdroid:org.example.app@new" });
});

test("every list of permissions there is counts: one that asks is a no, whoever's it is", () => {
  const asksForCamera = reading({ permissions: [{ name: "android.permission.CAMERA", maxSdkVersion: null }, { name: "android.permission.INTERNET", maxSdkVersion: null }] });
  const listed = app("listed", { index: [facts("fdroid", "org.example.app", { permissionCount: 2 }), facts("izzy", "org.example.app")] });
  const details = { fdroid: { listed: { permissions: ["android.permission.RECORD_AUDIO", "android.permission.READ_CONTACTS"], permissionCaps: { "android.permission.READ_CONTACTS": 22 } } }, izzy: {} };
  const own = { ...asksForCamera, source: { host: "github" as const, url: "https://github.com/o/r/releases/download/v1/a.apk" } };
  const { apps } = packageStatements([listed, app("own", { slug: "o/r" })], [asksForCamera, own], details);
  const never = (id: string): string[] => apps[id]?.yes.filter((one) => one.startsWith("no-")) ?? [];
  assert.deepEqual(never("listed"), ["no-location"], "the package asks for the camera and the internet, the index names the microphone and, up to Android 5.1, the contacts");
  assert.deepEqual(never("own"), ["no-location", "no-microphone", "no-contacts"]);
  assert.equal(apps["listed"]?.read?.permissions, 2);
  assert.equal(apps["own"]?.read?.permissions, 2);
});

test("without a list of the package's own the indexes answer, and a limit to earlier Android versions is still asking", () => {
  const listed = app("a", { index: [facts("fdroid", "org.example.app", { permissionCount: 2, declaresInternet: true }), facts("izzy", "org.example.app")] });
  const capped = { a: { permissions: ["android.permission.CAMERA", "android.permission.INTERNET"], permissionCaps: { "android.permission.CAMERA": 28, "android.permission.INTERNET": 30 } } };
  for (const readings of [[], [earlierReading()]]) {
    const { apps } = packageStatements([listed], readings, { fdroid: capped, izzy: {} });
    assert.deepEqual(apps["a"]?.yes, ["no-location", "no-microphone", "no-contacts"]);
    assert.ok(!apps["a"]?.unknown.some((id) => id.startsWith("no-")));
    assert.equal(apps["a"]?.read?.permissions, undefined, "the earlier format holds no permissions");
  }
});

test("an index that read no manifest of the app states no list, so nothing is said of its permissions", () => {
  const { packages } = parseIndex("fdroid", "https://f-droid.org/repo", {
    repo: { timestamp: 1_700_000_000_000 },
    packages: { "org.example.none": { metadata: {}, versions: {} }, "org.example.bare": { metadata: {}, versions: { one: { added: 1, file: {} } } }, "org.example.empty": { metadata: {}, versions: { one: { added: 1, manifest: { versionName: "1.0", versionCode: 1 } } } } },
  });
  const factsOf = (pkg: string): IndexFacts => packages.get(pkg)?.facts ?? assert.fail(pkg);
  const never = ["no-internet", "no-location", "no-camera", "no-microphone", "no-contacts", "no-permissions"];
  const answers = (index: IndexFacts[]) => packageStatements([app("a", { index })], [], NO_DETAILS).apps["a"];
  for (const pkg of ["org.example.none", "org.example.bare"]) {
    assert.equal(factsOf(pkg).noManifest, true, pkg);
    assert.deepEqual(answers([factsOf(pkg)])?.yes, [], pkg);
    assert.ok(never.every((id) => answers([factsOf(pkg)])?.unknown.some((one) => one === id)), pkg);
    assert.deepEqual(answers([factsOf(pkg), facts("izzy", pkg)])?.yes, [], "the other index's list is not the whole of what is stated");
  }
  assert.equal(factsOf("org.example.empty").noManifest, undefined);
  assert.deepEqual(answers([factsOf("org.example.empty")])?.yes, never, "a manifest that asks for nothing is an answer");
});

test("a permission entry an index holds and nobody can read leaves open every answer it could change", () => {
  const read = (manifest: Record<string, unknown>) => {
    const { packages } = parseIndex("fdroid", "https://f-droid.org/repo", {
      repo: { timestamp: 1_700_000_000_000 },
      packages: { "org.example.app": { metadata: {}, versions: { one: { added: 1, manifest: { versionName: "1.0", versionCode: 1, ...manifest } } } } },
    });
    const record = packages.get("org.example.app") ?? assert.fail("no record");
    const input = { listings: [], index: [record.facts], channels: [], github: null, licenses: [] } satisfies FacetInput;
    const answers = packageStatements([app("a", { index: [record.facts] })], [], { fdroid: { a: { permissions: record.permissions } }, izzy: {} }).apps["a"] ?? assert.fail("no answers");
    return { noInternet: computeFacets(input, computeEvidence(input)).noInternet, yes: answers.yes, unknown: answers.unknown.filter((id) => id.startsWith("no-")), ...(answers.named ? { named: answers.named } : {}) };
  };
  const never = ["no-internet", "no-location", "no-camera", "no-microphone", "no-contacts", "no-permissions"];
  for (const damaged of [[{ name: null }], [{ name: " " }], [{}], [null], ["android.permission.INTERNET"], "android.permission.INTERNET", null]) {
    for (const key of ["usesPermission", "usesPermissionSdk23"]) {
      assert.deepEqual(read({ [key]: damaged }), { noInternet: null, yes: [], unknown: never }, `${key}: ${JSON.stringify(damaged)}`);
    }
  }
  const beside = read({ usesPermission: [{ name: null }, { name: "android.permission.INTERNET" }, { name: "android.permission.CAMERA" }] });
  assert.deepEqual(beside, { noInternet: false, yes: [], unknown: ["no-location", "no-microphone", "no-contacts"], named: { fdroid: ["no-internet", "no-camera", "no-permissions"] } }, "what is named beside it is asked for all the same");
  assert.deepEqual(read({ usesPermission: [] }), { noInternet: true, yes: never, unknown: [] });
});

test("an index that names fewer permissions than it counts leaves the rest unknown", () => {
  const { apps } = packageStatements([app("a", { index: [facts("fdroid", "org.example.app", { permissionCount: 3 })] })], [], { fdroid: { a: { permissions: ["android.permission.CAMERA"] } }, izzy: {} });
  assert.ok(apps["a"]?.unknown.includes("no-location"));
  assert.ok(!apps["a"]?.unknown.includes("no-camera"));
  assert.ok(apps["a"]?.yes.includes("no-internet"), "the index says so of the internet whatever names it lists");
});

test("a reading of a GitHub release states the id of the file, the catalog's own or the first one known; an F-Droid reading needs none", () => {
  const stated = (one: App, read: PackageReading) => packageStatements([one], [read], NO_DETAILS).apps["a"]?.read?.package;
  const direct = reading({ pkg: "org.example.direct", slug: "o/a" });
  assert.equal(stated(app("a", { slug: "o/a", packages: ["org.example.store", "org.example.direct"] }), direct), "org.example.direct");
  assert.equal(stated(app("a", { slug: "o/a" }), direct), "org.example.direct");
  assert.equal(stated(app("a", { index: [facts("izzy", "org.example.store")], slug: "o/a" }), direct), undefined, "the APK is not the one the listing names");
  assert.equal(stated(app("a", { slug: "o/a", packages: ["org.ex.tools"] }), reading({ pkg: "org.ex.tools.beta", slug: "o/a" })), undefined);
  assert.equal(stated(app("a", { index: [facts("fdroid", "org.example.app")], slug: "o/a" }), reading()), undefined);
});

test("a reading of an earlier release still answers, but its id is not stated for the release the catalog names", () => {
  const released = (tag: string, publishedAt = "2026-11-01T00:00:00Z"): App => {
    const one = app("a", { slug: "o/a" });
    return { ...one, github: { ...one.github, release: { tag, publishedAt, hasApk: true } } } as App;
  };
  const read = (one: App, slashed = false) => {
    const made = reading({ pkg: "org.example.old", slug: "o/a", interfaces: { tiles: [TILE] } });
    if (slashed) made.source.url = "https://github.com/o/a/releases/download/app%2Fv1/a.apk";
    return packageStatements([one], [made], NO_DETAILS).apps["a"];
  };
  assert.equal(read(released("v1"))?.read?.package, "org.example.old");
  assert.equal(read(released("app/v1"), true)?.read?.package, "org.example.old", "a tag of several segments");
  for (const [why, one] of [["a newer release", released("v2")], ["the tag, published again after the reading", released("v1", "2026-11-21T00:00:00Z")]] as const) {
    assert.equal(read(one)?.read?.package, undefined, why);
    assert.ok(read(one)?.yes.includes("tile"), why);
    assert.equal(read(one)?.read?.version, "1.0", why);
  }
});

test("an app nobody read or listed is absent, a guide never has an answer, and a listed app without a reading knows only permissions", () => {
  const { apps } = packageStatements([app("unknown"), app("guide", { kind: "resource", slug: "o/r" }), app("listed", { index: [facts("izzy", "org.example.b")] })], [reading({ slug: "o/r" })], NO_DETAILS);
  assert.deepEqual(Object.keys(apps), ["listed"]);
  assert.ok(apps["listed"]?.unknown.includes("tile"));
  assert.equal(apps["listed"]?.read, undefined);
});

test("an entry says which version was read, from where and on which day", () => {
  const { apps } = packageStatements([app("a", { index: [facts("fdroid", "org.example.app")] })], [reading({ version: "4.1.0", interfaces: { tiles: [TILE, TILE] } })], NO_DETAILS);
  assert.deepEqual(apps["a"]?.read, { version: "4.1.0", from: "fdroid", on: "2026-11-20", tiles: 2, permissions: 0 });
  const unread = reading();
  unread.version.name = { unread: "resource-reference", ref: "0x7f140001" };
  assert.equal(packageStatements([app("a", { index: [facts("fdroid", "org.example.app")] })], [unread], NO_DETAILS).apps["a"]?.read?.version, null);
});

function stored(content: string): string {
  const path = join(mkdtempSync(join(tmpdir(), "packages-")), "readings.json");
  writeFileSync(path, content);
  return path;
}

test("readings that are absent, missing, unreadable or a directory leave the part out and are named in the report", () => {
  const read = (path: string | undefined) => readPackageStatements(path, [app("a")], NO_DETAILS);
  for (const [path, status] of [
    [undefined, "not-given"],
    [join(tmpdir(), "no-such-readings.json"), "missing"],
    [stored("{ not json"), "unreadable"],
    [stored("null"), "unreadable"],
    [stored('{"format":7,"readings":{}}'), "unreadable"],
    [mkdtempSync(join(tmpdir(), "packages-")), "unreadable"],
  ] as const) {
    const { statements, report } = read(path);
    assert.equal(statements, null, status);
    assert.equal(report.status, status);
  }
  const empty = read(stored('{"format":1,"readings":{},"failures":{}}'));
  assert.deepEqual([empty.statements, empty.report.status, empty.report.readings], [null, "read", 0]);
});

test("a package whose application is disabled is unknown for everything, and its own list is not quoted", () => {
  const off = reading({ interfaces: { tiles: [TILE] }, permissions: [{ name: "android.permission.CAMERA", maxSdkVersion: null }], applicationEnabled: false });
  const { apps } = packageStatements([app("a", { index: [facts("fdroid", "org.example.app")] })], [off], NO_DETAILS);
  assert.deepEqual(apps["a"]?.yes, []);
  assert.equal(apps["a"]?.unknown.length, ABILITIES.length);
  assert.deepEqual(apps["a"]?.read, { version: "1.0", from: "fdroid", on: "2026-11-20" });
});

test("a stored reading of the earlier format is not believed on what that format does not hold", () => {
  const target = { component: { type: "activity", name: "org.example.S", exported: true, enabled: null, permission: null }, single: true, multiple: false, mimeTypes: ["image/*"], schemes: [] } as const;
  const claimed = { ...earlierReading({ interfaces: { shareTargets: [{ ...target, mimeTypes: ["image/*"], schemes: [] }] } }), file: { name: "org.example.app_1.apk", sizeBytes: 100, sha256: "1".repeat(64) } };
  const { statements, report } = readPackageStatements(stored(JSON.stringify({ format: 1, readings: { [`sha256:${"1".repeat(64)}`]: claimed }, failures: {} })), [app("a", { index: [facts("fdroid", "org.example.app")] })], NO_DETAILS);
  assert.equal(report.readings, 1);
  assert.ok(!statements?.apps["a"]?.yes.includes("photo"));
  assert.ok(statements?.apps["a"]?.unknown.includes("photo"));
});

test("a store with hostile entries keeps the good ones, and nothing of the bad reaches the report", () => {
  const good = { ...earlierReading({ interfaces: { tiles: [TILE] } }), file: { name: "org.example.app_1.apk", sizeBytes: 100, sha256: "1".repeat(64) } };
  const hostile = { ...good, file: { ...good.file, sha256: "2".repeat(64) }, version: { name: "<img src=x>\u0000", code: 1 } };
  const elsewhere = { ...good, file: { ...good.file, sha256: "3".repeat(64) }, source: { host: "fdroid", url: "https://evil.example/repo/a.apk" } };
  const path = stored(`{"format":1,"readings":{"sha256:${"1".repeat(64)}":${JSON.stringify(good)},"sha256:${"2".repeat(64)}":${JSON.stringify(hostile)},"sha256:${"3".repeat(64)}":${JSON.stringify(elsewhere)},"__proto__":{"format":2}},"failures":{}}`);
  const { statements, report } = readPackageStatements(path, [app("a", { index: [facts("fdroid", "org.example.app")] })], NO_DETAILS);
  assert.deepEqual([report.status, report.readings, report.dropped, report.earlier, report.apps, report.unused], ["read", 1, 3, 1, 1, 0]);
  assert.deepEqual(statements?.apps["a"]?.yes.slice(0, 1), ["tile"]);
  assert.deepEqual(report.answers.tile, { yes: 1, no: 0, unknown: 0 });
  assert.doesNotMatch(JSON.stringify({ statements, report }), /evil|<img/);
});

test("the published answers stand in the atlas's order, with null for an app nothing is known of", () => {
  const statements = packageStatements([app("b", { index: [facts("fdroid", "org.example.app")] }), app("c")], [reading()], NO_DETAILS);
  const part = packagesPart(statements, ["a", "b", "c"], { url: "https://example.org/", date: "2026-11-25" });
  assert.deepEqual(part.apps, [null, statements.apps["b"], null]);
});

test("the header says who read the facts, from what, and under which license they are published", () => {
  const statements = packageStatements([app("a", { index: [facts("fdroid", "org.example.app")] })], [reading()], NO_DETAILS);
  const header = packagesHeader(statements, { url: "https://example.org/", date: "2026-11-25" });
  assert.equal(header.license, "CC0-1.0");
  assert.equal(header.source.retrieved, "2026-11-20");
  assert.match(header.attribution, /Read by Droid Atlas from each app’s package/);
  assert.match(header.changes, /2026-11-25.*statically discovered/);
});
