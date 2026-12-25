import assert from "node:assert/strict";
import { test } from "node:test";
import { EVIDENCE_LEVELS } from "../../schema/catalog.ts";
import { AXML_LIMITS, AxmlError, parseAxml, type AxmlLimits } from "../apk/axml.ts";
import { HTTP_LIMITS, HttpReadError, openPackage, packageHost } from "../apk/http.ts";
import { ManifestError, readManifest } from "../apk/manifest.ts";
import { PackageReadError, readPackage } from "../apk/read.ts";
import { findEntry, readDirectory, readEntry, type RangeSource, ZipError } from "../apk/zip.ts";
import { buildZip, el, encodeAxml, pooledAxml, rangeServer, utf16Data, type FakeElement, type FakeValue, type ZipFile } from "./apk-fixtures.ts";

const PKG = "org.example.tiles";
const FDROID = "https://f-droid.org/repo/org.example.tiles_7.apk";
const GITHUB = "https://github.com/example/tiles/releases/download/v1.0/tiles-1.0.apk";
const GITHUB_ASSET = "https://release-assets.githubusercontent.com/signed/tiles-1.0.apk";

function filter(actions: string[], categories: string[] = [], data: Record<string, string | { ref: number }>[] = []): FakeElement {
  return el("intent-filter", {}, [
    ...actions.map((name) => el("action", { name })),
    ...categories.map((name) => el("category", { name })),
    ...data.map((attrs) => el("data", attrs)),
  ]);
}

/** An invented manifest that declares one of everything the reader looks for. */
function sampleManifest(): FakeElement {
  return el("manifest", { "@package": PKG, versionCode: 7, versionName: "1.0" }, [
    el("uses-permission", { name: "android.permission.INTERNET" }),
    el("uses-permission", { name: "moe.shizuku.manager.permission.API_V23" }),
    el("application", { label: { ref: 0x7f120001 } }, [
      el("service", { name: ".WifiTile", exported: true, permission: "android.permission.BIND_QUICK_SETTINGS_TILE", label: { ref: 0x7f120002 } }, [
        filter(["android.service.quicksettings.action.QS_TILE"]),
      ]),
      el("activity", { name: "EditActivity", exported: true }, [filter(["com.twofortyfouram.locale.intent.action.EDIT_SETTING"])]),
      el("receiver", { name: "org.example.tiles.FireReceiver", exported: true }, [
        filter(["com.twofortyfouram.locale.intent.action.FIRE_SETTING"]),
      ]),
      el("activity", { name: ".ShareActivity", exported: true }, [
        filter(["android.intent.action.SEND"], ["android.intent.category.DEFAULT"], [{ mimeType: "text/plain" }, { mimeType: "image/*" }]),
        filter(["android.intent.action.SEND_MULTIPLE"], [], [{ mimeType: "image/*" }]),
      ]),
      el("activity", { name: ".LinkActivity", exported: true }, [
        filter(
          ["android.intent.action.VIEW"],
          ["android.intent.category.DEFAULT", "android.intent.category.BROWSABLE"],
          [{ scheme: "https", host: "example.org" }, { scheme: "tiles" }, { host: { ref: 0x7f130005 } }],
        ),
      ]),
      el("receiver", { name: ".ApiReceiver", permission: "org.example.tiles.permission.API" }, [
        filter(["org.example.tiles.action.TOGGLE", "org.example.tiles.action.TOGGLE"]),
      ]),
      el("receiver", { name: ".PrivateReceiver", exported: false }, [filter(["org.example.tiles.action.INTERNAL"])]),
      el("receiver", { name: ".BootReceiver", exported: { ref: 0x7f050001 } }, [filter(["android.intent.action.BOOT_COMPLETED"])]),
      el("provider", { name: "rikka.shizuku.ShizukuProvider", exported: true }),
    ]),
    el("service", { name: ".OutsideApplication" }, [filter(["android.service.quicksettings.action.QS_TILE"])]),
  ]);
}

function sampleZip(manifest: Uint8Array = encodeAxml(sampleManifest()), extra: ZipFile[] = []): Uint8Array {
  return buildZip([
    { name: "classes.dex", data: new Uint8Array(4096).fill(7) },
    { name: "AndroidManifest.xml", data: manifest, localExtra: 3 },
    { name: "resources.arsc", data: new Uint8Array(2048).fill(1), method: 0 },
    ...extra,
  ]);
}

function memory(bytes: Uint8Array): RangeSource & { reads: [number, number][] } {
  const reads: [number, number][] = [];
  return {
    size: bytes.length,
    reads,
    read(start: number, length: number): Promise<Uint8Array> {
      reads.push([start, length]);
      if (start < 0 || start + length > bytes.length) return Promise.reject(new Error("outside the file"));
      return Promise.resolve(bytes.slice(start, start + length));
    },
  };
}

test("the four evidence levels stay apart and in their order", () => {
  assert.deepEqual(EVIDENCE_LEVELS, ["documented", "statically-discovered", "reported", "experimentally-verified"]);
});

test("binary XML parses with UTF-16 and UTF-8 string pools alike", () => {
  for (const utf8 of [false, true]) {
    const root = parseAxml(encodeAxml(sampleManifest(), { utf8 }));
    assert.equal(root.name, "manifest");
    assert.equal(root.children.length, 4);
    const pkg = root.attributes.find((a) => a.name === "package");
    assert.deepEqual(pkg?.value, { type: "string", value: PKG });
  }
});

