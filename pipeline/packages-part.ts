/**
 * The part that says what the apps' packages declare (`schema/parts.ts`,
 * `PackagesPart`), made from the readings the package readings job keeps
 * (`apk/store.ts`) and the rules in `schema/abilities.ts`.
 *
 * It can neither fail nor hold up a build: readings that are missing or
 * unreadable leave the part out, an entry that fails the store's check is
 * dropped, and the report says which. The readings are data from outside the
 * repository, so messages carry counts and never a value.
 */
import { existsSync, statSync } from "node:fs";
import {
  ABILITIES,
  isDisabled,
  permissionAnswers,
  permissionListOf,
  permissionsFrom,
  proofOf,
  surfaceAnswers,
  type AbilityId,
  type Answer,
  type PermissionList,
} from "../schema/abilities.ts";
import type { App, DetailsEntry } from "../schema/catalog.ts";
import type { PackageReading } from "../schema/package-reading.ts";
import type { AppAbilities, PackageAnswers, PackageRead, PackagesPart, PartHeader } from "../schema/parts.ts";
import { githubSlug, isOfNamedRelease, ownerOf, readingOwner } from "./apk/job.ts";
import { isCurrent, loadStore } from "./apk/store.ts";

/** Largest readings file opened. The job's store is a few megabytes; a larger file is not one. */
const MAX_FILE_BYTES = 256 * 1024 * 1024;

export interface PackagesReport {
  /** "not-given": the build was not told of any readings; "failed": they were read and the part could not be made. */
  status: "not-given" | "missing" | "unreadable" | "read" | "failed";
  /** Readings that passed the store's check, and entries that did not. */
  readings: number;
  dropped: number;
  /** Of the readings, those of an earlier format, which leave most abilities unknown. */
  earlier: number;
  /** Apps answered from a reading, and readings no app takes. */
  apps: number;
  unused: number;
  /** Per ability, the apps answered yes, no and unknown, entries that are not apps left out. */
  answers: Partial<Record<AbilityId, Record<Answer, number>>>;
}

export interface PackageStatements {
  apps: PackageAnswers;
}

function emptyReport(status: PackagesReport["status"]): PackagesReport {
  return { status, readings: 0, dropped: 0, earlier: 0, apps: 0, unused: 0, answers: {} };
}

/** The newest reading of each owner; of two made at once, the one from the later address. */
function byOwner(readings: readonly PackageReading[]): Map<string, PackageReading> {
  const newest = new Map<string, PackageReading>();
  const order = (reading: PackageReading): string => `${new Date(reading.readAt).toISOString()} ${reading.source.url}`;
  for (const reading of readings) {
    const owner = ownerOf(reading);
    const other = newest.get(owner);
    if (!other || order(reading) > order(other)) newest.set(owner, reading);
  }
  return newest;
}

/**
 * The reading of each app, by app id. A repository can ship several apps, so
 * a file from a GitHub release is an app's only when its package id is one of
 * the app's own or, for an app with no known package id, when no other app
 * has the repository.
 */
export function readingsByApp(apps: readonly App[], readings: readonly PackageReading[]): Map<string, PackageReading> {
  const newest = byOwner(readings);
  const sharing = new Map<string | null, number>();
  for (const app of apps) sharing.set(githubSlug(app), (sharing.get(githubSlug(app)) ?? 0) + 1);
  const found = new Map<string, PackageReading>();
  for (const app of apps) {
    const owner = readingOwner(app);
    const reading = owner === null ? undefined : newest.get(owner);
    if (owner === null || !reading) continue;
    const own = app.packages.length > 0 ? app.packages.includes(reading.package) : sharing.get(githubSlug(app)) === 1;
    if (own) found.set(app.id, reading);
  }
  return found;
}

/** The permissions each index that lists the app states for it. */
function indexLists(app: App, details: Record<"fdroid" | "izzy", Record<string, DetailsEntry>>): PermissionList[] {
  return app.index.map((facts) => {
    const entry = details[facts.origin][app.id];
    const names = entry?.permissions ?? [];
    return {
      package: facts.pkg,
      permissions: names.map((name) => ({ name })),
      complete: !facts.noManifest && names.length >= facts.permissionCount,
      ...(facts.noManifest ? {} : { internet: facts.declaresInternet }),
    };
  });
}

/** The noes of each index whose list is not whole; null when there are none. */
function namedNoes(app: App, details: Record<"fdroid" | "izzy", Record<string, DetailsEntry>>): AppAbilities["named"] | null {
  const noes = indexLists(app, details).flatMap((list, at) => {
    const facts = app.index[at];
    const ids = facts?.noManifest ? Object.entries(permissionAnswers(list)).filter(([, answer]) => answer === "no").map(([id]) => id as AbilityId) : [];
    return facts && ids.length > 0 ? [[facts.origin, ids] as const] : [];
  });
  return noes.length > 0 ? Object.fromEntries(noes) : null;
}

