/**
 * A drawn phone whose places are pressed: the quick settings, a rule in the
 * notifications, the home screen, the permission dialog, the share sheet and
 * the keyboard, each drawn in Android's own proportions (ARCHITECTURE.md
 * § The drawn phone), and beside it a television and a car's screen. The apps
 * in it are the ones the list holds, so it changes with every choice.
 *
 * Each closed place says its name, once: `NAMES`. An app stands in one of
 * them while there are others to show (`shownOnce`).
 *
 * To assistive technology the places are a list of buttons, named by place
 * and count; the drawing inside each is hidden. A pressed place opens at full
 * size inside the phone, as its panel, sheet or dialog would, with its
 * choices as toggle buttons and apps as links to their details. It has no
 * address and is no history entry: the platform's close request, its close
 * control or a press outside puts it away.
 */

import { Fragment, type ComponentChildren } from "preact";
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from "preact/hooks";
import { choiceLabel, PLACE_LABELS, type AbilityId } from "../catalog/abilities.ts";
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

/** What a closed place is called in the drawing. The button over it has the longer name a choice is read under. */
const NAMES: Readonly<Record<Exclude<PlaceId, "tv-and-car" | "permissions">, string>> = {
  "quick-settings": "Quick settings", automation: "Automation", "home-screen": "Home screen", "share-sheet": "Share", typing: "Keyboard",
};

const NO_APPS = "No apps";

/** A closed place's name, with how many apps it holds and the sign that it opens, unless it holds nothing. */
function Label({ text, opens, count = 0 }: { text: string; opens: boolean; count?: number }) {
  return <span class="ph-label"><span>{text}</span>{count > 0 && <span class="ph-count">{count.toLocaleString("en")}</span>}{opens && <Icon name="next" size={14} />}</span>;
}

const opens = (place: PhonePlace): boolean => place.count > 0 || place.on.length > 0;

/** The most apps each closed place has room for. */
const ROOM: Readonly<Record<string, number>> = { "quick-settings": 4, automation: 3, "home-screen": 4, "share-sheet": 4, tv: 3, car: 3 };

const KEYS = ["qwertyuiop", "asdfghjkl", "zxcvbnm"];
const PHONE_TONE = "system";

interface Drawn {
  place: PhonePlace;
  /** The apps of the place with one of its abilities. */
  with(id: AbilityId): Entry[];
  /** The apps that stand in the closed place, or, on the television and in the car, for that ability. */
  shown(id: string): readonly Entry[];
}

/** The pictures of a place's choices that are in force. */
function Pictures({ ids }: { ids: readonly AbilityId[] }) {
  return <>{ids.map((id) => <Icon key={id} name={GLYPHS[id]} size={20} />)}</>;
}

/** Those pictures behind a check mark. */
function Chosen({ ids }: { ids: readonly AbilityId[] }) {
  return <span class="ph-on"><Icon name="check" size={18} /><Pictures ids={ids} /></span>;
}

/** An app's icon with its region's tone, which the placeholder for a missing one takes. */
function Placed({ entry, size }: { entry: Entry; size: number }) {
  return <span class="place" style={placeStyle(entry.app.region)}><AppIcon entry={entry} size={size} /></span>;
}

/** Apps in a closed place, or the words that there are none. */
function Icons({ apps, count = apps.length, size = 40 }: { apps: readonly Entry[]; count?: number; size?: number }) {
  if (apps.length === 0) return <span class="ph-none">{NO_APPS}</span>;
  return <>{apps.slice(0, count).map((entry) => (
    <span key={entry.app.id}><Placed entry={entry} size={size} /></span>
  ))}</>;
}

