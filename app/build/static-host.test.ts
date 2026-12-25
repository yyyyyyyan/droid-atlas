import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { afterAll, describe, expect, test } from "vitest";
import { hostAnswer } from "./static-host.ts";

const root = mkdtempSync(join(tmpdir(), "host-"));
for (const file of ["index.html", "404.html", "theme.js", "app/org.fdroid.fdroid.html", "app/org.Case.App.html", "app/org.case.app.html", "app/a.html.html", "dir/org.dir.app/index.html"]) {
  mkdirSync(dirname(join(root, file)), { recursive: true });
  writeFileSync(join(root, file), file);
}
afterAll(() => rmSync(root, { recursive: true, force: true }));

/** What `wrangler dev` 4.152.0 answered for the same files, one line each. */
describe("the host's answers", () => {
  test.each([
    ["/", 200, "index.html"],
    ["/index.html", 307, "/"],
    ["/theme.js?v=1", 200, "theme.js"],
    ["/app/org.fdroid.fdroid", 200, "app/org.fdroid.fdroid.html"],
    ["/app/org.fdroid.fdroid?utm=x&y=1", 200, "app/org.fdroid.fdroid.html"],
    ["/app/org.fdroid.fdroid/", 307, "/app/org.fdroid.fdroid"],
    ["/app/org.fdroid.fdroid/?utm=x", 307, "/app/org.fdroid.fdroid?utm=x"],
    ["/app/org%2Efdroid%2Efdroid", 307, "/app/org.fdroid.fdroid"],
    ["/app/org.fdroid.fdroid.html", 307, "/app/org.fdroid.fdroid"],
    ["/app/org.Case.App", 200, "app/org.Case.App.html"],
    ["/app/org.case.app", 200, "app/org.case.app.html"],
    ["/app/ORG.case.app", 404, "404.html"],
    ["/app/a.html", 200, "app/a.html.html"],
    ["/app/nope", 404, "404.html"],
    ["/app/nope/", 404, "404.html"],
    ["/app/", 404, "404.html"],
    ["/app", 404, "404.html"],
    ["/dir/org.dir.app", 307, "/dir/org.dir.app/"],
    ["/dir/org.dir.app/", 200, "dir/org.dir.app/index.html"],
  ])("%s", (url, status, what) => {
    expect(hostAnswer(root, url)).toEqual(status === 307 ? { status, location: what } : { status, file: join(root, what) });
  });

  test("nothing outside the site is reached", () => {
    for (const url of ["/../../etc/passwd", "/..%2f..%2fetc/passwd", "/%2e%2e/%2e%2e/etc/passwd", "/..\\..\\etc\\passwd", "/%zz", "/a%00b"]) {
      expect(hostAnswer(root, url), url).toEqual({ status: 404, file: join(root, "404.html") });
    }
  });
});

test("a name longer than a file can have is an address nothing stands at", () => {
  expect(hostAnswer(import.meta.dirname, `/${"a".repeat(300)}`)).toEqual({ status: 404, file: null });
});