test("the manifest's interfaces are read with exported and permission as declared", () => {
  const facts = readManifest(parseAxml(encodeAxml(sampleManifest())));
  assert.equal(facts.package, PKG);
  assert.deepEqual(facts.version, { name: "1.0", code: 7 });
  const i = facts.interfaces;
  assert.deepEqual(i.tiles, [
    { type: "service", name: `${PKG}.WifiTile`, exported: true, enabled: null, permission: "android.permission.BIND_QUICK_SETTINGS_TILE" },
  ]);
  assert.deepEqual(
    i.taskerPlugin.map((t) => [t.role, t.component.name, t.component.type]),
    [
      ["action-edit", `${PKG}.EditActivity`, "activity"],
      ["action-fire", `${PKG}.FireReceiver`, "receiver"],
    ],
  );
  assert.deepEqual(
    i.shareTargets.map((s) => [s.single, s.multiple, s.mimeTypes]),
    [
      [true, false, ["text/plain", "image/*"]],
      [false, true, ["image/*"]],
    ],
  );
  assert.deepEqual(i.links, [
    {
      component: { type: "activity", name: `${PKG}.LinkActivity`, exported: true, enabled: null, permission: null },
      schemes: ["https", "tiles"],
      hosts: ["example.org", { unread: "resource-reference", ref: "0x7f130005" }],
      browsable: true,
    },
  ]);
  assert.deepEqual(i.actions, [
    {
      action: "org.example.tiles.action.TOGGLE",
      component: { type: "receiver", name: `${PKG}.ApiReceiver`, exported: null, enabled: null, permission: "org.example.tiles.permission.API" },
    },
  ]);
  assert.deepEqual(i.shizuku, { permission: true, provider: true });
});

test("a value that is a resource reference is recorded as not read, never guessed", () => {
  const manifest = el("manifest", { "@package": PKG, versionName: { ref: 0x7f140001 }, versionCode: { ref: 0x7f0a0001 } }, [
    el("application", {}, [el("receiver", { name: ".R", exported: { ref: 0x7f050001 } }, [filter(["org.example.GO"])])]),
  ]);
  const facts = readManifest(parseAxml(encodeAxml(manifest)));
  assert.deepEqual(facts.version, {
    name: { unread: "resource-reference", ref: "0x7f140001" },
    code: { unread: "resource-reference", ref: "0x7f0a0001" },
  });
  assert.deepEqual(facts.interfaces.actions[0]?.component.exported, { unread: "resource-reference", ref: "0x7f050001" });
});

test("framework attributes are found by resource id when their names are obfuscated", () => {
  const plain = readManifest(parseAxml(encodeAxml(sampleManifest())));
  const obfuscated = readManifest(parseAxml(encodeAxml(sampleManifest(), { obfuscateNames: true })));
  assert.deepEqual(obfuscated, plain);
});

test("action names that are also names of object properties are not taken for Tasker roles", () => {
  const manifest = el("manifest", { "@package": PKG }, [
    el("application", {}, [el("receiver", { name: ".R" }, [filter(["constructor", "toString", "__proto__", "hasOwnProperty"])])]),
  ]);
  const facts = readManifest(parseAxml(encodeAxml(manifest)));
  assert.deepEqual(facts.interfaces.taskerPlugin, []);
  assert.equal(facts.interfaces.actions.length, 4);
});

test("values are read as Android reads them: enabled, versionName with spaces, versionCode's range, dynamic references, no unmapped attributes", () => {
  const manifest = (version: Record<string, FakeValue>): FakeElement =>
    el("manifest", { "@package": PKG, ...version }, [
      el("application", {}, [
        el("service", { name: ".Off", exported: true, enabled: false }, [filter(["android.service.quicksettings.action.QS_TILE"])]),
        el("service", { name: ".Dynamic", exported: { dynamicRef: 0x7f050002 }, enabled: { ref: 0x7f050003 } }, [
          filter(["android.service.quicksettings.action.QS_TILE"]),
        ]),
        el("receiver", { name: ".Unmapped", "!exported": true, "!permission": "org.example.P" }, [filter(["org.example.GO"])]),
      ]),
    ]);
  const facts = readManifest(parseAxml(encodeAxml(manifest({ versionName: "1.2 beta", versionCode: 7 }))));
  assert.deepEqual(facts.version, { name: "1.2 beta", code: 7 });
  assert.deepEqual(
    facts.interfaces.tiles.map((t) => [t.exported, t.enabled]),
    [
      [true, false],
      [
        { unread: "resource-reference", ref: "0x7f050002" },
        { unread: "resource-reference", ref: "0x7f050003" },
      ],
    ],
  );
  assert.deepEqual(facts.interfaces.actions[0]?.component, {
    type: "receiver",
    name: `${PKG}.Unmapped`,
    exported: null,
    enabled: null,
    permission: null,
  });
  const negative = readManifest(parseAxml(encodeAxml(manifest({ versionName: "bad\u0001name", versionCode: -1 }))));
  assert.deepEqual(negative.version, { name: { unread: "unexpected-value" }, code: { unread: "unexpected-value" } });
  const tooLong = readManifest(parseAxml(encodeAxml(manifest({ versionName: "1".repeat(300) }))));
  assert.deepEqual(tooLong.version.name, { unread: "unexpected-value" });
});

test("Shizuku is recognized by every provider name and permission element its API has used", () => {
  for (const [provider, element] of [
    ["rikka.shizuku.ShizukuProvider", "uses-permission"],
    ["moe.shizuku.api.ShizukuProvider", "uses-permission"],
    ["moe.shizuku.api.BinderReceiveProvider", "uses-permission-sdk-23"],
  ] as const) {
    const manifest = el("manifest", { "@package": PKG }, [
      el(element, { name: "moe.shizuku.manager.permission.API_V23" }),
      el("application", {}, [el("provider", { name: provider, exported: true })]),
    ]);
    assert.deepEqual(readManifest(parseAxml(encodeAxml(manifest))).interfaces.shizuku, { permission: true, provider: true }, provider);
  }
  const elsewhere = el("manifest", { "@package": PKG }, [
    el("application", {}, [el("uses-permission", { name: "moe.shizuku.manager.permission.API_V23" }), el("provider", { name: "org.example.ShizukuProvider" })]),
  ]);
  assert.deepEqual(readManifest(parseAxml(encodeAxml(elsewhere))).interfaces.shizuku, { permission: false, provider: false });
});

