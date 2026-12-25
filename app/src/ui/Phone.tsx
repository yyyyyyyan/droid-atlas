/**
 * A drawn phone whose places are pressed: the quick settings, a rule in the
 * notifications, the home screen, the permission dialog, the share sheet and
 * the keyboard (ARCHITECTURE.md § The drawn phone), and beside it a
 * television and a car's screen. The apps in it are the ones the list holds,
 * so it changes with every choice.
 *
 * Each closed place is one surface in one tone: its sign, its name (`NAMES`),
 * how many apps it holds, two of them and an arrow. An app stands in one place
 * while there are others to show (`shownOnce`).
 *
 * To assistive technology the places are a list of buttons, named by place
 * and count; the drawing inside each is hidden. One choice, no internet, is a
 * button of its own in the closed permission dialog. A pressed place opens at full
 * size inside the phone, as its panel, sheet or dialog would, with its
 * choices as toggle buttons and apps as links to their details. It has no
 * address and is no history entry: the platform's close request, its close
 * control or a press outside puts it away.
 */

import { Fragment, type ComponentChildren } from "preact";
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from "preact/hooks";
import { PLACE_LABELS, type AbilityId } from "../catalog/abilities.ts";
import { toggleFilter, type Query } from "../catalog/filters.ts";
import type { Entry } from "../catalog/model.ts";
import { having, phonePlaces, shownOnce, type PhoneChoice, type PhonePlace, type Shelf } from "../catalog/phone.ts";
import { plural } from "../lib/format.ts";
import { PRODUCT_NAME } from "../product.ts";
import type { PlaceId } from "../../../schema/abilities.ts";
import { useServices } from "../services.ts";
import { AppIcon } from "./AppIcon.tsx";
import { Icon, type IconName } from "./Icon.tsx";
import { AppLink } from "./Link.tsx";
import { placeStyle } from "./place.ts";
import type { CloseWatcherLike } from "./Sheet.tsx";
import { ShowList, showList } from "./ShowList.tsx";
import { Tip } from "./Tip.tsx";

const GLYPHS: Readonly<Record<AbilityId, IconName>> = {
  tile: "switch", widget: "widget", shortcuts: "hold", home: "home", wallpaper: "wallpaper",
  photo: "photo", text: "text", video: "video", sound: "sound", document: "document",
  keyboard: "keyboard", selection: "selection", passwords: "password", tasker: "alarm", tv: "tv", car: "car",
  "no-internet": "web", "no-location": "place", "no-camera": "camera", "no-microphone": "microphone", "no-contacts": "person", "no-permissions": "shield",
};

/** What is shared, under its picture in the share sheet, and what a permission is for, beside its button. Assistive technology is given the whole choice. */
const SHORT: Partial<Record<AbilityId, string>> = {
  photo: "Photo", text: "Text", video: "Video", sound: "Sound", document: "PDF",
  "no-location": "Location", "no-camera": "Camera", "no-microphone": "Microphone", "no-contacts": "Contacts",
};

/** What a closed place is called in the drawing, and its sign there. The button over it has the longer name a choice is read under. */
const NAMES: Readonly<Record<Exclude<PlaceId, "tv-and-car">, readonly [string, IconName]>> = {
  "quick-settings": ["Quick settings", "switch"], automation: ["Automation", "alarm"], "home-screen": ["Home screen", "home"],
  permissions: ["Permissions", "shield"], "share-sheet": ["Share", "share"], typing: ["Keyboard", "keyboard"],
};

/** A closed place's name and, under it, how many of the list's apps show there. */
function Label({ text, count }: { text: string; count: number }) {
  return <span class="ph-label"><span>{text}</span><small>{count === 0 ? "No apps" : plural(count, "app")}</small></span>;
}

/** The most apps a closed place shows, on the phone and beside it. */
const ROOM = 2;
const ROOM_BESIDE = 3;

const KEYS = ["qwertyuiop", "asdfghjkl", "zxcvbnm"];
const PHONE_TONE = "system";

const opens = (place: PhonePlace): boolean => place.count > 0 || place.on.length > 0;

interface Drawn {
  place: PhonePlace;
  /** The apps of the place with one of its abilities. */
  with(id: AbilityId): Entry[];
  /** The apps that stand in the closed place, or, on the television and in the car, for that ability. */
  shown(id: string): readonly Entry[];
}

/** What was chosen in a place: a check mark and the choices' pictures. */
function Chosen({ ids }: { ids: readonly AbilityId[] }) {
  return <span class="ph-on"><Icon name="check" size={18} />{ids.map((id) => <Icon key={id} name={GLYPHS[id]} size={18} />)}</span>;
}

