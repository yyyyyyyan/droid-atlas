import assert from "node:assert/strict";
import { test } from "node:test";
import { ABILITIES, permissionAnswers, permissionListOf, permissionsFrom, PLACES, proofOf, surfaceAnswers, typesMeet, type AbilityId, type Answer } from "../../schema/abilities.ts";
import type { CurrentReading, DeclaredComponent, PackageInterfaces, PackageSurfaces, RequestedPermission } from "../../schema/package-reading.ts";
import { earlierReading, reading } from "./readings.ts";

const part = (more: Partial<DeclaredComponent> = {}): DeclaredComponent => ({ type: "activity", name: "org.example.C", exported: true, enabled: null, permission: null, ...more });
/** The permission each service of the system's must require. */
const BINDS: Partial<Record<string, string>> = { tile: "BIND_QUICK_SETTINGS_TILE", wallpaper: "BIND_WALLPAPER", keyboard: "BIND_INPUT_METHOD", passwords: "BIND_AUTOFILL_SERVICE" };
const tile = (more: Partial<DeclaredComponent> = {}): DeclaredComponent => part({ permission: `android.permission.${BINDS["tile"]}`, ...more });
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
    const bind = BINDS[id] === undefined ? {} : { permission: `android.permission.${BINDS[id]}` };
    const of = (component: DeclaredComponent): Answer => surfaceAnswers({ ...EMPTY, ...make({ ...bind, ...component, permission: component.permission ?? bind.permission ?? null }) })[id as "tile"];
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

test("a service of the system's counts only when it requires the permission that binds it", () => {
  for (const [id, permission] of Object.entries(BINDS)) {
    const of = (required: DeclaredComponent["permission"]): Answer => surfaceAnswers({ ...EMPTY, ...CARRIERS[id]?.make(part({ permission: required })) })[id as "tile"];
    assert.deepEqual([of(null), of("org.example.OTHER"), of(REF), of(`android.permission.${permission}`)], ["no", "no", "unknown", "yes"], id);
  }
  assert.equal(proofOf(reading({ interfaces: { tiles: [part(), tile()] } })).tiles, 1);
});

test("Tasker lists a plug-in by its edit screen, so one without is no", () => {
  const plugin = (...roles: ("action-edit" | "action-fire" | "condition-query")[]) => ({ taskerPlugin: roles.map((role) => ({ role, component: part() })) });
  assert.equal(answer("tasker", plugin("action-fire", "condition-query")), "no");
  assert.deepEqual(proofOf(reading({ interfaces: plugin("action-edit", "action-fire", "condition-query") })).tasker, ["action-edit"]);
});

test("an application that is disabled, or may be, answers for nothing", () => {
  const all = { interfaces: { tiles: [tile()], taskerPlugin: [{ role: "action-edit" as const, component: part() }] }, surfaces: { widgets: [part()], car: true } };
  for (const applicationEnabled of [false, REF]) {
    const off = reading({ ...all, permissions: [{ name: "android.permission.CAMERA", maxSdkVersion: null }], applicationEnabled });
    const list = permissionListOf(off) ?? assert.fail("no list");
    assert.deepEqual(new Set(Object.values({ ...surfaceAnswers(off), ...permissionAnswers(list) })), new Set(["unknown"]));
    assert.deepEqual(proofOf(off), {});
  }
  const on = surfaceAnswers(reading({ ...all, applicationEnabled: true }));
  assert.deepEqual([on.tile, on.tasker, on.widget, on.car, on.tv], ["yes", "yes", "yes", "yes", "no"]);
});

test("only an activity can be Tasker's edit screen", () => {
  const of = (type: DeclaredComponent["type"]) => ({ taskerPlugin: [{ role: "action-edit" as const, component: part({ type }) }] });
  assert.deepEqual((["activity", "activity-alias", "receiver", "service"] as const).map((type) => answer("tasker", of(type))), ["yes", "yes", "no", "no"]);
  assert.equal(proofOf(reading({ interfaces: of("receiver") })).tasker, undefined);
});

test("one enabled component is enough beside a disabled one", () => {
  assert.equal(answer("tile", { tiles: [tile({ enabled: false }), tile()] }), "yes");
});

test("car follows from the application's own entry", () => {
  assert.equal(answer("car", {}, { car: true }), "yes");
  assert.equal(answer("car", {}), "no");
});

