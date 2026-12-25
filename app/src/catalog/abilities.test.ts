import { describe, expect, test } from "vitest";
import type { AbilityId } from "../../../schema/abilities.ts";
import type { AppAbilities, PackageAnswers } from "../../../schema/parts.ts";
import { ABILITIES, abilityLabel, canBeAbout, choiceLabel, declaredWords, readPackages, rowWords, sentenceFor } from "./abilities.ts";
import { abilitiesFor, factsFor, fitWords, orderNote, rowChips, sheetChips } from "./facts.ts";
import { abilityNote, antiFeatureNote, buildVocabulary, countOptions, describeQuery, parseQuery, pinnedQuery, queryParams, runQuery, sortDef, toggleFilter, type SortId } from "./filters.ts";
import { app, catalog, listing } from "./fixtures.ts";
import { buildModel, type Entry, type Model } from "./model.ts";
import type { IndexFacts } from "./schema.ts";

const NOW = Date.parse("2026-11-11T00:00:00Z");

function facts(more: Partial<IndexFacts> = {}): IndexFacts {
  return {
    origin: "fdroid", pkg: "org.example.a", version: "2.0", updatedAt: null, addedAt: null, minSdk: null, targetSdk: null, sizeBytes: null, author: null,
    antiFeatures: [], antiFeatureReasons: {}, permissionCount: 0, declaresShizuku: false, declaresInternet: false, ...more,
  };
}

function can(yes: AbilityId[], unknown: AbilityId[] = [], read: Partial<NonNullable<AppAbilities["read"]>> | null = {}): AppAbilities {
  return { yes, unknown, ...(read ? { read: { version: "1.0", from: "github", on: "2026-11-10", ...read } } : {}) };
}

const APPS = [
  app({ id: "a", name: "Alpha", search: "alpha", index: [facts()], facets: { noInternet: true, onFdroid: true } }),
  app({ id: "b", name: "Beta", search: "beta", facets: { onFdroid: false } }),
  app({ id: "c", name: "Gamma", search: "gamma", category: "system-tools", region: "system", index: [facts({ declaresInternet: true })], facets: { noInternet: false } }),
  app({ id: "d", name: "Delta", search: "delta" }),
  app({ id: "e", name: "Epsilon", search: "epsilon" }),
  app({ id: "guide", name: "Guide", search: "guide", listings: [listing({ kind: "resource", name: "Guide" })] }),
];

const PACKAGES: PackageAnswers = {
  a: can(["tile", "photo", "no-internet", "no-camera"], [], { from: "fdroid", tiles: 9, types: { photo: "image/*" } }),
  b: can(["photo", "no-internet"], ["tile"], { types: { photo: "image/png" }, permissions: 4 }),
  c: can(["tile", "no-camera"], [], { tiles: 1 }),
  d: can(["no-camera"], ["photo"], { permissions: 1 }),
};

const model = buildModel(catalog({ apps: APPS }), NOW, PACKAGES);
const vocabulary = buildVocabulary(model);
const ask = (f: string, q = "") => parseQuery(vocabulary, { f, q });
const ids = (f: string, q = "", from: Model = model): string[] => runQuery(buildVocabulary(from), from.entries, parseQuery(buildVocabulary(from), { f, q })).map((entry) => entry.app.id);
const say = (f: string, count: number, q = "", implied: string[] = []): string | null => sentenceFor(vocabulary, ask(f, q), count, implied)?.map((part) => part.text).join("") ?? null;
const entry = (id: string) => {
  const found = model.byId.get(id);
  if (!found) throw new Error(id);
  return found;
};