test("values with unexpected text or types are not kept", () => {
  const manifest = el("manifest", { "@package": PKG }, [
    el("application", {}, [
      el("activity", { name: ".A", exported: "yes" }, [
        filter(["android.intent.action.VIEW"], [], [{ scheme: "has space" }, { scheme: "<b>x</b>" }, { scheme: "ok" }]),
      ]),
      el("receiver", { name: "bad name!" }, [filter(["x".repeat(600)])]),
    ]),
  ]);
  const facts = readManifest(parseAxml(encodeAxml(manifest)));
  const link = facts.interfaces.links[0];
  assert.deepEqual(link?.component.exported, { unread: "unexpected-value" });
  assert.deepEqual(link?.schemes, [{ unread: "unexpected-value" }, "ok"]);
  assert.deepEqual(facts.interfaces.actions[0], {
    action: { unread: "unexpected-value" },
    component: { type: "receiver", name: { unread: "unexpected-value" }, exported: null, enabled: null, permission: null },
  });
});

test("a manifest without a valid package id is refused", () => {
  assert.throws(() => readManifest(parseAxml(encodeAxml(el("manifest", { "@package": "not a package" })))), ManifestError);
  assert.throws(() => readManifest(parseAxml(encodeAxml(el("application")))), ManifestError);
});

test("malformed binary XML fails cleanly", () => {
  const good = encodeAxml(sampleManifest());
  assert.throws(() => parseAxml(good.subarray(0, good.length - 30)), AxmlError, "truncated");
  const cut = good.slice(0, good.length - 30);
  new DataView(cut.buffer).setUint32(4, cut.length, true);
  assert.throws(() => parseAxml(cut), AxmlError, "truncated, with its size made to match");
  assert.throws(() => parseAxml(new Uint8Array(4)), AxmlError);
  assert.throws(() => parseAxml(new TextEncoder().encode("<manifest package='a.b'/>")), AxmlError, "text XML");
  const badSize = good.slice();
  new DataView(badSize.buffer).setUint32(4, good.length + 100, true);
  assert.throws(() => parseAxml(badSize), AxmlError, "document longer than its bytes");
  const badIndex = good.slice();
  const pool = new DataView(badIndex.buffer, 8);
  pool.setUint32(8, 1, true);
  assert.throws(() => parseAxml(badIndex), AxmlError, "string index outside the pool");
  const hugePool = good.slice();
  new DataView(hugePool.buffer, 8).setUint32(8, 0x7fffffff, true);
  assert.throws(() => parseAxml(hugePool), AxmlError, "string count");
});

test("binary XML limits bound nesting, element count and string length", () => {
  let deep = el("leaf");
  for (let i = 0; i < 40; i++) deep = el("n", {}, [deep]);
  assert.throws(() => parseAxml(encodeAxml(deep)), /nested deeper/);
  const wide = el("manifest", {}, Array.from({ length: 50 }, () => el("x")));
  assert.throws(() => parseAxml(encodeAxml(wide), { ...limits(), maxElements: 20 }), /more than 20 elements/);
  const long = el("manifest", { "@package": PKG }, [el("uses-permission", { name: "p".repeat(5000) })]);
  const root = parseAxml(encodeAxml(long));
  assert.deepEqual(root.children[0]?.attributes[0]?.value, { type: "string", value: null });
  assert.throws(() => parseAxml(new Uint8Array(5 * 1024 * 1024)), /document of/);
});

test("strings are decoded once per offset, and the document's decoded total is bounded", () => {
  const long = utf16Data(4000, 4000, 0x41);
  const sameString = pooledAxml(Array.from({ length: 4000 }, () => 0), long, false);
  const root = parseAxml(sameString, { ...limits(), maxDecodedChars: 10_000 });
  assert.equal(root.children.length, 20);
  assert.deepEqual(root.children[0]?.attributes[0]?.value, { type: "string", value: "A".repeat(4000) });

  const overlapping = pooledAxml(
    Array.from({ length: 4000 }, (_, i) => i * 2),
    utf16Data(3000, 8000, 3000),
    false,
  );
  assert.throws(() => parseAxml(overlapping, { ...limits(), maxDecodedChars: 100_000 }), /decoded/);
  assert.throws(() => parseAxml(overlapping), /decoded/, "the default bound holds too");
});

test("a UTF-8 string is bounded by its bytes as well as its stated characters", () => {
  const data = Uint8Array.from([1, 0x80 | (5000 >> 8), 5000 & 0xff, ...new Uint8Array(5000).fill(0x41), 0]);
  const root = parseAxml(pooledAxml([0], data, true));
  assert.deepEqual(root.children[0]?.attributes[0]?.value, { type: "string", value: null });
});

function limits(): AxmlLimits {
  return { ...AXML_LIMITS };
}

test("the zip directory and one entry are read by range, and nothing else", async () => {
  const bytes = sampleZip();
  const source = memory(bytes);
  const directory = await readDirectory(source);
  assert.deepEqual(
    directory.entries.map((e) => new TextDecoder().decode(e.nameBytes)),
    ["classes.dex", "AndroidManifest.xml", "resources.arsc"],
  );
  const entry = findEntry(directory, "AndroidManifest.xml");
  const manifest = await readEntry(source, directory, entry);
  assert.deepEqual(new Uint8Array(manifest), encodeAxml(sampleManifest()));
  assert.equal(source.reads.length, 2, "the tail held the directory; the entry took one read");
});

