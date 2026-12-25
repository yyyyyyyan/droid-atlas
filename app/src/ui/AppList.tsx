/**
 * The app list every level below Explore is made of: a sticky bar and the
 * virtualized rows. The bar is one row of tools (filters, sort) that runs on
 * into quick filters. On a phone, while something narrows the list, a second
 * row holds the result count and the active filters; in the wide layout they
 * share the one line, the active filters first, then as many quick filters
 * as fit, and the count at its end; active filters that do not all fit there
 * stand below it, on lines that scroll once there are more than five. A list
 * narrowed by an anti-feature filter opens with one line saying whose
 * statement that is and how many apps are left out for want of one, and so
 * does a list narrowed by what the apps' packages declare. Above the bar
 * stands the question that leads to those choices, or the sentence they make
 * (`Lead.tsx`), which then holds the count.
 *
 * The query lives in the URL (`q`, `f`, `sort`) and is changed by replacing
 * the current history entry, so it never adds a Back step and comes back with
 * the entry it belongs to. The filters and the sort choices are bottom
 * sheets, not history entries.
 */

import { signal } from "@preact/signals";
import type { ComponentChildren } from "preact";
import { useEffect, useLayoutEffect, useMemo, useReducer, useRef, useState } from "preact/hooks";
import { aboutCount, canBeAbout, sentenceFor, type SentencePart } from "../catalog/abilities.ts";
import { sharedChipKeys, sortNote, type Chip } from "../catalog/facts.ts";
import {
  PANEL_GROUPS,
  abilityNote,
  antiFeatureNote,
  countOptions,
  downloadSortOrigin,
  effectiveSort,
  isEmptyQuery,
  parseQuery,
  queryParams,
  pinnedQuery,
  runQuery,
  searchWords,
  sortDef,
  toggleFilter,
  type FilterDef,
  type GroupId,
  type Query,
  type SortDef,
  type SortId,
  type Vocabulary,
} from "../catalog/filters.ts";
import type { Entry } from "../catalog/model.ts";
import { PLACES } from "../../../schema/abilities.ts";
import { plural } from "../lib/format.ts";
import { ALL_APPS, sheetOf, withParams } from "../router/route.ts";
import { isWide, listWidth, useServices } from "../services.ts";
import type { Density } from "../state/settings.ts";
import { afterFrame } from "./after-frame.ts";
import { BottomSheet, SheetHandle } from "./BottomSheet.tsx";
import { fitLine, showAll } from "./fit.ts";
import { Icon } from "./Icon.tsx";
import { countLine } from "./count.ts";
import { Lead, PanelLead } from "./Lead.tsx";
import { PinToggle } from "./PinToggle.tsx";
import { resultSet } from "./results.ts";
import { Row, rowHeight } from "./Row.tsx";
import { Tip } from "./Tip.tsx";
import { VirtualList, revealRow } from "./VirtualList.tsx";

/** Groups whose tokens are facts about an entry, offered as chips in a fixed order. */
const FACT_GROUPS: GroupId[] = ["access", "terms", "get", "health", "time"];
const COLLAPSED_OPTIONS = 14;
/** What a list's entries are called: apps, links, or entries when it holds both. */
export function nounsFor(entries: readonly { resource: boolean }[]): { noun: string; nounPlural: string } {
  if (entries.length > 0 && entries.every((entry) => entry.resource)) return { noun: "link", nounPlural: "links" };
  return entries.some((entry) => entry.resource) ? { noun: "entry", nounPlural: "entries" } : { noun: "app", nounPlural: "apps" };
}

/** Anti-features shown before the rest are asked for: the most common ones. */
const COLLAPSED_ANTI_FEATURES = 4;
const MAX_SUGGESTIONS = 8;
/** Below this many results, suggesting further filters is noise. */
const SUGGEST_FROM = 8;