test("a content type matches with a wildcard on either side and nowhere else", () => {
  for (const [declared, asked] of [["image/*", "image/*"], ["image/png", "image/*"], ["*/*", "application/pdf"], ["application/*", "application/pdf"], ["text/plain", "text/plain"], ["*/*", "image/*"]] as const) {
    assert.equal(typesMeet(declared, asked), true, `${declared} takes ${asked}`);
  }
  for (const [declared, asked] of [["text/markdown", "text/plain"], ["image/png", "video/*"], ["application/json", "application/pdf"], ["*", "image/*"], ["image", "image/*"], ["*/pdf", "application/pdf"], ["image/svg+xml", "image/*"], ["image/vnd.djvu", "image/*"], ["Text/plain", "text/plain"]] as const) {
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
  for (const beyond of [{ schemes: [] }, { schemes: ["content"] }, { byDefault: true }, { byDefault: false }, { schemes: [], byDefault: true }]) {
    const claimed = of(before(["image/*"], beyond));
    assert.equal(surfaceAnswers(claimed).photo, "unknown", `what the format does not hold is not believed: ${JSON.stringify(beyond)}`);
    assert.equal(proofOf(claimed).types, undefined);
  }
});

test("nothing read is unknown, and the earlier format answers only what it holds", () => {
  assert.ok(Object.values(surfaceAnswers(null)).every((one) => one === "unknown"));
  const answers = surfaceAnswers(earlierReading({ interfaces: { tiles: [tile()] } }));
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
  assert.ok(Object.values(permissionAnswers(list())).every((one) => one === "yes"));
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
    const answers = permissionAnswers(list(name));
    assert.deepEqual(Object.entries(answers).filter(([, one]) => one === "no").map(([key]) => key), [id, "no-permissions"], name);
  }
});

test("a permission asked for at any Android version is asked for, whatever limit it is declared with", () => {
  for (const cap of [null, 1, 22, 30, 1000, { unread: "unexpected-value" } as const]) {
    const answers = permissionAnswers(list(["android.permission.CAMERA", cap], ["android.permission.INTERNET", cap]));
    assert.deepEqual([answers["no-camera"], answers["no-internet"], answers["no-permissions"], answers["no-location"]], ["no", "no", "no", "yes"], JSON.stringify(cap));
  }
});

test("the app's own permissions never count, and another app's whose name only starts alike does", () => {
  assert.equal(permissionAnswers(list("org.example.app.DYNAMIC_RECEIVER_NOT_EXPORTED_PERMISSION"))["no-permissions"], "yes");
  assert.equal(permissionAnswers(list("org.example.application.READ"))["no-permissions"], "no");
});

test("a name that was not read, or a list that is not whole, leaves every no unproven", () => {
  for (const partial of [list([REF, null]), { ...list(), complete: false }]) {
    assert.ok(Object.values(permissionAnswers(partial)).every((one) => one === "unknown"));
  }
  const asked = permissionAnswers({ ...list("android.permission.INTERNET"), complete: false });
  assert.deepEqual([asked["no-internet"], asked["no-camera"], asked["no-permissions"]], ["no", "unknown", "no"]);
  for (const [internet, said] of [[true, "no"], [false, "yes"]] as const) {
    const answers = permissionAnswers({ ...list(), complete: false, internet });
    assert.deepEqual([answers["no-internet"], answers["no-camera"]], [said, "unknown"], "an index says so of the internet whatever names it lists");
  }
});

test("of two lists for one app, one that asks decides", () => {
  assert.equal(permissionsFrom([list(), list("android.permission.CAMERA")])["no-camera"], "no");
  assert.equal(permissionsFrom([list(), { ...list(), complete: false }])["no-camera"], "unknown");
  assert.equal(permissionsFrom([])["no-camera"], "unknown");
});

test("the proof counts what answers yes and names the narrowest type", () => {
  const share = (mimeTypes: string[], more: Partial<DeclaredComponent> = {}) => ({ component: part(more), single: true, multiple: false, mimeTypes, schemes: [], byDefault: true });
  assert.deepEqual(
    proofOf(reading({
      interfaces: {
        tiles: [tile(), tile(), tile({ enabled: false })],
        taskerPlugin: [{ role: "condition-edit", component: part() }, { role: "action-edit", component: part() }, { role: "action-edit", component: part() }, { role: "event-edit", component: part({ exported: false }) }],
        shareTargets: [share(["*/*"]), share(["image/*", "text/plain"]), share(["image/png"], { exported: false })],
      },
      surfaces: { widgets: [part({ enabled: false })] },
    })),
    { tiles: 2, tasker: ["action-edit", "condition-edit"], types: { photo: "image/*", text: "text/plain", video: "*/*", sound: "*/*", document: "*/*" } },
  );
  assert.deepEqual(proofOf(reading()), {});
});
