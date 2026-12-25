import { describe, expect, test } from "vitest";
import { appPath, canonicalPath, climb, hashAt, isEntryPath, pathFor, servable, type Standing } from "./address.ts";
import { buildHash, parseHash, placeOf } from "./route.ts";

const every: Standing = { exists: () => true, abilities: new Set(["tile", "photo", "no-camera"]) };
const nothing: Standing = { exists: () => false, abilities: new Set() };

describe("which hash an address stands for", () => {
  test.each([
    ["app/org.fdroid.fdroid", "", "#/app/org.fdroid.fdroid"],
    ["app/org.fdroid.fdroid/", "", "#/app/org.fdroid.fdroid"],
    ["app/org.fdroid.fdroid", "#", "#/app/org.fdroid.fdroid"],
    ["app/org.fdroid.fdroid.html", "", "#/app/org.fdroid.fdroid"],
    ["app/org.fdroid.fdroid.html", "#/app/a.html", "#/app/a.html"],
    ["cat/browsers", "", "#/cat/browsers"],
    ["region/media", "", "#/region/media"],
    ["phone", "", "#/phone"],
    ["phone/", "", "#/phone"],
    ["phone.html", "", "#/phone"],
    ["can/no-camera", "", "#/can/no-camera"],
    ["can/tile.html", "#/phone?f=tile", "#/phone?f=tile"],
    ["app/org.example", "#/cat/browsers?app=org.example", "#/cat/browsers?app=org.example"],
    ["app/org.example", "#/", "#/"],
    ["", "", ""],
    ["index.html", "", ""],
    ["app", "", ""],
    ["app/", "", ""],
    ["app/a/b", "", ""],
    ["data/version.json", "", ""],
  ])("%s with %s", (path, hash, expected) => {
    expect(hashAt(path, hash)).toBe(expected);
  });

  test("an address no page stands at is no route, although the same words behind '#' would lead somewhere", () => {
    const pageless = (): boolean => true;
    for (const [path, name] of [["cat/personal", "/cat/personal"], ["phone/", "/phone"], ["cat/android-foss%2Flauncher", "/cat/android-foss/launcher"]] as const) {
      const route = parseHash(hashAt(path, "", pageless));
      expect(route.path, path).toEqual([name]);
      expect(placeOf(route), path).toEqual({ kind: "unknown" });
      expect(parseHash(buildHash(route)), "the same once the address is written and loaded again").toEqual(route);
    }
    expect(hashAt("cat/personal", "#/cat/personal", pageless)).toBe("#/cat/personal");
  });

  test("a percent-encoded path opens the same app", () => {
    expect(parseHash(hashAt("app/org%2Efdroid%2Efdroid", "")).path).toEqual(["app", "org.fdroid.fdroid"]);
    expect(parseHash(hashAt("app/%zz", "")).path).toEqual(["app", "%zz"]);
  });
});