interface Props {
  /** The entries this page is about, in the order its default sort gives. */
  scope: readonly Entry[];
  /** Set when `scope` arrives in an order that is a sort choice of its own. */
  natural?: SortId;
  /** Filter tokens the page itself stands for; they are neither offered nor shown as chips. */
  implied?: readonly string[];
  /** The list `scope` was cut from by the page's own filter, so the list can say what that filter left out. */
  within?: readonly Entry[];
  /** Filter groups that would only restate the page. */
  hiddenGroups?: readonly GroupId[];
  mixed?: boolean;
  noun?: string;
  nounPlural?: string;
  label: string;
  /** What stands before the active filters in place of the pin toggle a list has by itself. */
  stripStart?: ComponentChildren;
  /**
   * Set while a query is being typed on a phone: the tools row is put away so
   * the results are the first thing under the field. Active filters stay.
   */
  quiet?: boolean;
  /** Replaces the category on a row's last line where it returns text (the reader's note on a saved app). */
  metaOf?(entry: Entry): string | undefined;
  /** Chips a row names before any other, where it returns some (Saved's marks). Return the same array for an unchanged entry: rows skip a render on equal props. */
  marksOf?(entry: Entry): readonly Chip[] | undefined;
  /** Shown instead of the rows when the scope itself is empty. */
  whenEmpty?: ComponentChildren;
  /** Shown between the bar and the rows; scrolls away with them. */
  children?: ComponentChildren;
}

/** Incremented to ask the list on screen to open its filter panel, by a control that lives outside the list's own bar. */
const filterPanelRequest = signal(0);

export function openFilters(): void {
  filterPanelRequest.value += 1;
}

/** Set by a link that leads to a list to choose from: the next list to appear opens its filter panel. */
let askNext = false;

export function openFiltersOnArrival(): void {
  askNext = true;
}

function takeAsk(): boolean {
  const asked = askNext;
  askNext = false;
  return asked;
}

export function useListQuery(implied: readonly string[] = []): { query: Query; apply(next: Query, options?: { settle?: boolean }): void } {
  const { router, navigation, vocabulary } = useServices();
  const route = navigation.value.route;
  const impliedKey = implied.join(",");
  const query = useMemo(
    () => parseQuery(vocabulary, route.params, implied),
    [vocabulary, route.params.q, route.params.f, route.params.sort, impliedKey],
  );
  const apply = (next: Query, options: { settle?: boolean } = {}): void => {
    router.replace(withParams(navigation.peek().route, queryParams(next)), options);
  };
  return { query, apply };
}

/** True when at least one entry of the list has the value a measure sort orders by, so the sort would do something here. */
function sortApplies(sort: SortId, scope: readonly Entry[]): boolean {
  const origin = downloadSortOrigin(sort);
  if (origin) return scope.some((entry) => entry.downloads[origin] !== undefined);
  if (sort === "stars") return scope.some((entry) => entry.stars !== null);
  if (sort === "release") return scope.some((entry) => entry.releasedAt !== null);
  if (sort === "added") return scope.some((entry) => entry.addedAt !== null);
  return true;
}

