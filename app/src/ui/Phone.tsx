/**
 * A drawn phone whose places are pressed: the quick settings, a rule in the
 * notifications, the home screen, the permission dialog, the share sheet and
 * the keyboard, each drawn in Android's own proportions (ARCHITECTURE.md
 * § The drawn phone), and beside it a television and a car's screen. The apps
 * in it are the ones the list holds, so it changes with every choice.
 *
 * To assistive technology the places are a list of buttons, named by place
 * and count; the drawing inside each is hidden. A pressed place opens at full
 * size inside the phone, as its panel, sheet or dialog would, with its
 * choices as toggle buttons and apps as links to their details. It has no
 * address and is no history entry: the platform's close request, its close
 * control or a press outside puts it away.
 */

import type { ComponentChildren } from "preact";
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from "preact/hooks";
import { PLACE_LABELS, type AbilityId } from "../catalog/abilities.ts";
import { toggleFilter, type Query } from "../catalog/filters.ts";
import type { Entry } from "../catalog/model.ts";
import { having, phonePlaces, type PhoneChoice, type PhonePlace } from "../catalog/phone.ts";
import { plural } from "../lib/format.ts";
import { PRODUCT_NAME } from "../product.ts";
import type { PlaceId } from "../../../schema/abilities.ts";
import { useServices } from "../services.ts";
import { AppIcon } from "./AppIcon.tsx";
import { Icon, type IconName } from "./Icon.tsx";
import { AppLink } from "./Link.tsx";
import { placeStyle } from "./place.ts";
import type { CloseWatcherLike } from "./Sheet.tsx";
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

const KEYS = ["qwertyuiop", "asdfghjkl", "zxcvbnm"];
const PHONE_TONE = "system";

interface Drawn {
  place: PhonePlace;
  /** The apps of the place with one of its abilities. */
  with(id: AbilityId): Entry[];
}

/** The choices of a place that are in force, as pictures beside a check mark. */
function Chosen({ ids }: { ids: readonly AbilityId[] }) {
  return (
    <span class="ph-on">
      <Icon name="check" size={18} />
      {ids.map((id) => <span key={id} class={id.startsWith("no-") && id !== "no-permissions" ? "ph-no" : undefined}><Icon name={GLYPHS[id]} size={20} /></span>)}
    </span>
  );
}

/** An app's icon with its region's tone, which the placeholder for a missing one takes. */
function Placed({ entry, size }: { entry: Entry; size: number }) {
  return <span class="place" style={placeStyle(entry.app.region)}><AppIcon entry={entry} size={size} /></span>;
}

/** The first few apps of a place, or how many there are where there are none. */
function Icons({ apps, count, size = 40 }: { apps: readonly Entry[]; count: number; size?: number }) {
  if (apps.length === 0) return <b class="ph-none">0</b>;
  return <>{apps.slice(0, count).map((entry) => (
    <span key={entry.app.id}><Placed entry={entry} size={size} /></span>
  ))}</>;
}

function Keys() {
  return (
    <span class="ph-keys">
      {KEYS.map((row, at) => (
        <span key={row}>
          {at === 2 && <i class="is-side"><Icon name="up" size={18} /></i>}
          {[...row].map((key) => <i key={key}>{key}</i>)}
          {at === 2 && <i class="is-side"><Icon name="back" size={18} /></i>}
        </span>
      ))}
    </span>
  );
}

/** The phone's own clock and signs, at its top edge. */
function StatusBar() {
  return <span class="ph-status"><b>9:30</b><i class="ph-lens" /><svg viewBox="0 0 34 14" width="34" height="14"><path d="M1 13L13 1v12zM19 3.5h10a1.5 1.5 0 0 1 1.5 1.5v5a1.5 1.5 0 0 1-1.5 1.5H19A1.5 1.5 0 0 1 17.5 10V5A1.5 1.5 0 0 1 19 3.5zM31.5 6H33v3h-1.5z" /></svg></span>;
}

function Slider() {
  return <span class="ph-slider" aria-hidden="true"><span><Icon name="sun" size={20} /></span></span>;
}

/* ---------- The places closed: each a picture of itself, with what was chosen in it ---------- */