test("a directory before the tail costs one more read; a large local extra field one more", async () => {
  const padded = sampleZip(undefined, [{ name: "assets/big.bin", data: new Uint8Array(100_000), method: 0 }]);
  const names = Array.from({ length: 2000 }, (_, i) => ({ name: `res/${"d".repeat(30)}${i}.xml`, data: new Uint8Array([i & 0xff]), method: 0 as const }));
  const bigDirectory = buildZip([{ name: "AndroidManifest.xml", data: encodeAxml(sampleManifest()), localExtra: 2000 }, ...names]);
  const source = memory(bigDirectory);
  const directory = await readDirectory(source);
  assert.equal(directory.entries.length, 2001);
  await readEntry(source, directory, findEntry(directory, "AndroidManifest.xml"));
  assert.equal(source.reads.length, 4);
  assert.equal((await readDirectory(memory(padded))).entries.length, 4);
});

test("the end of the file is read small first, and widened only for a long comment", async () => {
  const big = { name: "assets/big.bin", data: new Uint8Array(200_000).fill(9), method: 0 as const };
  const plain = memory(sampleZip(undefined, [big]));
  await readDirectory(plain);
  assert.deepEqual(plain.reads.map(([, length]) => length), [4096]);
  const commented = buildZip([{ name: "AndroidManifest.xml", data: encodeAxml(sampleManifest()) }, big], { comment: 10_000 });
  const source = memory(commented);
  const directory = await readDirectory(source);
  assert.equal(directory.entries.length, 2);
  assert.deepEqual(
    source.reads.map(([, length]) => length),
    [4096, 22 + 0xffff - 4096],
  );
  await readEntry(source, directory, findEntry(directory, "AndroidManifest.xml"));
});

test("the central directory must end where its end record starts, and only its stated size is read", async () => {
  const zip = buildZip([{ name: "AndroidManifest.xml", data: encodeAxml(sampleManifest()) }]);
  const eocd = zip.length - 22;
  const gap = new Uint8Array(zip.length + 100_000);
  gap.set(zip.subarray(0, eocd));
  gap.set(zip.subarray(eocd), eocd + 100_000);
  const source = memory(gap);
  await assert.rejects(readDirectory(source), (error: unknown) => error instanceof ZipError && /does not end at its end record/.test(error.message));
  assert.ok(source.reads.every(([, length]) => length <= 22 + 0xffff), "nothing past the tail and the stated directory is read");
});

test("a read larger than what is left of the byte budget is refused before it is sent", async () => {
  const server = rangeServer({ [FDROID]: sampleZip(undefined, [{ name: "assets/big.bin", data: new Uint8Array(20_000), method: 0 }]) });
  const limits = { ...HTTP_LIMITS, maxBytes: 1000 };
  const source = await openPackage(FDROID, { fetch: server.fetch, limits });
  await assert.rejects(source.read(0, 5000), (error: unknown) => error instanceof HttpReadError && /byte budget/.test(error.message));
  assert.equal(server.requests.length, 1, "only the probe was sent");
});

test("truncated, oversized and malformed zips fail cleanly", async () => {
  const manifest = encodeAxml(sampleManifest());
  const fails = async (bytes: Uint8Array, pattern: RegExp, name = "AndroidManifest.xml"): Promise<void> => {
    await assert.rejects(async () => {
      const source = memory(bytes);
      const directory = await readDirectory(source);
      await readEntry(source, directory, findEntry(directory, name));
    }, (error: unknown) => error instanceof ZipError && pattern.test(error.message));
  };
  const good = sampleZip();
  await fails(good.subarray(0, good.length - 10), /no end of central directory/);
  await fails(good.subarray(0, 10), /too small/);
  await fails(buildZip([{ name: "AndroidManifest.xml", data: manifest }], { eocd: { count: 0xffff } }), /zip64/);
  await fails(buildZip([{ name: "AndroidManifest.xml", data: manifest }], { eocd: { disk: 1 } }), /split/);
  await fails(buildZip([{ name: "AndroidManifest.xml", data: manifest }], { eocd: { directoryOffset: 0x7fffff00 } }), /does not end at its end record/);
  await fails(buildZip([{ name: "AndroidManifest.xml", data: manifest }], { eocd: { directorySize: 9 * 1024 * 1024 } }), /central directory of/);
  await fails(buildZip([{ name: "AndroidManifest.xml", data: manifest }], { eocd: { count: 3 } }), /truncated/);
  await fails(buildZip([{ name: "classes.dex", data: manifest }]), /no AndroidManifest.xml/);
  await fails(
    buildZip([
      { name: "AndroidManifest.xml", data: manifest },
      { name: "AndroidManifest.xml", data: manifest },
    ]),
    /2 entries named/,
  );
  await fails(buildZip([{ name: "AndroidManifest.xml", data: manifest, central: { flags: 1 } }]), /encrypted/);
  await fails(buildZip([{ name: "AndroidManifest.xml", data: manifest, central: { method: 12 } }]), /compression method 12/);
  await fails(buildZip([{ name: "AndroidManifest.xml", data: manifest, central: { crc32: 1 } }]), /CRC-32/);
  await fails(buildZip([{ name: "AndroidManifest.xml", data: manifest, central: { size: 10 } }]), /not the 10 stated/);
  await fails(buildZip([{ name: "AndroidManifest.xml", data: manifest, central: { size: 5 * 1024 * 1024 } }]), /bytes uncompressed/);
  await fails(buildZip([{ name: "AndroidManifest.xml", data: manifest, central: { compressedSize: 3 * 1024 * 1024 } }]), /bytes compressed/);
  await fails(buildZip([{ name: "AndroidManifest.xml", data: manifest, central: { offset: 40 } }]), /bad local header|runs into/);
  const bomb = new Uint8Array(64 * 1024 * 1024);
  await fails(buildZip([{ name: "AndroidManifest.xml", data: bomb, central: { size: 1000 } }]), /does not inflate/);
});