/** An app's icon with its region's tone, which the placeholder for a missing one takes. */
function Placed({ entry, size }: { entry: Entry; size: number }) {
  return <span class="place" style={placeStyle(entry.app.region)}><AppIcon entry={entry} size={size} /></span>;
}

/** A few apps of a closed place, or what was chosen there. */
function Within({ apps, on }: { apps: readonly Entry[]; on: readonly AbilityId[] }) {
  if (on.length > 0) return <Chosen ids={on} />;
  return <span class="ph-apps">{apps.map((entry) => <Placed key={entry.app.id} entry={entry} size={40} />)}</span>;
}

/** The one choice that is made on the closed phone itself, as the answer in the permission dialog. */
const DIRECT = "no-internet";

function Keys() {
  return (
    <span class="ph-keys">
      {KEYS.map((row, at) => (
        <span key={row}>
          {at === 2 && <i class="is-side"><Icon name="shift" size={18} /></i>}
          {[...row].map((key) => <i key={key}>{key}</i>)}
          {at === 2 && <i class="is-side"><Icon name="erase" size={18} /></i>}
        </span>
      ))}
    </span>
  );
}

/** A keyboard's last row, around its space bar. */
function LastKeys({ children }: { children: ComponentChildren }) {
  return <span class="ph-bottom"><i aria-hidden="true">?123</i>{children}<i aria-hidden="true"><Icon name="enter" size={18} /></i></span>;
}

/* ---------- The places closed ---------- */

/** A place on the phone: its sign, its name, its apps. */
function Surface({ drawn: { place, shown } }: { drawn: Drawn }) {
  if (place.id === "tv-and-car") return null;
  const [name, sign] = NAMES[place.id];
  return (
    <span class="ph-line">
      <Icon name={sign} size={20} />
      <Label text={name} count={place.count} />
      <Within apps={shown(place.id)} on={place.on.filter((id) => id !== DIRECT)} />
      {opens(place) && <Icon name="next" size={18} />}
    </span>
  );
}

function Beside({ drawn: { place, shown, with: holding } }: { drawn: Drawn }) {
  return <>{(["tv", "car"] as const).map((id) => {
    const on = place.on.filter((one) => one === id);
    return (
      <span key={id} class={`ph-${id}${holding(id).length === 0 && on.length === 0 ? " is-none" : ""}`}>
        <span class="ph-glass"><Within apps={shown(id)} on={on} /></span>
        {id === "car" && <svg viewBox="0 0 200 106"><path d="M0 32h200" /><path d="M6 53a50 50 0 1 0 100 0a50 50 0 1 0 -100 0zM41 53a15 15 0 1 0 30 0a15 15 0 1 0 -30 0zM7 50h34M71 50h34M56 68v35" /></svg>}
        <span class="ph-line"><Label text={id === "tv" ? "TV" : "Car"} count={holding(id).length} />{opens(place) && <Icon name="next" size={16} />}</span>
      </span>
    );
  })}</>;
}

function Closed({ drawn, onOpen, choose }: { drawn: Drawn; onOpen(id: PlaceId): void; choose: Choose }) {
  const { place } = drawn;
  const direct = place.choices.find((choice) => choice.id === DIRECT);
  const Picture = place.id === "tv-and-car" ? Beside : Surface;
  return (
    <li class={`ph-at is-${place.id}${opens(place) ? "" : " is-none"}`}>
      <button type="button" data-place={place.id} aria-label={`${PLACE_LABELS[place.id]}, ${plural(place.count, "app")}`} disabled={!opens(place)} onClick={() => onOpen(place.id)} />
      <span class="ph-draw" aria-hidden="true"><Picture drawn={drawn} /></span>
      {direct && <Choice choice={direct} choose={choose} kind="direct"><span class="ph-tick">{direct.on && <Icon name="check" size={16} />}</span><span>{direct.label}</span></Choice>}
    </li>
  );
}

/* ---------- A place open ---------- */

/** The narrowest a name is set in, in px; a place too narrow for its columns has one fewer. */
const NARROWEST = 54;

/** A name with the places inside its words where it may break: "App" "Manager". */
function Name({ text }: { text: string }) {
  return <span class="ph-name" dir="auto">{(text.match(/.+?(?:\p{Ll}(?=\p{Lu})|$)/gu) ?? [text]).map((part, at) => <Fragment key={at}>{at > 0 && <wbr />}{part}</Fragment>)}</span>;
}

/**
 * As many of the apps as the room left in the place holds, in whole rows.
 * Where that is not all of them the last cell says so. It leads to the list
 * (`onAll`) where the list holds just these apps, or does once the place's
 * own choice is made.
 */