export function AppList({
  scope, natural: ownOrder, implied = [], within, hiddenGroups = [], mixed = false, noun = "entry", nounPlural = "entries", label, stripStart, quiet = false, metaOf, marksOf, whenEmpty, children,
}: Props) {
  const { router, navigation, vocabulary, settings, model } = useServices();
  const route = navigation.value.route;
  const { query, apply } = useListQuery(implied);
  const density = settings.value.value.density;
  const height = rowHeight(density);
  const [panelOpen, setPanelOpen] = useState(takeAsk);
  const [sortOpen, setSortOpen] = useState(false);
  const sectionRef = useRef<HTMLElement>(null);
  const fitRef = useRef<HTMLDivElement>(null);
  const wide = isWide.value;
  const panelRequest = filterPanelRequest.value;
  const handledPanelRequest = useRef(panelRequest);

  useEffect(() => {
    if (handledPanelRequest.current === panelRequest) return;
    handledPanelRequest.current = panelRequest;
    setPanelOpen(true);
  }, [panelRequest]);

  /* The control that opened a sheet may be gone when it closes (the search field's own Filters button exists only while typing); focus then goes to the bar's. */
  const focusBar = (...selectors: string[]): void => {
    requestAnimationFrame(() => {
      const active = document.activeElement;
      const stranded = !active || active === document.body || active.closest("dialog:not([open])") !== null;
      const found = selectors.map((selector) => sectionRef.current?.querySelector<HTMLElement>(selector)).find(Boolean);
      if (stranded) found?.focus({ preventScroll: true });
    });
  };

  /* An answer to a question starts with the apps made for it, then with those most people know; a list to look a name up in stays by name. */
  const askedFor = query.filters.flatMap((key) => vocabulary.def(key)?.ability ?? []);
  const answered: SortId | undefined = canBeAbout(askedFor) ? "match" : askedFor.length > 0 && sortApplies("stars", scope) ? "stars" : undefined;
  const natural = ownOrder ?? answered;
  const sort = effectiveSort(query, { natural });
  const results = useMemo(() => runQuery(vocabulary, scope, query, { natural: ownOrder, sort }), [vocabulary, scope, query, sort, ownOrder]);
  const filtered = !isEmptyQuery(query);
  const words = useMemo(() => searchWords(query.text), [query.text]);
  const selectedId = sheetOf(route);

  /* What every row would repeat: the page's own fact, the filters in force, and any plain fact the whole list shares. */
  const shared = useMemo(() => sharedChipKeys(model, scope), [model, scope]);
  const hiddenChips = useMemo(() => new Set([...implied, ...query.filters, ...shared]), [implied.join(","), query.filters, shared]);

  useEffect(() => {
    const ids = results.map((entry) => entry.app.id);
    const set = {
      ids,
      reveal(id: string) {
        const list = sectionRef.current?.querySelector<HTMLElement>("ol.rows") ?? null;
        revealRow(list, ids.indexOf(id), height, isWide.peek() ? 16 : window.innerHeight * 0.66);
      },
    };
    resultSet.value = set;
    return () => {
      if (resultSet.peek() === set) resultSet.value = null;
    };
  }, [results, height]);

  /* A changed query starts its results at the top of the list, keeping the bar in place. */
  const queryKey = `${query.text}|${query.filters.join(",")}|${sort}`;
  const lastQueryKey = useRef(queryKey);
  useLayoutEffect(() => {
    if (lastQueryKey.current === queryKey) return;
    lastQueryKey.current = queryKey;
    const section = sectionRef.current;
    if (!section) return;
    const top = section.getBoundingClientRect().top;
    if (top < 0) window.scrollBy(0, top);
  }, [queryKey]);

  const listed = useRef<ComponentChildren>(null);
  const listedFor = useRef(queryKey);
  const [, catchUp] = useReducer((count: number) => count + 1, 0);
  useEffect(() => {
    if (!panelOpen || listedFor.current === queryKey) return undefined;
    return afterFrame(() => {
      listedFor.current = queryKey;
      catchUp(0);
    });
  }, [panelOpen, queryKey]);

  const offered = vocabulary.defs.filter((def) => !implied.includes(def.key) && !hiddenGroups.includes(def.group));
  const quickKeys = offered.filter((def) => (FACT_GROUPS.includes(def.group) || def.key === "clean" || def.key === "no-internet") && !def.antiFeature);
  const suggestionCounts = useMemo(
    () => countOptions(vocabulary, scope, query, quickKeys.map((def) => def.key)),
    [vocabulary, scope, query, implied.join(",")],
  );
  const suggestions = results.length < SUGGEST_FROM ? [] : quickKeys.filter((def) => {
    if (query.filters.includes(def.key)) return false;
    const count = suggestionCounts.get(def.key) ?? 0;
    return count > 0 && count < results.length;
  }).slice(0, MAX_SUGGESTIONS);

  /** Arrow keys, Home and End move between rows; the list scrolls and renders the target row before it takes focus. */
  const onRowKey = (event: KeyboardEvent): void => {
    if (event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) return;
    const target = event.target as HTMLElement;
    const row = target.closest<HTMLElement>("[data-row]");
    if (!row) return;
    const index = results.findIndex((entry) => entry.app.id === row.dataset.row);
    const moves: Record<string, number> = { ArrowDown: index + 1, ArrowUp: index - 1, Home: 0, End: results.length - 1 };
    const next = moves[event.key];
    const goal = next === undefined ? undefined : results[next];
    if (index === -1 || next === undefined || next === index || !goal) return;
    event.preventDefault();
    const part = target.classList.contains("row-save") ? ".row-save" : ".row-link";
    const list = sectionRef.current?.querySelector<HTMLElement>("ol.rows") ?? null;
    revealRow(list, next, height, isWide.peek() ? 16 : 72);
    let tries = 6;
    const focus = (): void => {
      const element = list?.querySelector<HTMLElement>(`[data-row="${CSS.escape(goal.app.id)}"] ${part}`);
      if (element) element.focus({ preventScroll: true });
      else if ((tries -= 1) > 0) requestAnimationFrame(focus);
    };
    focus();
  };

  const sortChoices = useMemo(() => {
    const ids: SortId[] = [];
    if (query.text.trim()) ids.push("match");
    if (natural) ids.push(natural);
    for (const id of vocabulary.sorts.keys()) {
      if (id !== "match" && id !== "saved" && sortApplies(id, scope)) ids.push(id);
    }
    if (!ids.includes(sort)) ids.push(sort);
    return ids.filter((id, index, all) => all.indexOf(id) === index).map((id) => sortDef(vocabulary, id));
  }, [vocabulary, scope, natural, query.text.trim() !== "", sort]);

  /** Takes a choice out of the sentence. The page's own leads to the list of all apps, which every other choice goes along to. */
  const removeChoice = (key: string): void => {
    if (implied.includes(key)) router.replace(withParams({ ...route, path: ALL_APPS.path }, queryParams(query)));
    else apply(toggleFilter(vocabulary, query, key));
  };

  const chooseSort = (chosen: SortId): void => {
    const fallback = effectiveSort({ ...query, sort: null }, { natural });
    apply({ ...query, sort: chosen === fallback ? null : chosen });
  };

  const many = nounPlural;
  const countText = useMemo(() => countLine(scope, results, filtered, noun, many), [scope, results, filtered, noun, many]);
  const sentence = sentenceFor(vocabulary, query, results.length, implied);
  /* While a query is typed on a phone the results come first, and the choices are chips like every other filter. */
  const lead = quiet ? null : sentence;
  const activeDefs = query.filters.filter((key) => !lead?.some((part) => part.key === key)).map((key) => vocabulary.def(key)).filter((def): def is FilterDef => def !== undefined);
  /* A narrow row leaves out what does not fit, so what the reader chose stands before what the page is about. */
  const asked = useMemo(() => [...query.filters, ...implied].flatMap((key) => vocabulary.def(key)?.ability ?? []), [vocabulary, implied.join(","), query.filters]);
  const current = sortDef(vocabulary, sort);
  const inOrder = sort === answered && !ownOrder;
  const note = useMemo(() => {
    const [first] = results;
    if (!inOrder || !first) return sortNote(model, results, sort);
    return sort === "match" && aboutCount(first, askedFor) > 0 ? "Apps made for this first, then by GitHub stars" : "By GitHub stars";
  }, [model, results, sort, inOrder]);
  const statedBy = useMemo(
    () => antiFeatureNote(model, vocabulary, within ?? scope, query, implied),
    [model, vocabulary, within, scope, query, implied.join(",")],
  );
  const answeredBy = useMemo(() => abilityNote(vocabulary, within ?? scope, query, implied), [vocabulary, within, scope, query, implied.join(",")]);

  useLayoutEffect(() => {
    const section = sectionRef.current;
    if (!section || typeof ResizeObserver === "undefined") return undefined;
    const read = (): void => {
      const width = Math.round(section.getBoundingClientRect().width);
      if (width > 0) listWidth.value = width;
    };
    read();
    const observer = new ResizeObserver(read);
    observer.observe(section);
    return () => observer.disconnect();
  }, [scope.length === 0]);

  useLayoutEffect(() => {
    const box = fitRef.current;
    if (!box) return undefined;
    let live = true;
    const lay = (): void => {
      if (!live) return;
      const chips = [...box.querySelectorAll<HTMLElement>("[data-fit]")];
      box.classList.remove("is-below");
      if (wide) fitLine(box, chips);
      else showAll(chips);
      if (wide && box.scrollWidth > box.clientWidth + 1) box.classList.add("is-below");
    };
    lay();
    void document.fonts?.ready.then(lay);
    if (typeof ResizeObserver === "undefined") return () => { live = false; };
    const observer = new ResizeObserver(lay);
    observer.observe(box);
    return () => {
      live = false;
      observer.disconnect();
    };
  });

  if (scope.length === 0 && whenEmpty) return <section class="list" aria-label={label}>{whenEmpty}</section>;

  /* One count, in whichever row is on screen: on a phone beside the tools while nothing narrows the list and at the head of the active filters once something does; in the wide layout at the end of the one line. */
  const count = lead ? null : (
    <p class={`bar-count${filtered ? "" : " is-total"}`} role="status">{countText}</p>
  );

  /* Search pins any query. Another list is pinned while it is asked what an app should do; Saved never, because no query names its apps. */
  const pin = sentence && natural !== "saved" && pinnedQuery(model, vocabulary, query, implied);
  const first = stripStart || (pin && <PinToggle query={pin} />);
  /* Under a sentence that says it all there may be no active filter for the pin to stand before; on a phone it then needs no row of its own. */
  const firstInTools = !wide && lead !== null && activeDefs.length === 0;
  /* The search field shows and clears the text; these chips hold the pin and the filters that narrow the results. */
  const showActive = filtered && (activeDefs.length > 0 || (!quiet && !lead));
  const activeChips = (
    <>
      {!quiet && !firstInTools && first}
      {activeDefs.map((def) => (
        <button key={def.key} type="button" class="tchip is-on" onClick={() => apply(toggleFilter(vocabulary, query, def.key))}>
          <span class="tchip-text">{def.short}</span><span class="sr">, remove filter</span><Icon name="close" size={14} />
        </button>
      ))}
    </>
  );

  const tools = (
    <div class={`bar-row${wide ? "" : " fade-x"}`} role="group" aria-label="Filters and sorting">
      {!wide && !filtered && count}
      <button type="button" class={`bar-pill bar-filter${query.filters.length ? " is-set" : ""}`} aria-haspopup="dialog" onClick={() => setPanelOpen(true)}>
        <Icon name="filter" size={18} />
        <span>Filters</span>
        {query.filters.length > 0 && <span class="bar-badge" aria-label={`${query.filters.length} active`}>{query.filters.length}</span>}
      </button>
      <button
        type="button"
        class={`bar-pill bar-sort${query.sort && query.sort !== "match" ? " is-set" : ""}`}
        aria-haspopup="dialog"
        aria-label={`Sort: ${current.short}`}
        onClick={() => setSortOpen(true)}
      >
        <Icon name="sort" size={18} />
        <span class="bar-sort-label">{current.short}</span>
      </button>
      {firstInTools && first}
      {(suggestions.length > 0 || (wide && (showActive || first))) && (
        <div class="bar-fit" ref={fitRef}>
          <span class="bar-div" aria-hidden="true" />
          {wide && (showActive || first) && (
            <div class="bar-active" role="group" aria-label="Active filters">{activeChips}</div>
          )}
          {suggestions.length > 0 && (
            <div class="bar-suggest" role="group" aria-label="Quick filters">
              {suggestions.map((def) => (
                <button key={def.key} type="button" class="tchip" aria-pressed="false" data-fit onClick={() => apply(toggleFilter(vocabulary, query, def.key))}>
                  <span class="tchip-text">{def.short}</span>{" "}<span class="tchip-n">{suggestionCounts.get(def.key)?.toLocaleString("en")}</span>
                </button>
              ))}
            </div>
          )}
        </div>
      )}
      {wide && count}
    </div>
  );

  const active = !wide && showActive && (
    <div class="strip">
      {count}
      <div class="strip-chips fade-x" role="group" aria-label="Active filters">{activeChips}</div>
    </div>
  );

  /* Behind the open panel the rows follow a frame after its counts: a press is answered by the numbers, and the rows are the larger part of the work. */
  const late = panelOpen && listedFor.current !== queryKey;
  const rows = results.length > 0 ? (
    <div class="rows-keys" onKeyDown={onRowKey}>
      <VirtualList
        class="rows"
        label={`${/[a-z]/i.test(countText) ? countText : `${countText} ${many}`}, sorted by ${current.label.toLowerCase()}`}
        items={results}
        rowHeight={height}
        keyOf={(entry) => entry.app.id}
        renderRow={(entry, index) => (
          <Row
            key={entry.app.id}
            entry={entry}
            index={index}
            total={results.length}
            density={density}
            mixed={mixed}
            hidden={hiddenChips}
            selected={entry.app.id === selectedId}
            sort={current.measure ? sort : sort === "match" && !query.text.trim() ? "stars" : undefined}
            meta={metaOf?.(entry)}
            asked={asked.length > 0 ? asked : undefined}
            marks={marksOf?.(entry)}
            search={query.text.trim() || undefined}
            words={words}
          />
        )}
      />
    </div>
  ) : (
    <NoResults query={query} said={lead !== null} onClearText={() => apply({ ...query, text: "" })} onClearFilters={() => apply({ ...query, filters: [] })} />
  );
  if (!late) {
    listed.current = rows;
    listedFor.current = queryKey;
  }

  return (
    <section class="list" aria-label={label} ref={sectionRef}>
      {model.abilities && !quiet && <Lead parts={lead} onAsk={() => setPanelOpen(true)} onRemove={removeChoice} />}
      <div class="bar" data-sticky-bar>
        {!quiet && tools}
        {active}
        {quiet && !showActive && <div class="sr">{count}</div>}
      </div>
      {children}
      {answeredBy && <p class="list-note">{answeredBy}</p>}
      {statedBy && <p class="list-note">{statedBy}</p>}
      {note && results.length > 0 && (
        <p class="sort-note">{note}</p>
      )}
      {listed.current}
      <FilterPanel
        open={panelOpen}
        onClose={() => setPanelOpen(false)}
        onClosed={() => focusBar(".say-more", ".bar-filter")}
        scope={scope}
        query={query}
        offered={offered}
        implied={implied}
        sentence={sentence}
        resultCount={results.length}
        noun={noun}
        nounPlural={many}
        onChange={apply}
      />
      <SortSheet
        open={sortOpen}
        onClose={() => { setSortOpen(false); focusBar(".bar-sort"); }}
        choices={sortChoices}
        sort={sort}
        onSort={(chosen) => { chooseSort(chosen); setSortOpen(false); focusBar(".bar-sort"); }}
        density={density}
        onDensity={(next) => settings.update((value) => ({ ...value, density: next }))}
      />
    </section>
  );
}