test("an end record is the one whose comment ends at the end of the file, not a lookalike inside the comment", async () => {
  const fake = new Uint8Array(22);
  new DataView(fake.buffer).setUint32(0, 0x06054b50, true);
  const comment = Uint8Array.from([...fake, ...new Uint8Array(40).fill(0x20)]);
  const bytes = buildZip([{ name: "AndroidManifest.xml", data: encodeAxml(sampleManifest()) }], { comment });
  const source = memory(bytes);
  const directory = await readDirectory(source);
  assert.deepEqual(new Uint8Array(await readEntry(source, directory, findEntry(directory, "AndroidManifest.xml"))), encodeAxml(sampleManifest()));
});

test("the manifest is found by the bytes of its name; other names are not decoded, and the local header must name the same entry", async () => {
  const manifest = encodeAxml(sampleManifest());
  const latin1 = buildZip([
    { name: "", rawName: Uint8Array.from([0x72, 0x65, 0x73, 0x2f, 0xe9, 0x2e, 0x70, 0x6e, 0x67]), data: new Uint8Array(3) },
    { name: "AndroidManifest.xml", data: manifest },
  ]);
  const source = memory(latin1);
  const directory = await readDirectory(source);
  assert.deepEqual(new Uint8Array(await readEntry(source, directory, findEntry(directory, "AndroidManifest.xml"))), manifest);
  const swapped = memory(buildZip([{ name: "AndroidManifest.xml", localName: "AndroidManifest.xmm", data: manifest }]));
  const swappedDirectory = await readDirectory(swapped);
  await assert.rejects(readEntry(swapped, swappedDirectory, findEntry(swappedDirectory, "AndroidManifest.xml")), /names another entry/);
});

test("only F-Droid and GitHub release addresses are accepted", () => {
  assert.equal(packageHost(FDROID)?.host, "fdroid");
  assert.equal(packageHost(GITHUB)?.host, "github");
  for (const address of [
    "https://apt.izzysoft.de/fdroid/repo/org.example.tiles_7.apk",
    "http://f-droid.org/repo/org.example.tiles_7.apk",
    "https://f-droid.org:8443/repo/org.example.tiles_7.apk",
    Object.assign(new URL(FDROID), { username: "someone" }).href,
    "https://f-droid.org/repo/../index-v2.json",
    "https://f-droid.org.example.com/repo/a.apk",
    "https://github.com/example/tiles/archive/main.zip",
    "https://objects.githubusercontent.com/x/tiles.apk",
    "https://f-droid.org/repo/org.example.tiles_7.apk?x=1",
    "not a url",
  ]) {
    assert.equal(packageHost(address), null, address);
  }
});

test("a package is read end to end by explicit ranges", async () => {
  const bytes = sampleZip(undefined, [{ name: "lib/arm64-v8a/libx.so", data: new Uint8Array(300_000).fill(3), method: 0 }]);
  const server = rangeServer({ [GITHUB_ASSET]: bytes }, { redirects: { [GITHUB]: GITHUB_ASSET } });
  const reading = await readPackage(GITHUB, {
    fetch: server.fetch,
    sha256: "AB".repeat(32),
    now: () => new Date("2026-11-23T10:00:00Z"),
  });
  assert.equal(reading.evidence, "statically-discovered");
  assert.deepEqual(reading.source, { host: "github", url: GITHUB });
  assert.deepEqual(reading.file, { name: "tiles-1.0.apk", sizeBytes: bytes.length, sha256: "ab".repeat(32) });
  assert.equal(reading.readAt, "2026-11-23T10:00:00.000Z");
  assert.equal(reading.package, PKG);
  assert.equal(reading.manifest.sizeBytes, encodeAxml(sampleManifest()).length);
  assert.match(reading.manifest.sha256, /^[0-9a-f]{64}$/);
  assert.equal(reading.interfaces.tiles.length, 1);
  assert.ok(server.requests.every((r) => /^bytes=\d+-\d+$/.test(r.range ?? "")), "no suffix ranges");
  assert.equal(reading.transfer.requests, server.requests.length);
  assert.equal(server.requests.length, 4, "probe and its redirect, tail, manifest");
  assert.ok(reading.transfer.bytes < bytes.length);
  assert.equal(server.requests.filter((r) => r.url === GITHUB).length, 1, "the redirect is followed once and its target reused");
});

test("addresses, hashes and servers that are not as expected stop a reading", async () => {
  const bytes = sampleZip();
  const stage = async (address: string, options: Parameters<typeof readPackage>[1], expected: PackageReadError["stage"], pattern: RegExp) => {
    await assert.rejects(readPackage(address, options), (error: unknown) => {
      return error instanceof PackageReadError && error.stage === expected && pattern.test(error.message);
    });
  };
  const neverCalled = rangeServer({});
  await stage("https://apt.izzysoft.de/fdroid/repo/org.example.tiles_7.apk", { fetch: neverCalled.fetch }, "address", /not an allowed/);
  assert.equal(neverCalled.requests.length, 0);
  await stage(FDROID, { fetch: neverCalled.fetch, sha256: "xyz" }, "address", /sha256/);
  await stage(FDROID, { fetch: rangeServer({ [FDROID]: bytes }, { ignoreRange: true }).fetch }, "http", /HTTP 200/);
  await stage(FDROID, { fetch: rangeServer({ [FDROID]: bytes }, { extraBytes: 5 }).fetch }, "http", /more than the/);
  await stage(FDROID, { fetch: rangeServer({}).fetch }, "http", /HTTP 404/);
  await stage(
    GITHUB,
    { fetch: rangeServer({ "https://evil.example/x.apk": bytes }, { redirects: { [GITHUB]: "https://evil.example/x.apk" } }).fetch },
    "http",
    /not allowed: evil.example/,
  );
  await stage(FDROID, { fetch: rangeServer({ [FDROID]: new Uint8Array(100) }).fetch }, "http", /start like a zip/);
  await stage(FDROID, { fetch: rangeServer({ [FDROID]: sampleZip(new Uint8Array(64)) }).fetch }, "manifest", /not a binary XML/);
});