function Fill({ apps, columns, row, size, kind, total = apps.length, onAll }: { apps: readonly Entry[]; columns: number; row: number; size: number; kind: string; total?: number; onAll?: (() => void) | undefined }) {
  const ref = useRef<HTMLUListElement>(null);
  const [{ rows, cols }, setCells] = useState({ rows: 0, cols: columns });
  useLayoutEffect(() => {
    const list = ref.current;
    if (!list) return undefined;
    const read = (): void => {
      const next = { rows: kind === "widget" ? 1 : Math.floor((list.clientHeight + 6) / (row + 6)), cols: columns > 2 && list.clientWidth / columns < NARROWEST ? columns - 1 : columns };
      setCells((now) => (now.rows === next.rows && now.cols === next.cols ? now : next));
    };
    read();
    const observer = new ResizeObserver(read);
    observer.observe(list);
    return () => observer.disconnect();
  }, [row, columns, kind]);
  const cells = rows * cols;
  const shown = apps.length > cells && kind !== "widget" ? apps.slice(0, Math.max(0, cells - 1)) : apps.slice(0, cells);
  return (
    <ul class={`ph-fill is-${kind}`} ref={ref} aria-label="Apps" style={{ "--cols": String(cols), "--row": `${row}px` }}>
      {shown.map((entry) => (
        <li key={entry.app.id} data-app={entry.app.id}>
          <AppLink appId={entry.app.id} class="ph-app"><Placed entry={entry} size={size} /><Name text={entry.app.name} /></AppLink>
        </li>
      ))}
      {cells > 0 && shown.length < apps.length && kind !== "widget" && (
        <li>
          {onAll
            ? <button type="button" class="ph-app ph-all" onClick={onAll}><span class="ph-all-sign"><Icon name="next" size={20} /></span><span class="ph-name">All {plural(total, "app")}</span></button>
            : <span class="ph-app ph-all"><span class="ph-name">{(apps.length - shown.length).toLocaleString("en")} more</span></span>}
        </li>
      )}
    </ul>
  );
}

type Choose = (id: AbilityId) => void;

function Choice({ choice, choose, kind, children }: { choice: PhoneChoice; choose: Choose; kind: string; children?: ComponentChildren }) {
  const short = SHORT[choice.id];
  /* Not `disabled`: the choice just taken back can be one that now holds nothing, and it keeps the focus. */
  const idle = !choice.on && choice.count === 0;
  return (
    <button type="button" class={`ph-choice is-${kind}`} aria-pressed={choice.on} aria-disabled={idle} onClick={() => !idle && choose(choice.id)}>
      {children ?? (
        <>
          <Icon name={choice.on ? "check" : GLYPHS[choice.id]} size={22} />
          {short ? <span><span aria-hidden="true">{short}</span><span class="sr">{choice.label}</span></span> : <span>{choice.label}</span>}
        </>
      )}{" "}
      <span class="ph-n">{choice.count.toLocaleString("en")}</span>
    </button>
  );
}

interface OpenProps extends Drawn {
  choose: Choose;
  /** The place's name and the control that puts it away. */
  head: ComponentChildren;
  /** Leads to the list, with a choice made first where it is given; undefined where the list would hold other apps than the place. */
  all?: (() => void) | undefined;
  allOf(id: AbilityId): () => void;
}

function choiceOf(place: PhonePlace, id: AbilityId): PhoneChoice {
  const found = place.choices.find((choice) => choice.id === id);
  if (!found) throw new Error(`${id} is not in ${place.id}`);
  return found;
}

