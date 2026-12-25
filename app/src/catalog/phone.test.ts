import { describe, expect, test } from "vitest";
import { PLACES, type AbilityId } from "../../../schema/abilities.ts";
import type { AppAbilities, PackageAnswers } from "../../../schema/parts.ts";
import { buildVocabulary, parseQuery, runQuery } from "./filters.ts";
import { catalogPlaces } from "../router/browser.ts";
import { PHONE } from "../router/route.ts";
import { app, catalog } from "./fixtures.ts";
import { buildModel } from "./model.ts";
import { holder, phonePlaces, shownOnce, type PhonePlace } from "./phone.ts";
import type { App } from "./schema.ts";

const can = (yes: AbilityId[], unknown: AbilityId[] = []): AppAbilities => ({ yes, unknown });
const starred = (id: string, name: string, stars: number | null, icon: string | null = "icons/a.webp"): App => {
  const base = app({ id, name, search: name.toLowerCase(), icon });
  return { ...base, github: stars === null || !base.github ? null : { ...base.github, stars } };
};

const APPS = [
  starred("bare", "Bare", 9000, null),
  starred("few", "Few", 10),
  starred("many", "Many", 500),
  starred("same-b", "Same B", 10),
  starred("unstarred", "Unstarred", null),
  { ...starred("unread", "Unread", 9999), category: "system-tools", region: "system" },
];
const PACKAGES: PackageAnswers = {
  bare: can(["tile", "no-camera"]),
  few: can(["tile", "photo", "no-camera"]),
  many: can(["tile", "photo", "text"]),
  "same-b": can(["widget", "text", "no-camera"], ["tile"]),
  unstarred: can(["tile", "widget"], ["photo"]),
};

const model = buildModel(catalog({ apps: APPS }), Date.parse("2026-11-11T00:00:00Z"), PACKAGES);
const vocabulary = buildVocabulary(model);
const drawn = (f = "", q = ""): PhonePlace[] => phonePlaces(vocabulary, model.entries, parseQuery(vocabulary, { f, q }));
const place = (id: string, f = "", q = ""): PhonePlace => {
  const found = drawn(f, q).find((one) => one.id === id);
  if (!found) throw new Error(id);
  return found;
};
const names = (one: PhonePlace): string[] => one.apps.map((entry) => entry.app.id);
const choice = (one: PhonePlace, id: AbilityId) => one.choices.find((each) => each.id === id);

test("the apps of a place with one ability are looked for once, however often they are asked for", () => {
  let looked = 0;
  const apps = new Proxy(model.entries, { get: (list, key) => { if (key === "filter") looked += 1; return Reflect.get(list, key) as unknown; } });
  const holding = holder(vocabulary, apps);
  expect(holding("widget").map((entry) => entry.app.id).sort()).toEqual(["same-b", "unstarred"]);
  expect(holding("widget")).toBe(holding("widget"));
  holding("tile");
  expect(looked).toBe(2);
});

