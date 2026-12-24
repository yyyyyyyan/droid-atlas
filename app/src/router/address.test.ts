import { describe, expect, test } from "vitest";
import { appPath, canonicalPath, climb, hashAt, isEntryPath, pathFor } from "./address.ts";
import { parseHash } from "./route.ts";

const every = (): boolean => true;

describe("which hash an address stands for", () => {
  test.each([
    ["app/org.fdroid.fdroid", "", "#/app/org.fdroid.fdroid"],
    ["app/org.fdroid.fdroid/", "", "#/app/org.fdroid.fdroid"],
    ["app/org.fdroid.fdroid", "#", "#/app/org.fdroid.fdroid"],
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

  test("the root for a list, for a page, and for an app the catalog does not have", () => {
    for (const hash of ["#/", "#/cat/browsers", "#/region/media", "#/about/health"]) expect(pathFor(hash, every)).toBe("");
    expect(pathFor("#/cat/browsers?app=gone", () => false)).toBe("");
    expect(pathFor("#/app/gone", () => false)).toBe("");
  });

  test("an id cannot leave its segment", () => {
    expect(appPath("../a b?c#d")).toBe("app/..%2Fa%20b%3Fc%23d");
  });
});

test("the page a route is known by: the app's, the category's, the region's, else the map", () => {
  expect(canonicalPath(parseHash("#/cat/browsers?app=org.a"))).toBe("app/org.a");
  expect(canonicalPath(parseHash("#/cat/browsers?f=root&sort=stars"))).toBe("cat/browsers");
  expect(canonicalPath(parseHash("#/region/media"))).toBe("region/media");
  for (const hash of ["", "#/", "#/search?q=a", "#/lens/new", "#/app/gone"]) expect(canonicalPath(parseHash(hash))).toBe("");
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