describe("the sentence", () => {
  test("no choice, no sentence, whatever else is in force", () => {
    expect(say("", 5)).toBeNull();
    expect(say("fdroid,r:system", 5, "alpha")).toBeNull();
  });

  test("one, two and three choices are joined as in running text", () => {
    expect(say("photo", 23)).toBe("23 apps that accept a photo you share");
    expect(say("photo,no-internet", 23)).toBe("23 apps that accept a photo you share and never ask for the internet");
    expect(say("no-internet,photo,tile", 1234)).toBe("1,234 apps that put a switch in the quick settings, accept a photo you share and never ask for the internet");
  });

  test("one app takes the verbs in the singular, and none is said as none", () => {
    expect(say("tile,no-internet", 1)).toBe("1 app that puts a switch in the quick settings and never asks for the internet");
    expect(say("photo", 0)).toBe("No apps that accept a photo you share");
  });

  test("every ability has a phrase that reads in both numbers", () => {
    const odd = ABILITIES.map(({ id }) => abilityLabel(id)).filter((label) => !/^(Can be|Has|Never asks|[A-Z][a-z]+s) /.test(label) || /their/.test(label));
    expect(odd).toEqual([]);
    expect(abilityLabel("shortcuts")).toBe("Shows shortcuts when you hold its icon");
    expect(abilityLabel("wallpaper")).toBe("Has a live wallpaper");
  });

  test("an app may name permissions of its own and still ask for no other, and the sentence, the choice and the row say so", () => {
    expect(sentenceFor(vocabulary, { ...ask("photo"), filters: ["photo", "no-permissions"] }, 2)?.at(-1)?.text).toBe("ask for no permissions but their own");
    expect(abilityLabel("no-permissions")).toBe("Asks for no permissions but its own");
    expect(choiceLabel("no-permissions")).toBe("No permissions but its own");
  });

  test("a place and a search belong in it, other filters do not, and what can be taken away says which filter it is", () => {
    expect(say("photo,r:system", 2)).toBe("2 apps in System & Power Tools that accept a photo you share");
    expect(say("photo,c:launchers", 1, "alpha")).toBe("1 app in Launchers matching “alpha” that accepts a photo you share");
    expect(say("photo,r:system,r:personal", 2)).toBe("2 apps in Personalization or System & Power Tools that accept a photo you share");
    expect(say("photo,fdroid", 2)).toBe("2 apps that accept a photo you share");
    expect(sentenceFor(vocabulary, ask("photo,no-internet,c:launchers,fdroid", "x"), 2)?.flatMap((part) => part.key ?? [])).toEqual(["c:launchers", "photo", "no-internet"]);
  });

  test("more than three places stay chips", () => {
    expect(say("photo,r:system,r:personal,c:launchers,c:system-tools", 2)).toBe("2 apps that accept a photo you share");
  });

  test("what the page itself stands for is a choice like the others, in the same order", () => {
    const parts = sentenceFor(vocabulary, parseQuery(vocabulary, { f: "photo" }), 2, ["no-internet"]);
    expect(parts?.map((part) => part.text).join("")).toBe("2 apps that accept a photo you share and never ask for the internet");
    expect(parts?.flatMap((part) => part.key ?? [])).toEqual(["photo", "no-internet"]);
    expect(say("no-camera", 2, "", ["no-internet"])).toBe("2 apps that never ask for the internet and never ask for the camera");
    expect(say("", 2, "", ["no-internet"])).toBeNull();
  });
});

describe("the filters", () => {
  test("a yes alone matches, and choices narrow each other and combine with every other filter", () => {
    expect(ids("photo")).toEqual(["a", "b"]);
    expect(ids("photo,tile")).toEqual(["a"]);
    expect(ids("tile,r:system")).toEqual(["c"]);
    expect(ids("photo,fdroid")).toEqual(["a"]);
    expect(ids("photo", "beta")).toEqual(["b"]);
  });

  test("the internet is one filter: the part answers for every app it knows, the index's facet for one it does not", () => {
    expect(ids("no-internet")).toEqual(["a", "b"]);
    const contradicting = buildModel(catalog({ apps: APPS }), NOW, { ...PACKAGES, a: can(["tile"]), c: can(["no-internet", "tile"]) });
    expect(ids("no-internet", "", contradicting)).toEqual(["b", "c"]);
    expect(rowChips(contradicting, contradicting.byId.get("a") ?? entry("a"), new Set()).map((chip) => chip.key)).not.toContain("no-internet");
    const { a: _a, ...rest } = PACKAGES;
    expect(ids("no-internet", "", buildModel(catalog({ apps: APPS }), NOW, rest))).toEqual(["a", "b"]);
    expect(vocabulary.defs.filter((def) => def.key === "no-internet")).toHaveLength(1);
    expect(vocabulary.lenses.map((lens) => lens.key)).toContain("no-internet");
  });

  test("each choice is counted as switched on beside the ones in force", () => {
    expect(Object.fromEntries(countOptions(vocabulary, model.entries, ask("photo"), ["photo", "tile", "no-internet", "no-camera"]))).toEqual({ photo: 2, tile: 1, "no-internet": 2, "no-camera": 1 });
  });

  test("they round-trip through the address, name a pin, and one no app has is not offered", () => {
    expect(queryParams(ask("no-internet,photo")).f).toBe("photo,no-internet");
    expect(queryParams(toggleFilter(vocabulary, ask("photo"), "tile")).f).toBe("tile,photo");
    expect(describeQuery(vocabulary, ask("photo,no-internet"))).toBe("Accepts a photo you share · No internet");
    expect(ask("car,photo").filters).toEqual(["photo"]);
  });
});