function NoResults({ query, said, onClearText, onClearFilters }: { query: Query; /** The sentence above already says that nothing matches. */ said: boolean; onClearText(): void; onClearFilters(): void }) {
  const text = query.text.trim();
  const hasFilters = query.filters.length > 0;
  return (
    <div class="status">
      <div class="status-inner">
        {!said && <p class="status-title">{text ? `Nothing matches “${text}”${hasFilters ? " with these filters" : ""}` : "No matches"}</p>}
        <div class="status-actions">
          {hasFilters && <button type="button" class="btn" onClick={onClearFilters}>Clear filters</button>}
          {text && <button type="button" class="btn" onClick={onClearText}>Clear search</button>}
        </div>
      </div>
    </div>
  );
}

interface SortSheetProps {
  open: boolean;
  onClose(): void;
  choices: readonly SortDef[];
  sort: SortId;
  onSort(sort: SortId): void;
  density: Density;
  onDensity(density: Density): void;
}

/** The ways to order the list, and the choice of row density. */
function SortSheet({ open, onClose, choices, sort, onSort, density, onDensity }: SortSheetProps) {
  return (
    <BottomSheet open={open} onClose={onClose} class="panel is-short" labelledBy="sort-title" onShown={(dialog) => dialog.querySelector<HTMLElement>("#sort-title")?.focus()}>
      <header class="bsheet-head">
        <SheetHandle />
        <h2 id="sort-title" class="bsheet-title" tabIndex={-1}>Sort and view</h2>
        <button type="button" class="icon-btn" aria-label="Close sorting" onClick={onClose}><Icon name="close" /><Tip text="Close" keys="Esc" at="end" /></button>
      </header>
      <div class="bsheet-body" data-sheet-scroll>
        <div class="opts" role="radiogroup" aria-label="Sort by">
          {choices.map((choice) => (
            <button key={choice.id} type="button" class="opt" role="radio" aria-checked={choice.id === sort} onClick={() => onSort(choice.id)}>
                <span class="opt-mark" aria-hidden="true" />
                <span class="opt-text"><span class="opt-label">{choice.label}</span></span>
            </button>
          ))}
        </div>
        <h3 class="overline opts-title" id="sort-rows">Rows</h3>
        <div class="seg-row" role="radiogroup" aria-labelledby="sort-rows">
          {(["comfortable", "compact"] as const).map((option) => (
            <button key={option} type="button" class="seg-btn" role="radio" aria-checked={density === option} onClick={() => onDensity(option)}>
              {option === "comfortable" ? "Comfortable" : "Compact"}
            </button>
          ))}
        </div>
      </div>
    </BottomSheet>
  );
}

