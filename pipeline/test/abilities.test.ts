import assert from "node:assert/strict";
import { test } from "node:test";
import { ABILITIES, askedUntil, permissionAnswers, permissionsFrom, PLACES, proofOf, surfaceAnswers, typesMeet, type AbilityId, type Answer } from "../../schema/abilities.ts";
import type { CurrentReading, DeclaredComponent, PackageInterfaces, PackageSurfaces, RequestedPermission } from "../../schema/package-reading.ts";
import { earlierReading, reading } from "./readings.ts";

const LEVEL = 37;
const part = (more: Partial<DeclaredComponent> = {}): DeclaredComponent => ({ type: "activity", name: "org.example.C", exported: true, enabled: null, permission: null, ...more });
const REF = { unread: "resource-reference", ref: "0x7f050001" } as const;

function answer(id: Exclude<AbilityId, `no-${string}`>, interfaces: Partial<PackageInterfaces>, surfaces: Partial<PackageSurfaces> = {}): Answer {
  return surfaceAnswers(reading({ interfaces, surfaces }))[id];
}

test("every ability has a place, every place an ability, and every id is a filter token of its own", () => {
  assert.deepEqual([...new Set(ABILITIES.map(({ place }) => place))], [...PLACES]);
  assert.equal(new Set(ABILITIES.map(({ id }) => id)).size, ABILITIES.length);
  for (const { id } of ABILITIES) assert.match(id, /^[a-z]+(-[a-z]+)*$/);
});

/** What makes each ability a yes, given the component that carries it. */
const CARRIERS: Record<string, { started: "by the system" | "by another app"; make(component: DeclaredComponent): Partial<CurrentReading> }> = {
  tile: { started: "by the system", make: (c) => ({ interfaces: { ...EMPTY.interfaces, tiles: [c] } }) },
  widget: { started: "by the system", make: (c) => ({ surfaces: { ...EMPTY.surfaces, widgets: [c] } }) },
  shortcuts: { started: "by the system", make: (c) => ({ surfaces: { ...EMPTY.surfaces, shortcuts: [c] } }) },
  home: { started: "by the system", make: (c) => ({ surfaces: { ...EMPTY.surfaces, home: [c] } }) },
  wallpaper: { started: "by the system", make: (c) => ({ surfaces: { ...EMPTY.surfaces, wallpapers: [c] } }) },
  keyboard: { started: "by the system", make: (c) => ({ surfaces: { ...EMPTY.surfaces, keyboards: [c] } }) },
  passwords: { started: "by the system", make: (c) => ({ surfaces: { ...EMPTY.surfaces, autofill: [c] } }) },
  tv: { started: "by the system", make: (c) => ({ surfaces: { ...EMPTY.surfaces, television: [c] } }) },
  selection: { started: "by another app", make: (c) => ({ surfaces: { ...EMPTY.surfaces, textActions: [{ component: c, mimeTypes: ["text/plain"], schemes: [] }] } }) },
  tasker: { started: "by another app", make: (c) => ({ interfaces: { ...EMPTY.interfaces, taskerPlugin: [{ role: "action-edit", component: c }] } }) },
  photo: { started: "by another app", make: (c) => ({ interfaces: { ...EMPTY.interfaces, shareTargets: [{ component: c, single: true, multiple: false, mimeTypes: ["image/*"], schemes: [], byDefault: true }] } }) },
};
const EMPTY = reading();

for (const [id, { started, make }] of Object.entries(CARRIERS)) {
  test(`${id}: declared is yes, absent no, disabled or unread unknown; started ${started}`, () => {
    const of = (component: DeclaredComponent): Answer => surfaceAnswers({ ...EMPTY, ...make(component) })[id as "tile"];
    assert.equal(surfaceAnswers(EMPTY)[id as "tile"], "no");
    assert.equal(of(part()), "yes");
    assert.equal(of(part({ exported: null, enabled: true })), "yes");
    assert.equal(of(part({ enabled: false })), "unknown");
    assert.equal(of(part({ enabled: REF })), "unknown");
    assert.equal(of(part({ exported: false })), started === "by another app" ? "no" : "yes");
    assert.equal(of(part({ exported: REF })), started === "by another app" ? "unknown" : "yes");
    assert.equal(of(part({ exported: false, enabled: false })), started === "by another app" ? "no" : "unknown");
  });
}

test("one enabled component is enough beside a disabled one", () => {
  assert.equal(answer("tile", { tiles: [part({ enabled: false }), part()] }), "yes");
});

test("car follows from the application's own entry", () => {
  assert.equal(answer("car", {}, { car: true }), "yes");
  assert.equal(answer("car", {}), "no");
});