describe("a pin of a page", () => {
  const shown = (implied: string[], f: string): string[] => {
    const page = model.entries.filter((entry) => implied.every((key) => vocabulary.def(key)?.test(entry)));
    return runQuery(vocabulary, page, parseQuery(vocabulary, { f }, implied)).map((entry) => entry.app.id);
  };
  const pinned = (implied: string[], f: string) => pinnedQuery(model, vocabulary, parseQuery(vocabulary, { f }, implied), implied);

  test("reopens what the page showed, or is not offered where no query says it", () => {
    const pages = [[], ["r:personal"], ["r:system"], ["c:launchers"], ["c:system-tools"], ["no-internet"]];
    const places = ["", "r:personal", "r:system", "c:launchers", "c:system-tools", "c:launchers,c:system-tools", "r:system,c:launchers"];
    for (const implied of pages) {
      for (const place of places) {
        const f = ["no-camera", place].filter(Boolean).join(",");
        const query = pinned(implied, f);
        const reopened = query ? runQuery(vocabulary, model.entries, query).map((entry) => entry.app.id) : [];
        expect(reopened, `${implied.join()} with ${f}`).toEqual(shown(implied, f));
      }
    }
  });

  test("a place outside the page is not kept, and with no other place there is no pin", () => {
    expect(pinned(["r:personal"], "photo,c:system-tools")).toBeNull();
    expect(pinned(["r:personal"], "photo,c:system-tools,c:launchers")?.filters).toEqual(["photo", "c:launchers"]);
    expect(pinned(["c:launchers"], "photo,r:personal")?.filters).toEqual(["photo", "c:launchers"]);
    expect(pinned(["r:personal"], "photo")?.filters).toEqual(["photo", "r:personal"]);
  });
});