test("every failure of a reading, even an unforeseen one, is a PackageReadError", async () => {
  const badLocation = (async () => new Response(null, { status: 302, headers: { location: "https://[bad" } })) as typeof fetch;
  await assert.rejects(readPackage(FDROID, { fetch: badLocation }), (error: unknown) => {
    return error instanceof PackageReadError && error.stage === "http" && /location/.test(error.message);
  });
  const strange = (async () => ({ status: 206, headers: { get: () => { throw new Error("boom"); } }, body: null })) as unknown as typeof fetch;
  await assert.rejects(readPackage(FDROID, { fetch: strange }), (error: unknown) => error instanceof PackageReadError && error.stage === "unexpected");
});

test("an address must already be in the form the URL parser gives it, and is not echoed", async () => {
  const server = rangeServer({});
  for (const address of ["https://f-droid.org/repo/org.example.tiles_7\t.apk", "https://f-droid.org/repo/org.example.\ntiles_7.apk", "HTTPS://F-DROID.ORG/repo/org.example.tiles_7.apk"]) {
    assert.equal(packageHost(address), null, JSON.stringify(address));
    await assert.rejects(readPackage(address, { fetch: server.fetch }), (error: unknown) => {
      return error instanceof PackageReadError && error.stage === "address" && !error.message.includes("tiles_7");
    });
  }
  assert.equal(server.requests.length, 0);
});

/** A fetch that answers request `n` (from 0) with `answer(n, range)`. */
function scripted(answer: (n: number, range: string, signal: AbortSignal | undefined) => Response): typeof fetch {
  let n = 0;
  return (async (_input: string | URL | Request, init?: RequestInit) => {
    const range = new Headers(init?.headers).get("range") ?? "";
    return answer(n++, range, init?.signal ?? undefined);
  }) as typeof fetch;
}

function ranged(bytes: Uint8Array, range: string, total = bytes.length, headers: Record<string, string> = {}): Response {
  const [, from, to] = /^bytes=(\d+)-(\d+)$/.exec(range) ?? [];
  const start = Number(from);
  const end = Number(to);
  return new Response(bytes.slice(start, end + 1), { status: 206, headers: { "content-range": `bytes ${start}-${end}/${total}`, ...headers } });
}

test("redirects lead only to an allowed host of the same rule, over https, without user info or port", async () => {
  const bytes = sampleZip();
  const asset = "https://release-assets.githubusercontent.com/x/tiles-1.0.apk";
  const cases: [string, string][] = [
    [GITHUB, "http://release-assets.githubusercontent.com/x/tiles-1.0.apk"],
    [GITHUB, Object.assign(new URL(asset), { username: "someone" }).href],
    [GITHUB, "https://release-assets.githubusercontent.com:8443/x/tiles-1.0.apk"],
    [FDROID, asset],
  ];
  for (const [from, to] of cases) {
    const server = rangeServer({ [to]: bytes }, { redirects: { [from]: to } });
    await assert.rejects(openPackage(from, { fetch: server.fetch }), /redirect to a host that is not allowed/, to);
    assert.equal(server.requests.length, 1, `${to} was not requested`);
  }
});

test("a server that changes the file size, encodes the body, or stalls mid-body is refused", async () => {
  const bytes = sampleZip();
  const grows = scripted((n, range) => ranged(bytes, range, n === 0 ? bytes.length : bytes.length + 1));
  const source = await openPackage(FDROID, { fetch: grows });
  await assert.rejects(source.read(0, 10), /another range/);

  const gzip = scripted((_n, range) => ranged(bytes, range, bytes.length, { "content-encoding": "gzip" }));
  await assert.rejects(openPackage(FDROID, { fetch: gzip }), /gzip-encoded/);

  const stalls = scripted((n, range, signal) => {
    if (n === 0) return ranged(bytes, range);
    const body = new ReadableStream<Uint8Array>({
      start(controller) {
        controller.enqueue(bytes.slice(0, 5));
        signal?.addEventListener("abort", () => controller.error(signal.reason));
      },
    });
    return new Response(body, { status: 206, headers: { "content-range": `bytes 0-99/${bytes.length}` } });
  });
  const slow = await openPackage(FDROID, { fetch: stalls, limits: { ...HTTP_LIMITS, requestTimeoutMs: 50 } });
  await assert.rejects(slow.read(0, 100), /interrupted/);
});

test("header values reach an error message bounded and cleaned", async () => {
  const bytes = sampleZip();
  const odd = `gzip\u0007\u00ff${"x".repeat(500)}`;
  const encoded = scripted((_n, range) => ranged(bytes, range, bytes.length, { "content-encoding": odd }));
  await assert.rejects(openPackage(FDROID, { fetch: encoded }), (error: unknown) => {
    const message = error instanceof Error ? error.message : "";
    return /encoded/.test(message) && message.length < 200 && /^[\x20-\x7e]*$/.test(message);
  });
  const rangeText = `bytes 0-3/${"9".repeat(400)}\u0007`;
  const badRange = scripted(() => new Response(bytes.slice(0, 4), { status: 206, headers: { "content-range": rangeText } }));
  await assert.rejects(openPackage(FDROID, { fetch: badRange }), (error: unknown) => {
    const message = error instanceof Error ? error.message : "";
    return message.length < 200 && /^[\x20-\x7e]*$/.test(message);
  });
});