test("a content type matches with a wildcard on either side and nowhere else", () => {
  for (const [declared, asked] of [["image/*", "image/*"], ["image/png", "image/*"], ["*/*", "application/pdf"], ["application/*", "application/pdf"], ["text/plain", "text/plain"], ["*/*", "image/*"]] as const) {
    assert.equal(typesMeet(declared, asked), true, `${declared} takes ${asked}`);
  }
  for (const [declared, asked] of [["text/markdown", "text/plain"], ["image/png", "video/*"], ["application/json", "application/pdf"], ["*", "image/*"], ["image", "image/*"], ["*/pdf", "application/pdf"], ["Text/plain", "text/plain"]] as const) {
    assert.equal(typesMeet(declared, asked), false, `${declared} does not take ${asked}`);
  }
});

test("a share target answers by the types it names: none is no, one that was not read unknown", () => {
  const share = (mimeTypes: CurrentReading["interfaces"]["shareTargets"][number]["mimeTypes"], more: Partial<DeclaredComponent> = {}) => ({ component: part(more), single: true, multiple: true, mimeTypes, schemes: [], byDefault: true });
  assert.equal(answer("photo", { shareTargets: [share([])] }), "no");
  assert.equal(answer("photo", { shareTargets: [share(["text/plain"])] }), "no");
  assert.equal(answer("photo", { shareTargets: [share([REF])] }), "unknown");
  assert.equal(answer("photo", { shareTargets: [share([REF, "image/jpeg"])] }), "yes");
  assert.equal(answer("photo", { shareTargets: [share(["image/jpeg"], { exported: false }), share(["text/plain"])] }), "no");
  assert.equal(answer("document", { shareTargets: [share(["*/*"], { enabled: false })] }), "unknown");
});

test("a filter Android would not offer for one shared item is no", () => {
  const target = { component: part(), single: true, multiple: false, mimeTypes: ["image/*"], schemes: [], byDefault: true };
  assert.equal(answer("photo", { shareTargets: [target] }), "yes");
  assert.equal(answer("photo", { shareTargets: [{ ...target, schemes: ["content"] }] }), "no", "shared content has no address, so a scheme never matches");
  assert.equal(answer("photo", { shareTargets: [{ ...target, byDefault: false }] }), "no");
  assert.equal(answer("photo", { shareTargets: [{ ...target, single: false, multiple: true }] }), "no", "several at once only");
  const action = { component: part(), mimeTypes: ["text/plain"], schemes: [] };
  assert.equal(answer("selection", {}, { textActions: [action] }), "yes");
  assert.equal(answer("selection", {}, { textActions: [{ ...action, mimeTypes: ["image/*"] }] }), "no");
  assert.equal(answer("selection", {}, { textActions: [{ ...action, mimeTypes: [] }] }), "no");
});

test("the earlier format cannot say yes to sharing: a target that may count is unknown, none for the type is no", () => {
  const before = (mimeTypes: string[], more: Partial<PackageInterfaces["shareTargets"][number]> = {}) => ({ component: part(), single: true, multiple: false, mimeTypes, ...more });
  const of = (...shareTargets: PackageInterfaces["shareTargets"]) => earlierReading({ interfaces: { shareTargets } });
  const answers = surfaceAnswers(of(before(["image/*"])));
  assert.deepEqual([answers.photo, answers.text, answers.video, answers.sound, answers.document], ["unknown", "no", "no", "no", "no"]);
  assert.equal(surfaceAnswers(of(before(["*/*"]))).document, "unknown");
  assert.equal(surfaceAnswers(of(before(["image/*"], { single: false, multiple: true }))).photo, "no");
  assert.equal(surfaceAnswers(of(before(["image/*"], { component: part({ exported: false }) }))).photo, "no");
  assert.equal(proofOf(of(before(["image/*"]))).types, undefined, "no content type is quoted for it");
});

test("nothing read is unknown, and the earlier format answers only what it holds", () => {
  assert.ok(Object.values(surfaceAnswers(null)).every((one) => one === "unknown"));
  const answers = surfaceAnswers(earlierReading({ interfaces: { tiles: [part()] } }));
  const known = Object.entries(answers).filter(([, one]) => one !== "unknown").map(([id]) => id);
  assert.deepEqual(known, ["tile", "photo", "text", "video", "sound", "document", "tasker"]);
  assert.equal(answers.tile, "yes");
  assert.equal(answers.photo, "no");
});

const list = (...permissions: (string | [RequestedPermission["name"], RequestedPermission["maxSdkVersion"]])[]) => ({
  package: "org.example.app",
  complete: true,
  permissions: permissions.map((one): RequestedPermission => (typeof one === "string" ? { name: one, maxSdkVersion: null } : { name: one[0], maxSdkVersion: one[1] })),
});