describe("the line above the rows", () => {
  const note = (f: string, q = "", implied: string[] = []) => abilityNote(vocabulary, model.entries, ask(f, q), implied);

  test("counts the apps nobody could answer for, not the noes, and no guide", () => {
    expect(note("")).toBeNull();
    expect(note("photo")).toBe("The apps’ packages state this. For 2 other apps it is unknown.");
    expect(note("no-internet")).toBe("F-Droid and the apps’ packages state this. For 1 other app it is unknown.");
  });

  test("follows the other filters and the search, and a no to one choice settles an app", () => {
    expect(note("photo,r:system")).toBe("The apps’ packages state this.");
    expect(note("photo", "alpha")).toBe("The apps’ packages state this.");
    expect(note("tile,photo")).toBe("The apps’ packages state this. For 2 other apps it is unknown.");
    expect(note("tile,no-camera")).toBe("F-Droid and the apps’ packages state this. For 1 other app it is unknown.");
  });

  test("a page that stands for an ability says it too", () => {
    expect(note("", "", ["no-internet"])).toBe("F-Droid and the apps’ packages state this. For 1 other app it is unknown.");
  });

  describe("names only who states something of the apps in question", () => {
    const pkg = "org.example.x";
    const by = (id: string, more: Parameters<typeof app>[0], answers: AppAbilities) => ({ entry: app({ id, name: id, search: id, ...more }), answers });
    const camera = (id: string, origins: ("fdroid" | "izzy")[], read: boolean, answer: "yes" | "no" | "unknown", more: Partial<IndexFacts> = {}) =>
      by(id, { index: origins.map((origin) => facts({ origin, pkg, ...more })) }, can(answer === "yes" ? ["no-camera"] : [], answer === "unknown" ? ["no-camera"] : [], read ? { permissions: 2 } : null));
    const line = (...apps: ReturnType<typeof by>[]): string | null => {
      /* One app that says yes keeps the choice on offer; the search leaves it out. */
      const all = [...apps, camera("offered", ["fdroid", "izzy"], true, "yes")];
      const made = buildModel(catalog({ apps: all.map(({ entry }) => entry) }), NOW, Object.fromEntries(all.map(({ entry, answers }) => [entry.id, answers])));
      const words = buildVocabulary(made);
      return abilityNote(words, made.entries, parseQuery(words, { f: "no-camera", q: "case" }));
    };

    test("one, two or three, in one order", () => {
      expect(line(camera("case1", ["fdroid"], false, "yes"))).toBe("F-Droid states this.");
      expect(line(camera("case1", ["izzy"], false, "yes"))).toBe("IzzyOnDroid states this.");
      expect(line(camera("case1", [], true, "yes"))).toBe("The apps’ packages state this.");
      expect(line(camera("case1", ["izzy"], false, "yes"), camera("case2", ["fdroid"], false, "yes"))).toBe("F-Droid and IzzyOnDroid state this.");
      expect(line(camera("case1", [], true, "yes"), camera("case2", ["izzy"], false, "yes"))).toBe("IzzyOnDroid and the apps’ packages state this.");
      expect(line(camera("case1", ["fdroid", "izzy"], true, "yes"))).toBe("F-Droid, IzzyOnDroid and the apps’ packages state this.");
    });

    test("who left an app out on a stated no is named, who gave no answer is not", () => {
      expect(line(camera("case1", ["fdroid"], false, "yes"), camera("case2", [], true, "no"))).toBe("F-Droid and the apps’ packages state this.");
      expect(line(camera("case1", ["fdroid"], false, "yes"), camera("case2", ["izzy"], false, "unknown"))).toBe("F-Droid states this. For 1 other app it is unknown.");
      expect(line(camera("case1", ["fdroid"], false, "yes"), camera("case2", ["izzy"], false, "unknown", { noManifest: true }))).toBe("F-Droid states this. For 1 other app it is unknown.");
    });

    test("an index that names the permission in a list it could not read whole is named, beside one that lists nothing", () => {
      const both = [facts({ origin: "fdroid", pkg, permissionCount: 2, noManifest: true }), facts({ origin: "izzy", pkg })];
      const left = (named: AppAbilities["named"]) => by("case1", { index: both }, { ...can([], [], null), ...(named ? { named } : {}) });
      expect(line(left({ fdroid: ["no-camera"] }))).toBe("F-Droid and IzzyOnDroid state this.");
      expect(line(left({ fdroid: ["no-microphone"] }))).toBe("IzzyOnDroid states this.");
      expect(line(left(undefined))).toBe("IzzyOnDroid states this.");
    });

    test("where nobody states anything, only the number is said", () => {
      expect(line(camera("case1", ["izzy"], false, "unknown", { noManifest: true }))).toBe("For 1 app it is unknown.");
      expect(line()).toBeNull();
    });

    test("a no is credited for the choice it answers, not for the others", () => {
      const left = by("case1", { index: [facts({ pkg })] }, can(["no-camera"], []));
      const kept = by("case2", {}, can(["tile", "no-camera"], [], { tiles: 1, permissions: 0 }));
      const made = buildModel(catalog({ apps: [left.entry, kept.entry] }), NOW, { case1: left.answers, case2: kept.answers });
      const words = buildVocabulary(made);
      expect(abilityNote(words, made.entries, parseQuery(words, { f: "tile,no-camera" }))).toBe("The apps’ packages state this.");
    });
  });

  describe("the number is of the apps the list would hold if their answer were yes", () => {
    const places = [["one", "system-tools"], ["two", "system-tools"], ["three", "other-system-tools"], ["four", "other-system-tools"]] as const;
    const apps = [
      ...places.map(([id, category]) => app({ id, name: id, search: `${id} word${id === "two" ? "" : " silent"}`, category, region: "system" })),
      app({ id: "five", name: "five", search: "five silent", index: [facts({ antiFeatures: ["Ads"] })] }),
      app({ id: "known", name: "known", search: "known silent", category: "system-tools", region: "system", index: [facts()], facets: { noAntiFeatures: true } }),
    ];
    const answered: PackageAnswers = { known: can(["tile", "no-internet"], [], { tiles: 1, permissions: 0 }), one: can(["no-internet"], ["tile"], { permissions: 0 }), three: can([], ["tile"], { permissions: 1 }) };
    const made = buildModel(catalog({ apps }), NOW, answered);
    const words = buildVocabulary(made);
    /** The number the line gives, beside the one found by answering yes for every app without an answer and asking again. */
    const both = (f: string, q: string, implied: string[], page: (entry: Entry) => boolean, across = false): [string | undefined, string | undefined] => {
      const asked = [...implied, ...f.split(",")].filter((key) => ABILITIES.some(({ id }) => id === key)) as AbilityId[];
      const willing = buildModel(catalog({ apps }), NOW, Object.fromEntries(made.entries.map((entry) => {
        const open = entry.can ? entry.can.unknown : asked;
        return [entry.app.id, { ...(entry.can ?? can([], [], null)), yes: [...(entry.can?.yes ?? []), ...open], unknown: [] }];
      })));
      const listed = (from: Model): number => runQuery(words, from.entries.filter(page), parseQuery(words, { f, q }, implied)).length;
      const said = abilityNote(words, across ? made.entries : made.entries.filter(page), parseQuery(words, { f, q }, implied), implied);
      return [/For (\d+) (?:other )?apps?/.exec(said ?? "")?.[1], String(listed(willing) - listed(made))];
    };

    test("on a region's page narrowed to one of its two categories, with and without a search", () => {
      const region = (entry: Entry): boolean => entry.app.region === "system";
      expect(both("tile", "", ["r:system"], region)).toEqual(["4", "4"]);
      expect(both("tile,c:system-tools", "", ["r:system"], region)).toEqual(["2", "2"]);
      expect(both("tile,c:other-system-tools", "", ["r:system"], region)).toEqual(["2", "2"]);
      expect(both("tile,c:system-tools", "silent", ["r:system"], region)).toEqual(["1", "1"]);
    });

    test("on the page of a filter, narrowed to a region and to a search", () => {
      const lens = (entry: Entry): boolean => entry.can?.yes.includes("no-internet") ?? false;
      expect(both("tile", "", ["no-internet"], lens, true)[0]).toBe("4");
      expect(both("tile,r:system", "", ["no-internet"], lens, true)[0]).toBe("3");
      expect(both("tile,c:system-tools", "silent", ["no-internet"], lens, true)[0]).toBe("1");
    });

    test("and so is the number the anti-feature line gives", () => {
      const inRegion = made.entries.filter((entry) => entry.app.region === "system");
      expect(antiFeatureNote(made, words, inRegion, parseQuery(words, { f: "clean,c:other-system-tools" }), ["r:system"])).toBe("F-Droid flags anti-features, so 2 apps it does not list are left out.");
    });
  });
});