const CLOSED: Readonly<Record<PlaceId, (drawn: Drawn) => ComponentChildren>> = {
  "quick-settings": ({ place }) => (
    <>
      <StatusBar />
      <Slider />
      <span class="ph-tiles">
        {place.on.length > 0 && <span class="ph-tile is-on"><Chosen ids={place.on} /></span>}
        <Icons apps={place.apps} count={place.on.length > 0 ? 2 : 4} />
      </span>
    </>
  ),
  automation: ({ place }) => (
    <span class={`ph-rule${place.on.length > 0 ? " is-on" : ""}`}>
      {place.on.length > 0 ? <Chosen ids={place.on} /> : <Icon name="alarm" size={24} />}
      <Icon name="next" size={18} />
      <Icons apps={place.apps} count={3} size={32} />
    </span>
  ),
  "home-screen": ({ place }) => (
    <>
      <span class={`ph-widget${place.on.length > 0 ? " is-on" : ""}`}>
        {place.on.length > 0
          ? <Chosen ids={place.on} />
          : <svg viewBox="0 0 100 100"><path d="M50 14v9M50 77v9M14 50h9M77 50h9" /><path class="ph-hands" d="M50 50L34 38M50 50v23" /></svg>}
      </span>
      <span class="ph-four"><Icons apps={place.apps} count={4} /></span>
    </>
  ),
  permissions: ({ place }) => (
    <span class="ph-dialog">
      <Icon name="place" size={24} />
      <span class="ph-answer">While using the app</span>
      <span class={`ph-answer${place.on.length > 0 ? " is-on" : ""}`}>{place.on.length > 0 ? <Chosen ids={place.on} /> : "Don’t allow"}</span>
      {place.count === 0 && <b class="ph-none">0</b>}
    </span>
  ),
  "share-sheet": ({ place }) => (
    <>
      <i class="ph-handle" />
      <span class="ph-share-title">{place.on.length > 0 ? <Chosen ids={place.on} /> : <><Icon name="share" size={18} />Share</>}</span>
      <span class="ph-row"><Icons apps={place.apps} count={4} /></span>
    </>
  ),
  typing: ({ place }) => (
    <>
      <Keys />
      <span class="ph-bottom">
        <i class="is-side">?1</i>
        <span class={`ph-space${place.on.length > 0 ? " is-on" : ""}`}>{place.on.length > 0 && <Chosen ids={place.on} />}</span>
        <i>{place.count === 0 ? "0" : <Icon name="next" size={18} />}</i>
      </span>
    </>
  ),
  "tv-and-car": (drawn) => (
    <>
      <span class="ph-tv"><span class="ph-glass">{drawn.place.on.includes("tv") ? <Chosen ids={["tv"]} /> : <Icons apps={drawn.with("tv")} count={3} size={32} />}</span></span>
      <span class="ph-car">
        <span class="ph-glass">{drawn.place.on.includes("car") ? <Chosen ids={["car"]} /> : <Icons apps={drawn.with("car")} count={3} size={32} />}</span>
        <svg viewBox="0 0 120 120"><circle cx="60" cy="60" r="52" /><path d="M10 52h30l8-9h24l8 9h30M48 43v26l12 8 12-8V43M60 77v35" /></svg>
      </span>
    </>
  ),
};

function Closed({ drawn, onOpen }: { drawn: Drawn; onOpen(id: PlaceId): void }) {
  const { place } = drawn;
  return (
    <li class={`ph-at is-${place.id}`}>
      <button type="button" data-place={place.id} aria-label={`${PLACE_LABELS[place.id]}, ${plural(place.count, "app")}`} disabled={place.count === 0 && place.on.length === 0} onClick={() => onOpen(place.id)} />
      <span class="ph-draw" aria-hidden="true">{CLOSED[place.id](drawn)}</span>
    </li>
  );
}

/* ---------- A place open ---------- */

/** As many of the apps as the room left in the place holds, in whole rows. */
function Fill({ apps, columns, row, size, kind }: { apps: readonly Entry[]; columns: number; row: number; size: number; kind: string }) {
  const ref = useRef<HTMLUListElement>(null);
  const [rows, setRows] = useState(0);
  useLayoutEffect(() => {
    const list = ref.current;
    if (!list) return undefined;
    const read = (): void => setRows(Math.floor((list.clientHeight + 6) / (row + 6)));
    read();
    const observer = new ResizeObserver(read);
    observer.observe(list);
    return () => observer.disconnect();
  }, [row]);
  return (
    <ul class={`ph-fill is-${kind}`} ref={ref} aria-label="Apps" style={{ "--cols": String(columns), "--row": `${row}px` }}>
      {apps.slice(0, rows * columns).map((entry) => (
        <li key={entry.app.id}>
          <AppLink appId={entry.app.id} class="ph-app"><Placed entry={entry} size={size} /><span class={entry.app.name.includes(" ") ? "ph-name" : "ph-name is-word"} dir="auto">{entry.app.name}</span></AppLink>
        </li>
      ))}
    </ul>
  );
}

type Choose = (id: AbilityId) => void;