describe("which path stands in front of a hash", () => {
  test("the app's own while its details are open, whatever the list beneath", () => {
    for (const hash of ["#/cat/browsers?app=org.Example_a-1", "#/search?q=x&sort=stars&app=org.Example_a-1", "#/?app=org.Example_a-1"]) {
      expect(pathFor(hash, every)).toBe("app/org.Example_a-1");
    }
  });

  test("a category's or region's own while it is on screen, narrowed or sorted too", () => {
    expect(pathFor("#/cat/browsers", every)).toBe("cat/browsers");
    expect(pathFor("#/cat/browsers?f=root&sort=stars", every)).toBe("cat/browsers");
    expect(pathFor("#/region/media", every)).toBe("region/media");
  });

  test("an ability's own while it is all that is asked of a list of every app, as a list or on the drawn phone", () => {
    for (const hash of ["#/all?f=photo", "#/phone?f=photo"]) expect(pathFor(hash, every)).toBe("can/photo");
    expect(pathFor("#/phone", every)).toBe("phone");
    expect(pathFor("#/all?f=photo&app=org.a", every)).toBe("app/org.a");
  });

  test("the root once anything else is asked too, elsewhere, and for what has no page in this build", () => {
    for (const hash of ["#/all?f=photo,tile", "#/phone?f=photo,no-camera", "#/all?f=photo,root", "#/all?q=a&f=photo", "#/all?f=photo&sort=stars", "#/phone?q=a", "#/phone?sort=stars", "#/all?f=root", "#/all?f=video", "#/search?f=photo", "#/lens/no-camera"]) {
      expect(pathFor(hash, every), hash).toBe("");
    }
    for (const hash of ["#/phone", "#/all?f=photo"]) expect(pathFor(hash, { ...every, abilities: new Set() }), `${hash}, a build without package readings`).toBe("");
  });

  test("the root for any other place, and for an app, category or region the catalog does not have", () => {
    for (const hash of ["", "#/", "#/lens/new", "#/search?q=a", "#/all", "#/about/health"]) expect(pathFor(hash, every)).toBe("");
    for (const hash of ["#/cat/gone", "#/region/gone"]) expect(pathFor(hash, nothing)).toBe("");
    expect(pathFor("#/cat/browsers?app=gone", nothing)).toBe("");
    expect(pathFor("#/app/gone", nothing)).toBe("");
  });

  test("an id that can have no page keeps the form behind the '#', and cannot leave its segment", () => {
    for (const id of ["org.example.html", "org.example.HTML", "index", "Index", ".", "..", "a".repeat(251), "../a b?c#d"]) {
      expect(servable(id), id).toBe(false);
      expect(appPath(id)).toBe(`#/app/${encodeURIComponent(id)}`);
      expect(pathFor(`#/cat/browsers?app=${encodeURIComponent(id)}`, every), id).toBe("");
    }
    for (const id of ["org.example.htmlx", "index.app", "a".repeat(250), "..a"]) expect(pathFor(`#/?app=${id}`, every), id).toBe(`app/${id}`);
  });
});

test("the page a route is known by: the app's, the category's, the region's, else the map", () => {
  expect(canonicalPath(parseHash("#/cat/browsers?app=org.a"), every)).toBe("app/org.a");
  expect(canonicalPath(parseHash("#/cat/browsers?app=org.a.html"), every)).toBe("#/app/org.a.html");
  expect(canonicalPath(parseHash("#/cat/browsers?f=root&sort=stars"), every)).toBe("cat/browsers");
  expect(canonicalPath(parseHash("#/region/media"), every)).toBe("region/media");
  for (const hash of ["", "#/", "#/search?q=a", "#/lens/new", "#/app/gone"]) expect(canonicalPath(parseHash(hash), every)).toBe("");
  expect(canonicalPath(parseHash("#/cat/browsers?app=gone"), nothing)).toBe("");
});

test("entry addresses are the listed ones and nothing beneath or beside them", () => {
  expect(["app/a", "app/a.b.c/", "cat/x", "region/x", "phone", "phone/", "phone.html", "can/tile"].every(isEntryPath)).toBe(true);
  expect(["", "app", "app/", "app//", "app/a/b", "application/a", "data/c", "assets/x.js", "phones", "phone/a", "phone.htmlx", "can", "can/"].some(isEntryPath)).toBe(false);
});

test("a page's links climb as many levels as its address is deep", () => {
  const html = '<link href="./theme.js"><a href="./#/">';
  expect(climb(html, "")).toBe(html);
  expect(climb(html, "phone")).toBe(html);
  expect(climb('<meta content="./run.sh"><img src="./a.png">', "app/a")).toBe('<meta content="./run.sh"><img src="../a.png">');
  expect(climb(html, "app/a")).toBe('<link href="../theme.js"><a href="../#/">');
  expect(climb(html, "app/a/")).toBe('<link href="../../theme.js"><a href="../../#/">');
  expect(new URL("../theme.js", "https://example.org/sub/path/app/org.a").href).toBe("https://example.org/sub/path/theme.js");
});