const onRow = (from: Entry, asked: AbilityId[]): string => rowWords(from, asked).map(({ text }) => text).join(" · ");

describe("the order of an answer", () => {
  const made = (id: string, summary: string, stars: number | null) => ({ ...entry("b"), app: app({ id, name: id, summary: { value: summary, origin: "fdroid" } }), foldedName: id, category: null, stars, nameRank: stars ?? 99, can: can(["photo", "tile", "no-camera"]) });
  const scope = [made("vault", "Keeps passwords", 900), made("gallery", "Shows them", 5), made("crop", "Edits photos from a tile", 1), made("steamphoto", "Boats", 700)];
  const order = (f: string, sort?: "match" | "stars") => runQuery(vocabulary, scope, parseQuery(vocabulary, { f }), sort ? { sort } : {}).map(({ app: { id } }) => id);

  test("apps made for what is asked come first, by the words they go by, then the most starred", () => {
    expect(order("photo", "match")).toEqual(["gallery", "crop", "vault", "steamphoto"]);
    expect(order("photo,tile", "match")).toEqual(["crop", "gallery", "vault", "steamphoto"]);
    expect(order("photo", "stars")).toEqual(["vault", "steamphoto", "gallery", "crop"]);
  });

  test("the line over the list names the order in force, whichever it is", () => {
    const line = (sort: SortId, text = "", asked: AbilityId[] = ["photo"], from = scope) => orderNote(model, runQuery(vocabulary, from, parseQuery(vocabulary, { f: asked.join(","), q: text }), { sort }), sortDef(vocabulary, sort), text, asked);
    expect(line("match")).toBe("Apps made for this first, then by GitHub stars");
    expect(line("match", "", ["no-camera"])).toBe("By GitHub stars");
    expect(line("match", "", ["photo"], [made("gallery", "Shows them", null)])).toBe("Apps made for this first, then by name");
    expect((["name", "stars", "release", "added", "saved"] as const).map((sort) => line(sort))).toEqual(["By name", "By GitHub stars", "Recently updated first", "Recently added first", "Recently saved first"]);
    expect(orderNote(model, scope, sortDef(vocabulary, "match"), "shows", ["photo"]), "a search orders by how well the text matches").toBe("Best match first");
    expect(orderNote(model, [], sortDef(vocabulary, "name"), "", ["photo"])).toBeNull();
    const counted = scope.map((one) => ({ ...one, downloads: { fdroid: { origin: "fdroid" as const, count: 5, from: "2026-10-13", to: "2026-11-11", url: "https://example.org/" } } }));
    expect(orderNote(model, counted, { id: "dl-fdroid", label: "F-Droid downloads", short: "F-Droid downloads", measure: true }, "", ["photo"])).toBe("By F-Droid downloads · Oct 13 – Nov 11, 2026");
  });

  test("no app is made for leaving something alone", () => {
    expect(canBeAbout(["no-camera", "no-internet"])).toBe(false);
    expect(canBeAbout(["no-camera", "photo"])).toBe(true);
  });
});