function readOf(app: App, reading: PackageReading): PackageRead {
  const names = isCurrent(reading) && !isDisabled(reading) ? new Set(reading.permissions.map(({ name }) => JSON.stringify(name))).size : null;
  return {
    version: typeof reading.version.name === "string" ? reading.version.name : null,
    from: reading.source.host,
    on: reading.readAt.slice(0, 10),
    ...(reading.source.host === "github" && isOfNamedRelease(reading, app) ? { package: reading.package } : {}),
    ...proofOf(reading),
    ...(names === null ? {} : { permissions: names }),
  };
}

function answersFor(app: App, reading: PackageReading | null, details: Record<"fdroid" | "izzy", Record<string, DetailsEntry>>): AppAbilities {
  const lists = [reading && permissionListOf(reading), ...indexLists(app, details)].filter((list) => list !== null);
  const answers: Record<AbilityId, Answer> = { ...surfaceAnswers(reading), ...permissionsFrom(lists) };
  const having = (answer: Answer): AbilityId[] => ABILITIES.filter(({ id }) => answers[id] === answer).map(({ id }) => id);
  const named = namedNoes(app, details);
  return { yes: having("yes"), unknown: having("unknown"), ...(reading ? { read: readOf(app, reading) } : {}), ...(named ? { named } : {}) };
}

const isApp = (app: App): boolean => app.listings.some((listing) => listing.kind === "app");

/** The answers for every app a reading or an index says something about, in the catalog's order. */
export function packageStatements(apps: readonly App[], readings: readonly PackageReading[], details: Record<"fdroid" | "izzy", Record<string, DetailsEntry>>): PackageStatements {
  const installable = apps.filter(isApp);
  const found = readingsByApp(installable, readings);
  const statements: PackageStatements = { apps: {} };
  for (const app of installable) {
    const reading = found.get(app.id) ?? null;
    if (reading || app.index.length > 0) statements.apps[app.id] = answersFor(app, reading, details);
  }
  return statements;
}

function countAnswers(apps: readonly App[], statements: PackageStatements): PackagesReport["answers"] {
  const all = apps.filter(isApp).map((app) => statements.apps[app.id]);
  return Object.fromEntries(ABILITIES.map(({ id }) => {
    const yes = all.filter((answers) => answers?.yes.includes(id)).length;
    const unknown = all.filter((answers) => !answers || answers.unknown.includes(id)).length;
    return [id, { yes, no: all.length - yes - unknown, unknown }];
  }));
}

/** Reads the kept readings and answers for the catalog's apps. Never throws; `statements` is null when the build goes on without the part. */
export function readPackageStatements(
  path: string | undefined,
  apps: readonly App[],
  details: Record<"fdroid" | "izzy", Record<string, DetailsEntry>>,
): { statements: PackageStatements | null; report: PackagesReport } {
  if (path === undefined) return { statements: null, report: emptyReport("not-given") };
  try {
    if (existsSync(path) && statSync(path).size > MAX_FILE_BYTES) return { statements: null, report: emptyReport("unreadable") };
    const { store, status, dropped } = loadStore(path);
    if (status !== "read") return { statements: null, report: emptyReport(status) };
    const readings = Object.values(store.readings);
    const report = { ...emptyReport("read"), readings: readings.length, dropped, earlier: readings.filter((reading) => !isCurrent(reading)).length };
    if (readings.length === 0) return { statements: null, report };
    const statements = packageStatements(apps, readings, details);
    const used = Object.values(statements.apps).filter((app) => app.read).length;
    const taken = new Set(readingsByApp(apps.filter(isApp), readings).values());
    return { statements, report: { ...report, apps: used, unused: readings.length - taken.size, answers: countAnswers(apps, statements) } };
  } catch {
    return { statements: null, report: emptyReport("failed") };
  }
}

/** The part as it is published, beside an atlas part that lists its apps in the order of `ids`. */
export function packagesPart(statements: PackageStatements, ids: readonly string[], project: { url: string; date: string }): PackagesPart {
  return { header: packagesHeader(statements, project), apps: ids.map((id) => statements.apps[id] ?? null) };
}

/** The part's license and provenance statement (docs/LICENSING.md §2.M). */
export function packagesHeader(statements: PackageStatements, project: { url: string; date: string }): PartHeader {
  const days = Object.values(statements.apps).flatMap((app) => app.read?.on ?? []);
  return {
    source: { name: "The apps’ packages", url: project.url, commit: null, retrieved: days.reduce((a, b) => (b > a ? b : a), "") || project.date },
    license: "CC0-1.0",
    licenseUrl: "https://creativecommons.org/publicdomain/zero/1.0/",
    attribution: "Read by Droid Atlas from each app’s package, as F-Droid or the project’s GitHub release serves it. For an app F-Droid or IzzyOnDroid lists, the permission answers also follow the permissions those indexes state.",
    changes: `Compiled by Droid Atlas on ${project.date}: what each manifest declares, statically discovered and reduced to answers, counts, content types, Tasker roles, a version name, the host and a date, with the package id for a file of a GitHub release. No package was run, and no text or file of an app is included.`,
    warranty: "Provided without warranty; see the license.",
  };
}