test("time limits and the request budget end a reading", async () => {
  const limits = { requestTimeoutMs: 50, totalTimeoutMs: 1000, maxRequests: 10, maxBytes: 1 << 20, maxRedirects: 3, maxFileBytes: 1 << 30 };
  await assert.rejects(
    openPackage(FDROID, { fetch: rangeServer({}, { hang: true }).fetch, limits }),
    (error: unknown) => error instanceof HttpReadError && /request failed/.test(error.message),
  );
  const loop = rangeServer({}, { redirects: { [FDROID]: FDROID } });
  await assert.rejects(openPackage(FDROID, { fetch: loop.fetch, limits }), /more than 3 redirects/);
  assert.equal(loop.requests.length, 4);
  const bytes = sampleZip();
  await assert.rejects(
    readPackage(FDROID, { fetch: rangeServer({ [FDROID]: bytes }).fetch, limits: { ...limits, maxRequests: 2 } }),
    /more than 2 requests/,
  );
  await assert.rejects(
    readPackage(FDROID, { fetch: rangeServer({ [FDROID]: bytes }).fetch, limits: { ...limits, maxBytes: 1000 } }),
    /byte budget/,
  );
  await assert.rejects(
    readPackage(FDROID, { fetch: rangeServer({ [FDROID]: bytes }).fetch, limits: { ...limits, maxFileBytes: 1000 } }),
    /file of \d+ bytes/,
  );
});

test("a list of more than 256 interfaces, or of more than 256 values in one, refuses the manifest", () => {
  const many = (n: number, prefix: string) => Array.from({ length: n }, (_, i) => `${prefix}.${i}`);
  const actions = el("manifest", { "@package": PKG }, [
    el("application", {}, [el("receiver", { name: ".R", exported: true }, [filter(many(257, "org.example.A"))])]),
  ]);
  assert.throws(() => readManifest(parseAxml(encodeAxml(actions))), (error: unknown) => error instanceof ManifestError && /more than 256/.test(error.message));
  const hosts = el("manifest", { "@package": PKG }, [
    el("application", {}, [
      el("activity", { name: ".L", exported: true }, [
        filter(["android.intent.action.VIEW"], [], [{ scheme: "https" }, ...many(257, "h").map((host) => ({ host: `${host}.example.org` }))]),
      ]),
    ]),
  ]);
  assert.throws(() => readManifest(parseAxml(encodeAxml(hosts))), /more than 256/);
  const schemes = (n: number) => el("manifest", { "@package": PKG }, [
    el("application", {}, [el("activity", { name: ".T", exported: true }, [filter(["android.intent.action.PROCESS_TEXT"], [], many(n, "s").map((scheme) => ({ scheme })))])]),
  ]);
  assert.throws(() => readManifest(parseAxml(encodeAxml(schemes(257)))), /more than 256 schemes/);
  assert.equal(readManifest(parseAxml(encodeAxml(schemes(256)))).surfaces.textActions[0]?.schemes.length, 256);
  const fits = el("manifest", { "@package": PKG }, [
    el("application", {}, [el("receiver", { name: ".R", exported: true }, [filter(many(256, "org.example.A"))])]),
  ]);
  assert.equal(readManifest(parseAxml(encodeAxml(fits))).interfaces.actions.length, 256);
});

test("a reading over 256 KB as JSON is refused as a manifest failure", async () => {
  const long = (i: number) => `org.example.${"a".repeat(480)}.N${i}`;
  const components = Array.from({ length: 200 }, (_, i) =>
    el("receiver", { name: `.C${"b".repeat(400)}${i}`, exported: true, permission: `org.example.${"p".repeat(480)}` }, [filter([long(i)])]),
  );
  const manifest = encodeAxml(el("manifest", { "@package": PKG }, [el("application", {}, components)]));
  const server = rangeServer({ [FDROID]: buildZip([{ name: "AndroidManifest.xml", data: manifest }]) });
  await assert.rejects(readPackage(FDROID, { fetch: server.fetch }), (error: unknown) => {
    return error instanceof PackageReadError && error.stage === "manifest" && /over 262144 bytes/.test(error.message);
  });
});

const MAIN = "android.intent.action.MAIN";
const FILE = { ref: 0x7f150001 };

/** An application's facts, read from a manifest with these elements in it. */
function declaring(inApplication: FakeElement[], inManifest: FakeElement[] = []): ReturnType<typeof readManifest> {
  return readManifest(parseAxml(encodeAxml(el("manifest", { "@package": PKG }, [...inManifest, el("application", {}, inApplication)]))));
}

const named = (list: { name: unknown }[]): unknown[] => list.map((component) => String(component.name).replace(`${PKG}.`, ""));

test("the places an app shows on a phone are read where Android looks for them", () => {
  const { surfaces } = declaring([
    el("meta-data", { name: "com.google.android.gms.car.application", resource: FILE }),
    el("receiver", { name: ".Widget", exported: false }, [filter(["android.appwidget.action.APPWIDGET_UPDATE"]), el("meta-data", { name: "android.appwidget.provider", resource: FILE })]),
    el("activity", { name: ".Main" }, [filter([MAIN], ["android.intent.category.LAUNCHER"]), el("meta-data", { name: "android.app.shortcuts", resource: FILE })]),
    el("activity-alias", { name: ".Home" }, [filter([MAIN], ["android.intent.category.HOME", "android.intent.category.DEFAULT"])]),
    el("activity", { name: ".Tv" }, [filter([MAIN], ["android.intent.category.LEANBACK_LAUNCHER"])]),
    el("activity", { name: ".Look" }, [filter(["android.intent.action.PROCESS_TEXT"], [], [{ mimeType: "text/plain" }])]),
    el("service", { name: ".Sky" }, [filter(["android.service.wallpaper.WallpaperService"])]),
    el("service", { name: ".Ime", enabled: { ref: 0x7f050001 } }, [filter(["android.view.InputMethod"])]),
    el("service", { name: ".Fill" }, [filter(["android.service.autofill.AutofillService"])]),
  ]);
  assert.deepEqual(
    Object.fromEntries(Object.entries(surfaces).map(([name, list]) => [name, Array.isArray(list) ? named(list.map((one) => ("component" in one ? one.component : one))) : list])),
    { widgets: ["Widget"], shortcuts: ["Main"], home: ["Home"], wallpapers: ["Sky"], keyboards: ["Ime"], autofill: ["Fill"], textActions: ["Look"], television: ["Tv"], car: true },
  );
  assert.deepEqual([surfaces.textActions[0]?.mimeTypes, surfaces.textActions[0]?.schemes], [["text/plain"], []]);
  assert.equal(surfaces.widgets[0]?.exported, false);
  assert.deepEqual(surfaces.keyboards[0]?.enabled, { unread: "resource-reference", ref: "0x7f050001" });
});