interface PanelProps {
  open: boolean;
  onClose(): void;
  /** Runs once the panel has left the screen. The question that opened it may have become a sentence by then. */
  onClosed(): void;
  scope: readonly Entry[];
  query: Query;
  /** The tokens this list offers: everything the vocabulary has except what the page itself stands for. */
  offered: readonly FilterDef[];
  /** What the page itself stands for. */
  implied: readonly string[];
  /** What the choices add up to; null while no ability is among them. */
  sentence: readonly SentencePart[] | null;
  resultCount: number;
  noun: string;
  nounPlural: string;
  onChange(next: Query): void;
}

function OptionChip({ def, vocabulary, query, counts, label, describedBy, onChange }: {
  def: FilterDef;
  vocabulary: Vocabulary;
  query: Query;
  counts: ReadonlyMap<string, number>;
  label?: string;
  describedBy?: string;
  onChange(next: Query): void;
}) {
  const on = query.filters.includes(def.key);
  const count = counts.get(def.key) ?? 0;
  return (
    <button
      type="button"
      class="chip chip-plain"
      aria-pressed={on}
      aria-describedby={describedBy}
      disabled={!on && count === 0}
      onClick={() => onChange(toggleFilter(vocabulary, query, def.key))}
    >
      <span>{label ?? def.panel ?? def.label}</span><span class="n">{count.toLocaleString("en")}</span>
    </button>
  );
}