describe("what a row and the details say", () => {
  test("a row does not repeat what the sentence says of every app", () => {
    expect(onRow(entry("c"), ["tile"])).toBe("");
    expect(onRow(entry("b"), ["photo", "no-internet"])).toBe("");
  });

  test("a row says what is particular to the app, in a person's words, without a version, a source or a type", () => {
    expect(onRow(entry("a"), ["tile"])).toBe("9 switches");
    expect(onRow(entry("a"), ["tile", "no-camera"])).toBe("9 switches");
    expect(onRow(entry("d"), ["photo"])).toBe("");
  });

  test("what does not fit a row is said shorter, then left out whole", () => {
    const words = rowWords({ ...entry("b"), can: can(["tasker", "tile"], [], { tasker: ["action-edit", "condition-query"], tiles: 3 }) }, ["tasker", "tile"]);
    expect(fitWords(words, 600)).toBe("Works with Tasker: actions and conditions · 3 switches");
    expect(fitWords(words, 264)).toBe("Works with Tasker · 3 switches");
    expect(fitWords(words, 150)).toBe("Works with Tasker");
    expect(fitWords(words, 40)).toBe("");
    expect(fitWords(words.slice(0, 1), 320)).toBe("Works with Tasker: actions and conditions");
  });

  test("a package whose permissions were read is quoted itself, with its version, whoever else lists the app", () => {
    const read = { ...entry("a"), can: can(["tile", "no-camera"], [], { from: "fdroid", tiles: 9, permissions: 2 }) };
    const facts = factsFor(model, read);
    expect(facts.find((fact) => fact.key === "never")?.lines[0]?.sources).toEqual(["Its package (1.0)"]);
    expect(facts.find((fact) => fact.key === "permissions")?.lines.map((line) => [line.value, line.sources])).toEqual([["0", ["F-Droid"]], ["2", ["Its package (1.0)"]]]);
    const agreeing = { ...read, can: can(["no-camera"], [], { permissions: 0 }) };
    expect(factsFor(model, agreeing).find((fact) => fact.key === "permissions")?.lines.map((line) => [line.value, line.sources])).toEqual([["0", ["F-Droid"]]]);
  });

  test("an app that asks for nothing but its own permission has the claim and the figure agree", () => {
    const own = (count: number, yes: AbilityId[] = ["no-permissions"]) => ({ ...entry("b"), can: can(yes, [], { permissions: count }) });
    const details = (from: Entry) => factsFor(model, from).find((fact) => fact.key === "permissions")?.lines.map((line) => [line.value, line.detail]);
    expect(details(own(1))).toEqual([["1", "The app’s own"]]);
    expect(details(own(2))).toEqual([["2", "All the app’s own"]]);
    expect(details(own(0))).toEqual([["0", null]]);
    const all: AbilityId[] = ["no-internet", "no-location", "no-camera", "no-microphone", "no-contacts", "no-permissions"];
    expect(factsFor(model, own(0, all)).find((fact) => fact.key === "never")?.lines[0]?.links?.map((link) => link.label)).toEqual(["Internet", "Your location", "Camera", "Microphone", "Contacts", "Anything else but its own"]);
    expect(abilitiesFor(model, own(0, all)).map(({ link }) => link.label)).toEqual(["Never asks for the internet"]);
    expect(details(own(1, []))).toEqual([["1", null]]);
    expect(onRow(own(1), ["no-permissions"])).toBe("No permissions but its own");
    expect(onRow(own(0), ["no-permissions"])).toBe("");
    expect(rowWords(own(1), ["no-permissions"])[0]?.brief).toBe("Own permissions");
    const other = { ...own(0), app: app({ id: "b", index: [facts(), facts({ origin: "izzy", permissionCount: 1 })] }) };
    expect(rowWords(other, ["no-permissions"])[0]?.brief, "whichever source counts one").toBe("Own permissions");
    const listed = { ...entry("a"), app: app({ id: "a", index: [facts({ permissionCount: 1 })] }), can: can(["no-permissions"], [], null) };
    expect(factsFor(model, listed).find((fact) => fact.key === "permissions")?.lines).toMatchObject([{ value: "1", detail: "The app’s own", sources: ["F-Droid"] }]);
    expect(onRow(listed, ["no-permissions"])).toBe("No permissions but its own");
  });

  test("an app's details say under its name that it never asks for the internet, and nothing where it does or nobody knows", () => {
    const labels = (yes: AbilityId[], unknown: AbilityId[] = []) => sheetChips({ ...entry("b"), can: can(yes, unknown) }).map(({ text }) => text).filter((text) => /internet/.test(text));
    expect(labels(["no-internet"])).toEqual(["No internet permission"]);
    expect(labels([])).toEqual([]);
    expect(labels([], ["no-internet"])).toEqual([]);
    expect(sheetChips({ ...entry("b"), releasedAt: Date.UTC(2026, 10, 13) }).at(-1)).toMatchObject({ text: "Updated Nov 13, 2026", tone: "neutral" });
    expect(sheetChips({ ...entry("a"), app: app({ id: "a", index: [facts({ minSdk: 24 })] }) }).at(-1)).toMatchObject({ key: "android", text: "Android 7.0+" });
    expect(sheetChips({ ...entry("b"), releasedAt: null }).some(({ key }) => key === "released")).toBe(false);
  });

  test("an index that read no manifest is quoted for no figure: what nobody states is unknown", () => {
    const bare = (more: Partial<IndexFacts>[], answers: AppAbilities) => ({ ...entry("a"), app: app({ id: "a", index: more.map((one) => facts(one)) }), can: answers });
    const row = (from: Entry) => factsFor(model, from).find((fact) => fact.key === "permissions")?.lines.map((line) => [line.value, line.sources]);
    expect(row(bare([{ noManifest: true }], can([], ["no-camera"], null)))).toEqual([["Unknown", []]]);
    expect(row(bare([{ noManifest: true }, { origin: "izzy", permissionCount: 3 }], can([], ["no-camera"], null)))).toEqual([["3", ["IzzyOnDroid"]]]);
    expect(row(bare([{ noManifest: true }], can([], ["no-camera"], { permissions: 0 })))).toEqual([["0", ["Its package (1.0)"]]]);
    expect(factsFor(model, bare([{ noManifest: true }], can([], ["no-camera"], null))).some((fact) => fact.key === "anti-unknown")).toBe(false);
  });

  test("Tasker roles, and any file, said once for two kinds of it", () => {
    const of = (read: Parameters<typeof can>[2]) => ({ ...entry("b"), can: can(["tasker", "photo", "text"], [], read) });
    expect(declaredWords(of({ tasker: ["action-edit", "action-fire", "event-edit"] }), "tasker")).toBe("Tasker actions and events");
    expect(onRow(of({ types: { photo: "*/*", text: "*/*" } }), ["photo", "text"])).toBe("Accepts any file");
    expect(onRow(of({ tasker: ["action-edit", "condition-query"] }), ["tasker"])).toBe("Works with Tasker: actions and conditions");
    expect(onRow(of({}), ["tasker"])).toBe("");
  });

  test("the details list each ability with the size of its list, and what is never asked for beside the permissions", () => {
    expect(abilitiesFor(model, entry("a")).map(({ link, detail }) => [link.key, link.label, link.count, detail])).toEqual([
      ["tile", "Puts a switch in the quick settings", 2, "9 switches (tiles)"],
      ["photo", "Accepts a photo you share", 2, "photo sharing (image/*)"],
    ]);
    expect(abilitiesFor(model, entry("e"))).toEqual([]);
    const never = factsFor(model, entry("b")).find((fact) => fact.key === "never");
    expect(never?.lines[0]?.sources).toEqual(["Its package (1.0)"]);
    expect(never?.lines[0]?.links?.map((link) => link.label)).toEqual(["Internet"]);
    expect(factsFor(model, entry("a")).find((fact) => fact.key === "never")?.lines[0]?.sources).toEqual(["F-Droid"]);
    expect(factsFor(model, entry("b")).find((fact) => fact.key === "permissions")?.lines[0]).toMatchObject({ value: "4", sources: ["Its package (1.0)"] });
    expect(factsFor(model, entry("e")).find((fact) => fact.key === "permissions")?.lines[0]?.value).toBe("Unknown");
  });

  test("the row's chip follows the widened answer", () => {
    expect(rowChips(model, entry("b"), new Set()).map((chip) => chip.key)).toContain("no-internet");
  });
});