test("a package that asks for nothing never asks for anything", () => {
  assert.ok(Object.values(permissionAnswers(list(), LEVEL)).every((one) => one === "yes"));
});

test("each permission answers its own ability, and any of them rules out no-permissions", () => {
  for (const [name, id] of [
    ["android.permission.INTERNET", "no-internet"],
    ["android.permission.ACCESS_COARSE_LOCATION", "no-location"],
    ["android.permission.ACCESS_BACKGROUND_LOCATION", "no-location"],
    ["android.permission.CAMERA", "no-camera"],
    ["android.permission.RECORD_AUDIO", "no-microphone"],
    ["android.permission.WRITE_CONTACTS", "no-contacts"],
    ["android.permission.GET_ACCOUNTS", "no-contacts"],
  ] as const) {
    const answers = permissionAnswers(list(name), LEVEL);
    assert.deepEqual(Object.entries(answers).filter(([, one]) => one === "no").map(([key]) => key), [id, "no-permissions"], name);
  }
});

test("a permission asked for only up to an earlier Android does not count, except against no-permissions", () => {
  const capped = permissionAnswers(list(["android.permission.CAMERA", LEVEL - 1]), LEVEL);
  assert.equal(capped["no-camera"], "yes");
  assert.equal(capped["no-permissions"], "no");
  assert.equal(permissionAnswers(list(["android.permission.CAMERA", LEVEL]), LEVEL)["no-camera"], "no");
  assert.equal(permissionAnswers(list(["android.permission.CAMERA", 22], "android.permission.CAMERA"), LEVEL)["no-camera"], "no", "asked for again without a limit");
  assert.equal(permissionAnswers(list(["android.permission.CAMERA", { unread: "unexpected-value" }]), LEVEL)["no-camera"], "unknown");
});

test("a permission still asked for on earlier versions is named with the last of them", () => {
  assert.deepEqual(askedUntil(list(["android.permission.ACCESS_FINE_LOCATION", 30], ["android.permission.ACCESS_COARSE_LOCATION", 28], "android.permission.CAMERA", ["android.permission.READ_CONTACTS", LEVEL]), LEVEL), { "no-location": 30 });
});

test("the app's own permissions never count, and another app's whose name only starts alike does", () => {
  assert.equal(permissionAnswers(list("org.example.app.DYNAMIC_RECEIVER_NOT_EXPORTED_PERMISSION"), LEVEL)["no-permissions"], "yes");
  assert.equal(permissionAnswers(list("org.example.application.READ"), LEVEL)["no-permissions"], "no");
});

test("a name that was not read, or a list that is not whole, leaves every no unproven", () => {
  for (const partial of [list([REF, null]), { ...list(), complete: false }]) {
    assert.ok(Object.values(permissionAnswers(partial, LEVEL)).every((one) => one === "unknown"));
  }
  const asked = permissionAnswers({ ...list("android.permission.INTERNET"), complete: false }, LEVEL);
  assert.deepEqual([asked["no-internet"], asked["no-camera"], asked["no-permissions"]], ["no", "unknown", "no"]);
  for (const [internet, said] of [[true, "no"], [false, "yes"]] as const) {
    const answers = permissionAnswers({ ...list(), complete: false, internet }, LEVEL);
    assert.deepEqual([answers["no-internet"], answers["no-camera"]], [said, "unknown"], "an index says so of the internet whatever names it lists");
  }
});

test("of two lists for one app, one that asks decides", () => {
  assert.equal(permissionsFrom([list(), list("android.permission.CAMERA")], LEVEL)["no-camera"], "no");
  assert.equal(permissionsFrom([list(), { ...list(), complete: false }], LEVEL)["no-camera"], "unknown");
  assert.equal(permissionsFrom([], LEVEL)["no-camera"], "unknown");
});

test("the proof counts what answers yes and names the narrowest type", () => {
  const share = (mimeTypes: string[], more: Partial<DeclaredComponent> = {}) => ({ component: part(more), single: true, multiple: false, mimeTypes, schemes: [], byDefault: true });
  assert.deepEqual(
    proofOf(reading({
      interfaces: {
        tiles: [part(), part(), part({ enabled: false })],
        taskerPlugin: [{ role: "condition-query", component: part() }, { role: "action-fire", component: part() }, { role: "action-fire", component: part() }, { role: "event-edit", component: part({ exported: false }) }],
        shareTargets: [share(["*/*"]), share(["image/*", "text/plain"]), share(["image/png"], { exported: false })],
      },
      surfaces: { widgets: [part({ enabled: false })] },
    })),
    { tiles: 2, tasker: ["action-fire", "condition-query"], types: { photo: "image/*", text: "text/plain", video: "*/*", sound: "*/*", document: "*/*" } },
  );
  assert.deepEqual(proofOf(reading()), {});
});
