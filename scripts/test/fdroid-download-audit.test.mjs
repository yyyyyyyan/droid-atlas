import assert from "node:assert/strict";
import { mkdtempSync, writeFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { expectedFdroidDownloads } from "../../tests/e2e/audit/fdroid-downloads.ts";

const now = "2026-12-29T08:00:00Z";
const weeks = ["2026-11-16", "2026-11-23", "2026-11-30", "2026-12-07", "2026-12-14", "2026-12-21"];
const period = { from: "2026-11-16", to: "2026-12-20" };

function fixture(t) {
  const dir = mkdtempSync(join(tmpdir(), "fdroid-audit-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const put = (name, value) => writeFileSync(join(dir, name), JSON.stringify(value));
  const index = (server, dates) => put(`${server}.index.json`, dates.map(d => d + ".json"));
  const file = (server, date, days, count) => put(`${server}.${date}.json`, {
    firstProcessedDate: date + "T00:00:00Z",
    lastProcessedDate: new Date(Date.parse(date) + days * 86_400_000).toISOString(),
    paths: { "/repo/org.example.app_1.apk": { hits: count }, "/archive/org.example.app_2.apk": { hits: 10 }, "/repo/index-v2.json": { hits: 999 } },
  });
  return { dir, index, file };
}

test("a hole in the shared F-Droid weeks does not add the other servers' partial coverage", t => {
  const { dir, index, file } = fixture(t);
  for (const server of ["http02.fdroid.net", "http03.fdroid.net", "http04.fdroid.net"]) {
    index(server, weeks);
    for (const week of weeks) {
      const partial = week === "2026-12-21" || (server === "http03.fdroid.net" && week === "2026-11-30");
      file(server, week, partial ? 0 : 6.9, week === "2026-11-30" ? 1000 : 100);
    }
  }
  const actual = expectedFdroidDownloads(dir, now);
  assert.deepEqual(actual.period, period);
  assert.equal(actual.hits.get("org.example.app"), 12 * 110);
});

test("only indexed recent first-party servers and their latest four complete common weeks count", t => {
  const { dir, index, file } = fixture(t);
  for (const server of ["http02.fdroid.net", "http03.fdroid.net"]) {
    index(server, weeks);
    for (const week of weeks) file(server, week, 6.9, 100);
    file(server, "2026-12-08", 6, 5000); // Cached but not advertised by the index.
  }
  index("http01.fdroid.net", ["2024-11-25"]);
  file("http01.fdroid.net", "2024-11-25", 6.9, 9000);
  file("http01.fdroid.net", "2026-12-07", 6.9, 9000); // Unindexed residue from an inactive server.
  index("http99.fdroid.net", weeks);
  for (const week of weeks) file("http99.fdroid.net", week, 6.9, 9000);
  const actual = expectedFdroidDownloads(dir, now);
  assert.deepEqual(actual.period, { from: "2026-11-30", to: "2026-12-27" });
  assert.equal(actual.hits.get("org.example.app"), 8 * 110);
});

test("no F-Droid figures are expected when active servers share no complete week", t => {
  const { dir, index, file } = fixture(t);
  index("http02.fdroid.net", [weeks[0]]);
  index("http03.fdroid.net", [weeks[1]]);
  file("http02.fdroid.net", weeks[0], 6.9, 100);
  file("http03.fdroid.net", weeks[1], 6.9, 100);
  assert.equal(expectedFdroidDownloads(dir, now), null);
});