/** What the closed permission dialog shows as its two answers: what was chosen, more than two of them as a number, else two examples. */
function answers(ids: readonly AbilityId[]): { text: string; on: boolean }[] {
  const chosen = ids.map((id) => ({ text: choiceLabel(id), on: true }));
  if (chosen.length > 2) return [...chosen.slice(0, 1), { text: `${chosen.length - 1} more`, on: true }];
  return [...chosen, ...(["no-internet", "no-camera"] as const).filter((id) => !ids.includes(id)).map((id) => ({ text: choiceLabel(id), on: false }))].slice(0, 2);
}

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
  return <span class="ph-bottom"><i aria-hidden="true">?123</i><i class="ph-dot" aria-hidden="true">,</i>{children}<i class="ph-dot" aria-hidden="true">.</i><i aria-hidden="true"><Icon name="enter" size={18} /></i></span>;
}

/** The phone's own clock and signs, at its top edge. */
function StatusBar() {
  return <span class="ph-status" aria-hidden="true"><b>9:30</b><i class="ph-lens" /><svg viewBox="0 0 48 14" width="48" height="14"><path d="M8 13L.5 4.7a11 11 0 0 1 15 0zM18 13L29 2v11zM33 3.5h10A1.5 1.5 0 0 1 44.5 5v5a1.5 1.5 0 0 1-1.5 1.5H33A1.5 1.5 0 0 1 31.5 10V5A1.5 1.5 0 0 1 33 3.5zM45.5 6H47v3h-1.5z" /></svg></span>;
}

function Slider() {
  return <span class="ph-slider" aria-hidden="true"><span><Icon name="sun" size={20} /></span></span>;
}

/* ---------- The places closed: each a picture of itself, with what was chosen in it ---------- */

const CLOSED: Readonly<Record<PlaceId, (drawn: Drawn) => ComponentChildren>> = {
  "quick-settings": ({ place, shown }) => (
    <>
      <StatusBar />
      <Label text={NAMES["quick-settings"]} count={place.count} opens={opens(place)} />
      <Slider />
      <span class="ph-tiles">
        {place.on.length > 0 && <span class="ph-tile is-on"><Chosen ids={place.on} /></span>}
        <Icons apps={shown(place.id)} count={place.on.length > 0 ? 2 : 4} />
      </span>
    </>
  ),
  automation: ({ place, shown }) => (
    <span class={`ph-rule${place.on.length > 0 ? " is-on" : ""}`}>
      <span class="ph-when">
        <Label text={NAMES.automation} count={place.count} opens={opens(place)} />
        {place.on.length > 0 ? <Chosen ids={place.on} /> : <span class="ph-hour"><Icon name="alarm" size={20} />7:00</span>}
      </span>
      <Icon name="next" size={18} />
      <Icons apps={shown(place.id)} size={32} />
    </span>
  ),
  "home-screen": ({ place, shown }) => (
    <>
      <Label text={NAMES["home-screen"]} count={place.count} opens={opens(place)} />
      <span class={`ph-widget${place.on.length > 0 ? " is-on" : ""}`}>
        {place.on.length > 0
          ? <Chosen ids={place.on} />
          : <svg viewBox="0 0 100 100"><path d="M50 14v9M50 77v9M14 50h9M77 50h9" /><path class="ph-hands" d="M50 50L35 46M50 50v21" /></svg>}
      </span>
      <span class="ph-four"><Icons apps={shown(place.id)} /></span>
    </>
  ),
  permissions: ({ place }) => (
    <span class="ph-dialog">
      <span class="ph-asked"><Icon name="shield" size={24} /></span>
      <span class="ph-about"><Label text={place.count === 0 ? `Permissions · ${NO_APPS}` : "Permissions"} count={place.count} opens={opens(place)} /></span>
      {answers(place.on).map(({ text, on }) => <span key={text} class={`ph-answer${on ? " is-on" : ""}`}>{on && <Icon name="check" size={18} />}{text}</span>)}
    </span>
  ),
  "share-sheet": ({ place, shown }) => (
    <>
      <i class="ph-handle" />
      <span class="ph-share-title"><Icon name="share" size={18} /><Label text={NAMES["share-sheet"]} count={place.count} opens={opens(place)} />{place.on.length > 0 && <Chosen ids={place.on} />}</span>
      <span class="ph-row"><Icons apps={shown(place.id)} /></span>
    </>
  ),
  typing: ({ place }) => (
    <>
      <Keys />
      <LastKeys>
        <span class={`ph-space${place.on.length > 0 ? " is-on" : ""}`}>{place.on.length > 0 ? <>{place.on.length < 3 && NAMES.typing}<Chosen ids={place.on} /></> : place.count === 0 ? `${NAMES.typing} · ${NO_APPS}` : <Label text={NAMES.typing} count={place.count} opens />}</span>
      </LastKeys>
    </>
  ),
  "tv-and-car": ({ place, shown, with: holding }) => {
    const glass = (id: "tv" | "car"): ComponentChildren => <span class="ph-glass">{place.on.includes(id) ? <Chosen ids={[id]} /> : <Icons apps={shown(id)} size={40} />}</span>;
    const quiet = (id: "tv" | "car"): string => (shown(id).length === 0 && !place.on.includes(id) ? " is-none" : "");
    return (
      <>
        <span class={`ph-tv${quiet("tv")}`}>{glass("tv")}<Label text="TV" count={holding("tv").length} opens={opens(place)} /></span>
        <span class={`ph-car${quiet("car")}`}>
          {glass("car")}
          <svg viewBox="0 0 200 106"><path d="M0 32h200" /><path d="M6 53a50 50 0 1 0 100 0a50 50 0 1 0 -100 0zM41 53a15 15 0 1 0 30 0a15 15 0 1 0 -30 0zM7 50h34M71 50h34M56 68v35" /></svg>
          <Label text="Car" count={holding("car").length} opens={opens(place)} />
        </span>
      </>
    );
  },
};