describe("what each place on the drawn phone holds", () => {
  test("every place of the table is there once, with its own abilities", () => {
    expect(drawn().map((one) => one.id).sort()).toEqual([...PLACES].sort());
    expect(place("share-sheet").choices.map((each) => each.id)).toEqual(["photo", "text", "video", "sound", "document"]);
  });

  test("the apps that show there: those with an icon first, then by stars, then by name", () => {
    expect(names(place("quick-settings"))).toEqual(["many", "few", "unstarred", "bare"]);
    expect(names(place("home-screen"))).toEqual(["same-b", "unstarred"]);
  });

  test("an app counts once in a place where it shows twice", () => {
    expect(place("share-sheet").count).toBe(3);
    expect(names(place("share-sheet"))).toEqual(["many", "few", "same-b"]);
  });

  test("an app with no answer, or whose package nobody read, is in no place", () => {
    expect(names(place("quick-settings"))).not.toContain("same-b");
    expect(drawn().flatMap(names)).not.toContain("unread");
  });

  test("a choice narrows the other places, and its own place holds what the list holds", () => {
    expect(names(place("quick-settings", "photo"))).toEqual(["many", "few"]);
    const shared = place("share-sheet", "photo");
    expect(names(shared)).toEqual(["many", "few"]);
    expect(shared.count).toBe(runQuery(vocabulary, model.entries, parseQuery(vocabulary, { f: "photo" })).length);
    expect(shared.on).toEqual(["photo"]);
    expect(place("quick-settings", "photo").on).toEqual([]);
  });

  test("each choice says how many apps the list would hold with it", () => {
    const sheet = place("share-sheet", "photo");
    expect(choice(sheet, "photo")).toMatchObject({ on: true, count: 2 });
    expect(choice(sheet, "text")).toMatchObject({ on: false, count: 1 });
    expect(choice(sheet, "sound")).toMatchObject({ on: false, count: 0 });
  });

  test("a search and a filter that is not on the phone narrow it too", () => {
    expect(names(place("quick-settings", "", "few"))).toEqual(["few"]);
    expect(place("quick-settings", "c:system-tools").count).toBe(0);
  });

  test("a place nothing matches holds none; with a choice in it, it still says which", () => {
    expect(place("tv-and-car")).toMatchObject({ count: 0, on: [], apps: [] });
    const none = place("home-screen", "widget,photo");
    expect(none).toMatchObject({ count: 0, on: ["widget"], apps: [] });
  });

  test("where nobody is known to show, a place and a choice say so while some app of the list has no answer, and no otherwise", () => {
    expect(place("tv-and-car")).toMatchObject({ count: 0, unknown: true });
    expect(choice(place("share-sheet"), "sound")).toMatchObject({ count: 0, unknown: true });
    expect(place("quick-settings")).toMatchObject({ count: 4, unknown: false });
    const answered = "bare";
    expect(place("tv-and-car", "", answered)).toMatchObject({ count: 0, unknown: false });
    expect(choice(place("share-sheet", "", answered), "sound")).toMatchObject({ count: 0, unknown: false });
    expect(place("share-sheet", "", "unstarred"), "one of its choices is open").toMatchObject({ count: 0, unknown: true });
    expect(place("home-screen", "widget,photo"), "a list that holds nothing leaves nothing open").toMatchObject({ count: 0, unknown: false });
  });

  test("without package readings nothing is in any place", () => {
    const bare = buildModel(catalog({ apps: APPS }), 0, null);
    const words = buildVocabulary(bare);
    expect(phonePlaces(words, bare.entries, parseQuery(words, {})).every((one) => one.count === 0)).toBe(true);
  });
});

test("the drawn phone is a place only in a build that says what apps do, so another build does not resume it", () => {
  const bare = buildModel(catalog({ apps: APPS }), 0, null);
  expect(catalogPlaces(model, vocabulary).exists(PHONE)).toBe(true);
  expect(catalogPlaces(bare, buildVocabulary(bare)).exists(PHONE)).toBe(false);
});

describe("which apps the closed places show", () => {
  const [a, b, c, d] = model.entries;
  if (!a || !b || !c || !d) throw new Error("four apps");
  const ids = (shown: ReadonlyMap<string, readonly { app: App }[]>, id: string) => shown.get(id)?.map((entry) => entry.app.id);

  test("an app stands in one place while others have more to show, and the place with the fewest chooses first", () => {
    const shown = shownOnce([{ id: "many", apps: [a, b, c, d], room: 2 }, { id: "few", apps: [a, b], room: 1 }]);
    expect(ids(shown, "few")).toEqual([a.app.id]);
    expect(ids(shown, "many")).toEqual([b.app.id, c.app.id]);
  });

  test("a place that runs out shows apps that stand elsewhere, and one app stands wherever it shows", () => {
    const shown = shownOnce([{ id: "one", apps: [a], room: 4 }, { id: "two", apps: [a, b], room: 4 }]);
    expect(ids(shown, "one")).toEqual([a.app.id]);
    expect(ids(shown, "two")).toEqual([b.app.id, a.app.id]);
    expect(ids(shownOnce([{ id: "none", apps: [], room: 4 }]), "none")).toEqual([]);
  });
});