test("whether the application itself is enabled is read as declared", () => {
  const of = (attributes: Parameters<typeof el>[1]): unknown => readManifest(parseAxml(encodeAxml(el("manifest", { "@package": PKG }, [el("application", attributes, [])])))).applicationEnabled;
  assert.deepEqual([of({}), of({ enabled: true }), of({ enabled: false })], [null, true, false]);
  assert.deepEqual(of({ enabled: { ref: 0x7f050001 } }), { unread: "resource-reference", ref: "0x7f050001" });
  assert.equal(readManifest(parseAxml(encodeAxml(el("manifest", { "@package": PKG })))).applicationEnabled, null);
});

test("a share target keeps the schemes and the DEFAULT category of its own filter", () => {
  const { interfaces } = declaring([
    el("activity", { name: ".Share" }, [
      filter(["android.intent.action.SEND"], ["android.intent.category.DEFAULT"], [{ mimeType: "image/*" }]),
      filter(["android.intent.action.SEND", "android.intent.action.VIEW"], [], [{ scheme: "content", mimeType: "image/*" }]),
    ]),
  ]);
  assert.deepEqual(interfaces.shareTargets.map((target) => [target.schemes, target.byDefault]), [[[], true], [["content"], false]]);
});

test("a declaration in the wrong place, of the wrong kind or without its file is not read as a place", () => {
  const { surfaces } = declaring(
    [
      el("receiver", { name: ".NoFile" }, [filter(["android.appwidget.action.APPWIDGET_UPDATE"]), el("meta-data", { name: "android.appwidget.provider", value: "x" })]),
      el("receiver", { name: ".NoAction" }, [el("meta-data", { name: "android.appwidget.provider", resource: FILE })]),
      el("receiver", { name: ".Unmapped" }, [filter(["android.appwidget.action.APPWIDGET_UPDATE"]), el("meta-data", { "!name": "android.appwidget.provider", resource: FILE })]),
      el("activity", { name: ".WidgetActivity" }, [filter(["android.appwidget.action.APPWIDGET_UPDATE"]), el("meta-data", { name: "android.appwidget.provider", resource: FILE })]),
      el("activity", { name: ".NotLauncher" }, [el("meta-data", { name: "android.app.shortcuts", resource: FILE })]),
      el("activity", { name: ".Split" }, [filter([MAIN]), filter(["android.intent.action.VIEW"], ["android.intent.category.HOME", "android.intent.category.LEANBACK_LAUNCHER"])]),
      el("activity", { name: ".Ime" }, [filter(["android.view.InputMethod"])]),
      el("service", { name: ".Text" }, [filter(["android.intent.action.PROCESS_TEXT"])]),
      el("activity", { name: ".Car" }, [el("meta-data", { name: "com.google.android.gms.car.application", resource: FILE })]),
    ],
    [el("service", { name: ".Outside" }, [filter(["android.view.InputMethod"])]), el("meta-data", { name: "com.google.android.gms.car.application", resource: FILE })],
  );
  assert.deepEqual(surfaces, { widgets: [], shortcuts: [], home: [], wallpapers: [], keyboards: [], autofill: [], textActions: [], television: [], car: false });
});

test("permissions are read from both elements with their last API level, once each, and never guessed", () => {
  const { permissions } = declaring(
    [el("uses-permission", { name: "android.permission.INSIDE_APPLICATION" })],
    [
      el("uses-permission", { name: "android.permission.INTERNET" }),
      el("uses-permission", { name: "android.permission.INTERNET" }),
      el("uses-permission", { name: "android.permission.CAMERA", maxSdkVersion: 28 }),
      el("uses-permission-sdk-23", { name: "android.permission.CAMERA" }),
      el("uses-permission", { name: { ref: 0x7f140001 } }),
      el("uses-permission", { name: "android.permission.VIBRATE", maxSdkVersion: "18" }),
      el("uses-permission", { "!name": "android.permission.UNMAPPED" }),
      el("uses-permission", {}),
      el("permission", { name: "org.example.tiles.OWN" }),
    ],
  );
  assert.deepEqual(permissions, [
    { name: "android.permission.INTERNET", maxSdkVersion: null },
    { name: "android.permission.CAMERA", maxSdkVersion: 28 },
    { name: { unread: "resource-reference", ref: "0x7f140001" }, maxSdkVersion: null },
    { name: "android.permission.VIBRATE", maxSdkVersion: { unread: "unexpected-value" } },
    { name: "android.permission.CAMERA", maxSdkVersion: null },
  ]);
  const many = Array.from({ length: 1025 }, (_, i) => el("uses-permission", { name: `org.other.P${i}` }));
  assert.throws(() => declaring([], many), /more than 1024 permissions/);
});