function Closed({ drawn, onOpen }: { drawn: Drawn; onOpen(id: PlaceId): void }) {
  const { place } = drawn;
  return (
    <li class={`ph-at is-${place.id}`}>
      <button type="button" data-place={place.id} aria-label={`${PLACE_LABELS[place.id]}, ${plural(place.count, "app")}`} disabled={place.count === 0 && place.on.length === 0} onClick={() => onOpen(place.id)} />
      <span class={`ph-draw${place.count === 0 && place.on.length === 0 && place.id !== "tv-and-car" ? " is-none" : ""}`} aria-hidden="true">{CLOSED[place.id](drawn)}</span>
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
      <Slider />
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
      {place.id !== "share-sheet" && place.id !== "tv-and-car" && <StatusBar />}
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
        ? (["tv", "car"] as const).map((one) => ({ id: one, apps: having(vocabulary, apps, one), room: ROOM[one] ?? 0 }))
        : [{ id, apps, room: ROOM[id] ?? 0 }]));
      const shown = shownOnce(shelves);
      return found.map((place): Drawn => ({ place, with: (id) => having(vocabulary, place.apps, id), shown: (id) => shown.get(id) ?? [] }));
    },
    [vocabulary, scope, query],
  );
  const open = places.find(({ place }) => place.id === openId);
  const onTheScreen = open && openId !== "tv-and-car";
  const panel = open && <Open key={openId} drawn={open} choose={(id) => apply(toggleFilter(vocabulary, query, id))} onClose={() => setOpenId(null)} />;
  const closed = (beside: boolean): ComponentChildren => places.filter(({ place }) => (place.id === "tv-and-car") === beside)
    .map((drawn) => <Closed key={drawn.place.id} drawn={drawn} onOpen={setOpenId} />);
  return (
    <div class="stage place" style={placeStyle(PHONE_TONE)}>
      <div class="ph">
        <ul class="ph-screen" aria-label="Places on a phone" inert={open !== undefined}>{closed(false)}</ul>
        {onTheScreen && panel}
        <i class="ph-pill" aria-hidden="true" />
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