/** The anti-features, one by one: what each means in the index's own words, and the two ways to filter by it. */
function AntiFeatureOptions({ defs, vocabulary, query, counts, onChange }: {
  defs: readonly FilterDef[];
  vocabulary: Vocabulary;
  query: Query;
  counts: ReadonlyMap<string, number>;
  onChange(next: Query): void;
}) {
  const [all, setAll] = useState(false);
  const general = defs.filter((def) => !def.antiFeature);
  const withDefs = defs.filter((def) => def.antiFeature?.polarity === "with");
  const chosen = (id: string): boolean => query.filters.some((key) => vocabulary.def(key)?.antiFeature?.id === id);
  const shown = all ? withDefs : withDefs.filter((def, index) => index < COLLAPSED_ANTI_FEATURES || chosen(def.antiFeature?.id ?? ""));
  return (
    <>
      {general.length > 0 && (
        <div class="panel-options">
          {general.map((def) => <OptionChip key={def.key} def={def} vocabulary={vocabulary} query={query} counts={counts} onChange={onChange} />)}
        </div>
      )}
      {withDefs.length > 0 && (
        <>
          <ul class="af-list">
            {shown.map((def) => {
              const id = def.antiFeature?.id ?? "";
              const without = vocabulary.def(`no:${id}`);
              return (
                <li key={id} class="af">
                  <div role="group" aria-labelledby={`af-${id}`}>
                    <p class="af-name" id={`af-${id}`}>{def.label}</p>
                    <div class="af-choices">
                      <OptionChip def={def} label="With" describedBy={`af-${id}`} vocabulary={vocabulary} query={query} counts={counts} onChange={onChange} />
                      {without && <OptionChip def={without} label="Without" describedBy={`af-${id}`} vocabulary={vocabulary} query={query} counts={counts} onChange={onChange} />}
                    </div>
                  </div>
                </li>
              );
            })}
          </ul>
          {shown.length < withDefs.length && (
            <button type="button" class="chip chip-more" onClick={() => setAll(true)}>All {withDefs.length}</button>
          )}
        </>
      )}
    </>
  );
}

