import { describe, expect, test } from "vitest";
import { appPath, canonicalPath, climb, hashAt, isEntryPath, pathFor, servable } from "./address.ts";
import { parseHash } from "./route.ts";

const every = (): boolean => true;

describe("which hash an address stands for", () => {
  test.each([
    ["app/org.fdroid.fdroid", "", "#/app/org.fdroid.fdroid"],
    ["app/org.fdroid.fdroid/", "", "#/app/org.fdroid.fdroid"],
    ["app/org.fdroid.fdroid", "#", "#/app/org.fdroid.fdroid"],
    ["app/org.fdroid.fdroid.html", "", "#/app/org.fdroid.fdroid"],
    ["app/org.fdroid.fdroid.html", "#/app/a.html", "#/app/a.html"],
    ["cat/browsers", "", "#/cat/browsers"],
    ["region/media", "", "#/region/media"],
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

  test("the root for any other place, and for an app, category or region the catalog does not have", () => {
    for (const hash of ["", "#/", "#/lens/new", "#/search?q=a", "#/all", "#/about/health"]) expect(pathFor(hash, every)).toBe("");
    for (const hash of ["#/cat/gone", "#/region/gone"]) expect(pathFor(hash, () => false)).toBe("");
    expect(pathFor("#/cat/browsers?app=gone", () => false)).toBe("");
    expect(pathFor("#/app/gone", () => false)).toBe("");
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
  expect(canonicalPath(parseHash("#/cat/browsers?app=gone"), () => false)).toBe("");
});

test("entry addresses are the listed ones and nothing beneath or beside them", () => {
  expect(["app/a", "app/a.b.c/", "cat/x", "region/x"].every(isEntryPath)).toBe(true);
  expect(["", "app", "app/", "app//", "app/a/b", "application/a", "data/c", "assets/x.js", "phone"].some(isEntryPath)).toBe(false);
});

test("a page's links climb as many levels as its address is deep", () => {
  const html = '<link href="./theme.js"><a href="./#/">';
  expect(climb(html, "")).toBe(html);
  expect(climb(html, "phone")).toBe(html);
  expect(climb(html, "app/a")).toBe('<link href="../theme.js"><a href="../#/">');
  expect(climb(html, "app/a/")).toBe('<link href="../../theme.js"><a href="../../#/">');
  expect(new URL("../theme.js", "https://example.org/sub/path/app/org.a").href).toBe("https://example.org/sub/path/theme.js");
});