function Choice({ choice, choose, kind, children }: { choice: PhoneChoice; choose: Choose; kind: string; children?: ComponentChildren }) {
  const short = SHORT[choice.id];
  return (
    <button type="button" class={`ph-choice is-${kind}`} aria-pressed={choice.on} disabled={!choice.on && choice.count === 0} onClick={() => choose(choice.id)}>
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
}

function choiceOf(place: PhonePlace, id: AbilityId): PhoneChoice {
  const found = place.choices.find((choice) => choice.id === id);
  if (!found) throw new Error(`${id} is not in ${place.id}`);
  return found;
}

const OPEN: Readonly<Record<PlaceId, (props: OpenProps) => ComponentChildren>> = {
  "quick-settings": ({ place, choose, head }) => (
    <>
      {head}
      <Slider />
      {place.choices.map((choice) => <Choice key={choice.id} choice={choice} choose={choose} kind="tile" />)}
      <Fill apps={place.apps} columns={2} row={56} size={30} kind="tiles" />
    </>
  ),
  automation: ({ place, choose, head }) => (
    <>
      {head}
      <div class="ph-note">
        <p class="ph-time" aria-hidden="true"><Icon name="alarm" size={30} />7:00<Icon name="next" size={24} /></p>
        {place.choices.map((choice) => <Choice key={choice.id} choice={choice} choose={choose} kind="row" />)}
      </div>
      <Fill apps={place.apps} columns={2} row={56} size={30} kind="tiles" />
    </>
  ),
  "home-screen": (drawn) => (
    <>
      {drawn.head}
      <Fill apps={drawn.with("widget").slice(0, 1)} columns={1} row={124} size={60} kind="widget" />
      <Fill apps={drawn.place.apps.filter((entry) => entry !== drawn.with("widget")[0])} columns={4} row={84} size={46} kind="grid" />
      <div class="ph-menu">
        {drawn.place.choices.map((choice) => <Choice key={choice.id} choice={choice} choose={drawn.choose} kind="row" />)}
      </div>
    </>
  ),
  permissions: ({ place, choose, head }) => (
    <>
      {head}
      <Fill apps={place.apps} columns={4} row={84} size={46} kind="grid" />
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
        <p>Android doesn’t ask about the internet.</p>
        <Choice choice={choiceOf(place, "no-permissions")} choose={choose} kind="row" />
      </div>
    </>
  ),
  "share-sheet": ({ place, choose, head }) => (
    <>
      <i class="ph-handle" />
      {head}
      <div class="ph-things">{place.choices.map((choice) => <Choice key={choice.id} choice={choice} choose={choose} kind="thing" />)}</div>
      <Fill apps={place.apps} columns={4} row={92} size={50} kind="grid" />
    </>
  ),
  typing: ({ place, choose, head }) => (
    <>
      {head}
      <Choice choice={choiceOf(place, "selection")} choose={choose} kind="toolbar" />
      <p class="ph-field" aria-hidden="true"><mark>{PRODUCT_NAME}</mark></p>
      <Fill apps={place.apps} columns={4} row={84} size={46} kind="grid" />
      <div class="ph-board">
        <Choice choice={choiceOf(place, "passwords")} choose={choose} kind="suggest" />
        <div aria-hidden="true"><Keys /></div>
        <Choice choice={choiceOf(place, "keyboard")} choose={choose} kind="space" />
      </div>
    </>
  ),
  "tv-and-car": (drawn) => (
    <>
      {drawn.head}
      <div class="ph-tv"><div class="ph-glass"><Fill apps={drawn.with("tv")} columns={3} row={58} size={30} kind="banners" /></div></div>
      <Choice choice={choiceOf(drawn.place, "tv")} choose={drawn.choose} kind="row" />
      <div class="ph-car"><div class="ph-glass"><Fill apps={drawn.with("car")} columns={4} row={78} size={44} kind="grid" /></div></div>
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
      if (!watcher && event.key === "Escape" && !document.querySelector("dialog[open], .sheet.is-panel")) shut();
    };
    const onPress = (event: MouseEvent): void => {
      const target = event.target;
      if (target instanceof Element && target.isConnected && !target.closest(".ph-open, dialog, .sheet")) shut();
    };
    document.addEventListener("keydown", onKey);
    document.addEventListener("click", onPress);
    return () => {
      document.removeEventListener("keydown", onKey);
      document.removeEventListener("click", onPress);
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
        requestAnimationFrame(() => stage?.querySelector<HTMLElement>(`[data-place="${place.id}"]`)?.focus({ preventScroll: true }));
      }
    };
  }, []);
  const head = (
    <header class="ph-head">
      <h2 id="ph-title">{PLACE_LABELS[place.id]}</h2>
      <button type="button" class="icon-btn" aria-label="Close" onClick={onClose}><Icon name="close" /><Tip text="Close" keys="Esc" at="end" /></button>
    </header>
  );
  return <section class={`ph-open is-${place.id}`} aria-labelledby="ph-title" tabIndex={-1} ref={ref}>{OPEN[place.id]({ ...drawn, choose, head })}</section>;
}

export function Phone({ scope, query, apply }: { scope: readonly Entry[]; query: Query; apply(next: Query): void }) {
  const { vocabulary } = useServices();
  const [openId, setOpenId] = useState<PlaceId | null>(null);
  const places = useMemo(
    () => phonePlaces(vocabulary, scope, query).map((place): Drawn => ({ place, with: (id) => having(vocabulary, place.apps, id) })),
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
      </div>
      <ul class="ph-beside" aria-label="Places beside it" inert={open !== undefined}>{closed(true)}</ul>
      {!onTheScreen && panel}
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