describe("a build that does not say what the packages declare", () => {
  const without = buildModel(catalog({ apps: APPS }), NOW);
  const plain = buildVocabulary(without);

  test("offers no ability, and the internet filter is what it was", () => {
    expect(plain.defs.filter((def) => def.ability)).toEqual([]);
    expect(plain.def("no-internet")).toMatchObject({ group: "access", label: "No internet permission" });
    expect(ids("no-internet", "", without)).toEqual(["a"]);
    const query = parseQuery(plain, { f: "photo,no-internet" });
    expect(query.filters).toEqual(["no-internet"]);
    expect(sentenceFor(plain, query, 1)).toBeNull();
    expect(abilityNote(plain, without.entries, query)).toBeNull();
    const [first] = without.entries;
    if (!first) throw new Error("no entry");
    expect(factsFor(without, first).find((fact) => fact.key === "no-internet" || fact.key === "never")?.key).not.toBe("never");
  });
});

describe("reading the part", () => {
  test("keeps what it knows and leaves out what it does not", () => {
    const apps = ["good", "elsewhere", "bad", "worse"].map((id) => ({ id }));
    const read = readPackages({
      apps: [
        { yes: ["tile", "teleport", 4], unknown: ["photo"], read: { version: 7, from: "github", on: "2026-11-10", tiles: "many", types: { photo: 3, text: "text/*" }, tasker: "x" } },
        { yes: ["tile"], unknown: [], read: { version: "1", from: "elsewhere", on: "2026-11-10" }, named: { izzy: ["no-camera", "teleport"], fdroid: 3 } },
        { yes: "tile" },
        null,
      ],
    }, apps);
    expect(read).toEqual({
      good: { yes: ["tile"], unknown: ["photo"], read: { version: null, from: "github", on: "2026-11-10", types: { text: "text/*" }, tasker: [] } },
      elsewhere: { yes: ["tile"], unknown: [], named: { fdroid: [], izzy: ["no-camera"] } },
    });
  });

  test("a part in no known form is no part", () => {
    for (const value of [null, [], "x", {}, { apps: {} }, { apps: [null] }, { apps: "x" }]) expect(readPackages(value, [{ id: "a" }, { id: "b" }]), "as many answers as the atlas has apps, or none").toBeNull();
  });
});