function FilterPanel({ open, onClose, onClosed, scope, query, offered, implied, sentence, resultCount, noun, nounPlural, onChange }: PanelProps) {
  const { vocabulary, model } = useServices();
  const [expanded, setExpanded] = useState<ReadonlySet<GroupId>>(new Set());
  const counts = useMemo(
    () => (open ? countOptions(vocabulary, scope, query, offered.map((def) => def.key)) : new Map<string, number>()),
    [open, vocabulary, scope, query],
  );

  return (
    <BottomSheet open={open} onClose={onClose} onClosed={onClosed} class="panel" labelledBy="filter-title" onShown={(dialog) => dialog.querySelector<HTMLElement>("#filter-title")?.focus()}>
      <header class="bsheet-head">
        <SheetHandle />
        <h2 id="filter-title" class="bsheet-title" tabIndex={-1}>Filters</h2>
        <button type="button" class="link-btn" disabled={query.filters.length === 0} onClick={() => onChange({ ...query, filters: [] })}>Clear all</button>
        <button type="button" class="icon-btn" aria-label="Close filters" onClick={onClose}><Icon name="close" /><Tip text="Close" keys="Esc" at="end" /></button>
      </header>
      {model.abilities && <PanelLead parts={sentence} fixed={implied} onRemove={(key) => onChange(toggleFilter(vocabulary, query, key))} />}
      <div class="bsheet-body" data-sheet-scroll>
        {open && PANEL_GROUPS.map((group) => {
          const isFact = FACT_GROUPS.includes(group.id) || PLACES.some((place) => place === group.id);
          const all = offered.filter((def) => def.group === group.id && (isFact || group.id === "anti" || query.filters.includes(def.key) || (counts.get(def.key) ?? 0) > 0));
          if (!all.length) return null;
          const heading = (
            <>
              <h3 id={`filter-group-${group.id}`} class="overline">{group.label}</h3>
              {group.hint && <p class="panel-hint">{group.hint}</p>}
            </>
          );
          if (group.id === "anti") {
            return (
              <section class="panel-group" key={group.id} aria-labelledby={`filter-group-${group.id}`}>
                {heading}
                <AntiFeatureOptions defs={all} vocabulary={vocabulary} query={query} counts={counts} onChange={onChange} />
              </section>
            );
          }
          const ordered = isFact ? all : [...all].sort((a, b) => Number(query.filters.includes(b.key)) - Number(query.filters.includes(a.key)) || (counts.get(b.key) ?? 0) - (counts.get(a.key) ?? 0));
          const collapsed = !isFact && ordered.length > COLLAPSED_OPTIONS && !expanded.has(group.id);
          const shown = collapsed ? ordered.slice(0, COLLAPSED_OPTIONS) : ordered;
          return (
            <section class="panel-group" key={group.id} aria-labelledby={`filter-group-${group.id}`}>
              {heading}
              <div class="panel-options">
                {shown.map((def) => <OptionChip key={def.key} def={def} vocabulary={vocabulary} query={query} counts={counts} onChange={onChange} />)}
                {collapsed && (
                  <button type="button" class="chip chip-more" onClick={() => setExpanded(new Set([...expanded, group.id]))}>
                    All {ordered.length}
                  </button>
                )}
              </div>
            </section>
          );
        })}
      </div>
      <footer class="bsheet-foot">
        <button type="button" class="btn btn-strong" onClick={onClose}>
          {sentence ? (resultCount === 0 ? "Close" : "Show them") : resultCount === 0 ? `No ${nounPlural} match` : `Show ${plural(resultCount, noun, nounPlural)}`}
        </button>
      </footer>
    </BottomSheet>
  );
}
