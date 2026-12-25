/** The build with and without package readings, over the synthetic upstream cache. */
import assert from "node:assert/strict";
import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import { writeUpstreamCache } from "../fixture/upstream-cache.mjs";
import { fixtureBuild, quietStderr, tempDir } from "./helpers.mjs";

const PART = "sources/packages.json";

function published(out) {
  const version = JSON.parse(readFileSync(join(out, "version.json"), "utf8"));
  const dir = join(out, version.manifest, "..");
  const manifest = JSON.parse(readFileSync(join(out, version.manifest), "utf8"));
  const file = manifest.files.find((entry) => entry.role === "packages");
  return { version, file, part: file ? JSON.parse(readFileSync(join(dir, file.path), "utf8")) : null, paths: manifest.files.map((entry) => entry.path) };
}

test("the build publishes what the packages declare when it is given readings, and is otherwise the same without them", async (t) => {
  quietStderr(t);
  const cache = writeUpstreamCache(join(tempDir(t), "cache"));
  const readings = join(cache, "package-readings", "readings.json");
  const broken = join(tempDir(t), "readings.json");
  writeFileSync(broken, readFileSync(readings, "utf8").slice(0, 500));

  const outputs = {};
  for (const [name, extra] of Object.entries({ with: ["--readings", readings], again: ["--readings", readings], without: [], missing: ["--readings", `${broken}.gone`], unreadable: ["--readings", broken] })) {
    const out = join(tempDir(t), "data");
    const { outcome } = await fixtureBuild(t, out, extra);
    assert.equal(outcome.code, 0, name);
    outputs[name] = { ...published(out), report: outcome.report.packages, markdown: readFileSync(join(out, "report.md"), "utf8") };
  }

  const { file, part, report, markdown } = outputs.with;
  assert.equal(file.path, PART);
  assert.equal(file.license, "CC0-1.0");
  assert.equal(part.header.license, "CC0-1.0");
  assert.deepEqual([report.status, report.readings, report.dropped, report.earlier, report.apps, report.unused], ["read", 9, 1, 1, 9, 0]);
  assert.match(markdown, /9 readings \(1 in an earlier format\), 1 entries dropped/);
  for (const [id, n] of Object.entries(report.answers)) {
    assert.ok(n.yes > 0, `${id}: an app says yes`);
    assert.ok(n.no > 0, `${id}: an app says no`);
    assert.ok(n.unknown > 0, `${id}: an app is unknown`);
  }
  assert.equal(outputs.again.version.manifest, outputs.with.version.manifest, "the same readings give the same files");

  for (const [name, status] of [["without", "not-given"], ["missing", "missing"], ["unreadable", "unreadable"]]) {
    assert.equal(outputs[name].part, null, name);
    assert.equal(outputs[name].report.status, status);
    assert.equal(outputs[name].version.hash, outputs.without.version.hash);
    assert.match(outputs[name].markdown, /so (it|this build) has no `sources\/packages\.json`/);
  }
  assert.notEqual(outputs.with.version.hash, outputs.without.version.hash, "the catalog hash covers the part");
  assert.deepEqual(outputs.with.paths.filter((path) => path !== PART), outputs.without.paths);
});