const OPEN: Readonly<Record<PlaceId, (props: OpenProps) => ComponentChildren>> = {
  "quick-settings": ({ place, choose, head, all }) => (
    <>
      {head}
      {place.choices.map((choice) => <Choice key={choice.id} choice={choice} choose={choose} kind="tile" />)}
      <Fill apps={place.apps} columns={2} row={56} size={30} kind="tiles" onAll={all} />
    </>
  ),
  automation: ({ place, choose, head, all }) => (
    <>
      {head}
      <div class="ph-note">
        <p class="ph-time" aria-hidden="true"><Icon name="alarm" size={30} />7:00<Icon name="next" size={24} /></p>
        {place.choices.map((choice) => <Choice key={choice.id} choice={choice} choose={choose} kind="row" />)}
      </div>
      <Fill apps={place.apps} columns={2} row={56} size={30} kind="tiles" onAll={all} />
    </>
  ),
  "home-screen": (drawn) => (
    <>
      {drawn.head}
      {drawn.with("widget").length > 0 && <Fill apps={drawn.with("widget").slice(0, 1)} columns={1} row={104} size={56} kind="widget" />}
      <Fill apps={drawn.place.apps.filter((entry) => entry !== drawn.with("widget")[0])} columns={4} row={84} size={46} kind="grid" total={drawn.place.count} onAll={drawn.all} />
      <div class="ph-menu">
        {drawn.place.choices.map((choice) => <Choice key={choice.id} choice={choice} choose={drawn.choose} kind="row" />)}
      </div>
    </>
  ),
  permissions: ({ place, choose, head, all }) => (
    <>
      {head}
      <Fill apps={place.apps} columns={4} row={84} size={46} kind="grid" onAll={all} />
      <div class="ph-dialog">
        {place.choices.slice(1, 5).map((choice) => (
          <div class="ph-ask" key={choice.id}>
            <Icon name={GLYPHS[choice.id]} size={24} />
            <span aria-hidden="true">{SHORT[choice.id]}</span>
            <Choice choice={choice} choose={choose} kind="deny">{choice.on && <Icon name="check" size={18} />}<span>Don’t allow<span class="sr"> {SHORT[choice.id]?.toLowerCase()}</span></span></Choice>
          </div>
        ))}
      </div>
      <div class="ph-menu">
        <Choice choice={choiceOf(place, "no-internet")} choose={choose} kind="row" />
        <Choice choice={choiceOf(place, "no-permissions")} choose={choose} kind="row" />
      </div>
    </>
  ),
  "share-sheet": ({ place, choose, head, all }) => (
    <>
      <i class="ph-handle" />
      {head}
      <div class="ph-things">{place.choices.map((choice) => <Choice key={choice.id} choice={choice} choose={choose} kind="thing" />)}</div>
      <Fill apps={place.apps} columns={4} row={92} size={50} kind="grid" onAll={all} />
    </>
  ),
  typing: ({ place, choose, head, all }) => (
    <>
      {head}
      <Choice choice={choiceOf(place, "selection")} choose={choose} kind="toolbar" />
      <p class="ph-field" aria-hidden="true"><span><mark>{PRODUCT_NAME}</mark></span></p>
      <Fill apps={place.apps} columns={4} row={84} size={46} kind="grid" onAll={all} />
      <div class="ph-board">
        <Choice choice={choiceOf(place, "passwords")} choose={choose} kind="suggest" />
        <div aria-hidden="true"><Keys /></div>
        <LastKeys>
          <Choice choice={choiceOf(place, "keyboard")} choose={choose} kind="space">{choiceOf(place, "keyboard").on && <Icon name="check" size={18} />}<span>{choiceOf(place, "keyboard").label}</span></Choice>
        </LastKeys>
      </div>
    </>
  ),
  "tv-and-car": (drawn) => (
    <>
      {drawn.head}
      <div class="ph-tv"><div class="ph-glass"><Fill apps={drawn.with("tv")} columns={3} row={58} size={30} kind="banners" onAll={drawn.allOf("tv")} /></div></div>
      <Choice choice={choiceOf(drawn.place, "tv")} choose={drawn.choose} kind="row" />
      <div class="ph-car"><div class="ph-glass"><Fill apps={drawn.with("car")} columns={4} row={82} size={44} kind="grid is-round" onAll={drawn.allOf("car")} /></div></div>
      <Choice choice={choiceOf(drawn.place, "car")} choose={drawn.choose} kind="row" />
    </>
  ),
};

/**
 * Closes the open place on the platform's close request (Android Back,
 * Escape) and on a press outside it. Where Back needs an entry to land on,
 * the router lends one.
 */
function useClosing(close: () => void): void {
  const { router } = useServices();
  const latest = useRef(close);
  latest.current = close;
  useEffect(() => {
    const shut = (): void => latest.current();
    const Watcher = (globalThis as { CloseWatcher?: new () => CloseWatcherLike }).CloseWatcher;
    const watcher = Watcher ? new Watcher() : null;
    if (watcher) watcher.onclose = shut;
    const release = router.holdBack(shut);
    const onKey = (event: KeyboardEvent): void => {
      const over = document.querySelector("dialog[open]") ?? (document.activeElement?.closest(".ph-open") ? null : document.querySelector(".sheet.is-panel"));
      if (!watcher && event.key === "Escape" && !over) shut();
    };
    const onPress = (event: MouseEvent): void => {
      const target = event.target;
      if (target instanceof Element && target.isConnected && !target.closest(".ph-open, dialog, .sheet")) {
        /* Before the press reaches what it is for, so that a dialog it opens finds this entry on its way out. */
        release();
        shut();
      }
    };
    document.addEventListener("keydown", onKey);
    document.addEventListener("click", onPress, true);
    return () => {
      document.removeEventListener("keydown", onKey);
      document.removeEventListener("click", onPress, true);
      watcher?.destroy();
      release();
    };
  }, []);
}

function Open({ drawn, choose, onClose }: { drawn: Drawn; choose: Choose; onClose(): void }) {
  const { place } = drawn;
  const ref = useRef<HTMLElement>(null);
  useClosing(onClose);
  useLayoutEffect(() => {
    const panel = ref.current;
    const stage = panel?.closest(".stage");
    panel?.focus({ preventScroll: true });
    return () => {
      const active = document.activeElement;
      if (active === null || active === document.body || panel?.contains(active)) {
        requestAnimationFrame(() => {
          /* What was pressed to close the place may have taken the focus on by now. */
          if (document.activeElement && document.activeElement !== document.body) return;
          const button = stage?.querySelector<HTMLElement>(`[data-place="${place.id}"]`);
          button?.focus({ preventScroll: true });
          if (stage && document.activeElement !== button) document.getElementById("main")?.focus({ preventScroll: true });
        });
      }
    };
  }, []);
  const allOf = (id?: AbilityId) => (): void => {
    if (id && !place.on.includes(id)) choose(id);
    showList();
    onClose();
  };
  const head = (
    <header class="ph-head">
      <h2 id="ph-title">{PLACE_LABELS[place.id]}</h2>
      <button type="button" class="icon-btn" aria-label="Close" onClick={onClose}><Icon name="close" /><Tip text="Close" keys="Esc" at="end" /></button>
    </header>
  );
  return (
    <section class={`ph-open is-${place.id}`} aria-labelledby="ph-title" tabIndex={-1} ref={ref}>
      {OPEN[place.id]({ ...drawn, choose, head, allOf, all: place.on.length > 0 ? allOf() : place.choices.length === 1 ? allOf(place.choices[0]?.id) : undefined })}
    </section>
  );
}

export function Phone({ scope, query, apply }: { scope: readonly Entry[]; query: Query; apply(next: Query): void }) {
  const { vocabulary } = useServices();
  const [openId, setOpenId] = useState<PlaceId | null>(null);
  const places = useMemo(
    () => {
      const found = phonePlaces(vocabulary, scope, query);
      const shelves = found.flatMap(({ id, apps }): Shelf[] => (id === "tv-and-car"
        ? (["tv", "car"] as const).map((one) => ({ id: one, apps: having(vocabulary, apps, one), room: ROOM_BESIDE }))
        : [{ id, apps, room: id === "permissions" ? 0 : ROOM }]));
      const shown = shownOnce(shelves);
      return found.map((place): Drawn => ({ place, with: (id) => having(vocabulary, place.apps, id), shown: (id) => shown.get(id) ?? [] }));
    },
    [vocabulary, scope, query],
  );
  const open = places.find(({ place }) => place.id === openId);
  const onTheScreen = open && openId !== "tv-and-car";
  const choose: Choose = (id) => apply(toggleFilter(vocabulary, query, id));
  const panel = open && <Open key={openId} drawn={open} choose={choose} onClose={() => setOpenId(null)} />;
  const closed = (beside: boolean): ComponentChildren => places.filter(({ place }) => (place.id === "tv-and-car") === beside)
    .map((drawn) => <Closed key={drawn.place.id} drawn={drawn} onOpen={setOpenId} choose={choose} />);
  return (
    <div class="stage place" style={placeStyle(PHONE_TONE)}>
      <div class="ph">
        <ul class="ph-screen" aria-label="Places on a phone" inert={open !== undefined}>{closed(false)}</ul>
        <i class="ph-lens" />
        {onTheScreen && panel}
      </div>
      <ul class="ph-beside" aria-label="Places beside it" inert={openId === "tv-and-car"}>{closed(true)}</ul>
      {!onTheScreen && panel}
      <ShowList count={places.find(({ place }) => place.on.length > 0)?.place.count} />
    </div>
  );
}

/** The drawn phone, very small, beside the question that leads to it. */
export function PhoneMark() {
  return (
    <svg class="ph-mark" viewBox="0 0 22 40" width="22" height="40" aria-hidden="true">
      <rect x="1" y="1" width="20" height="38" rx="4.5" />
      <path d="M1 12h20M5 7.5h4M13 7.5h4M4 29h14M4 33.5h14M7 18h3v3H7zM13 18h2M13 21h2" />
    </svg>
  );
}
