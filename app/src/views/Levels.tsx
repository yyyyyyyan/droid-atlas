/**
 * The levels inside Explore: a region, one of its categories, a lens, and all apps.
 * Each is a colored header, a way sideways (categories or regions), and the
 * shared app list. A region or category that holds only resources (guides and
 * further reading) is a list of links instead, with none of the app tools.
 */

import type { ComponentChildren } from "preact";
import { useMemo } from "preact/hooks";
import { countOptions, isEmptyQuery, runQuery, toggleFilter, type FilterDef } from "../catalog/filters.ts";
import { categoryNotes, type CategoryView, type Entry, type RegionView } from "../catalog/model.ts";
import type { SourceId } from "../catalog/schema.ts";
import { plural } from "../lib/format.ts";
import { categoryRoute, regionRoute } from "../router/route.ts";
import { useServices } from "../services.ts";
import { AppList, nounsFor, useListQuery } from "../ui/AppList.tsx";
import { ChipLine } from "../ui/ChipLine.tsx";
import { ResourceList } from "../ui/ResourceList.tsx";
import { LensGlyph, PlaceHead } from "../ui/LevelHead.tsx";
import { LevelSwitch } from "../ui/LevelSwitch.tsx";
import { RouteLink } from "../ui/Link.tsx";
import { placeStyle } from "../ui/place.ts";

function onlyResources(entries: readonly { resource: boolean }[]): boolean {
  return entries.length > 0 && entries.every((entry) => entry.resource);
}

/** The names of the catalogs the entries come from, in source priority. */
function sourceNames(entries: readonly Entry[], names: (id: SourceId) => string): string[] {
  const ids = new Set(entries.flatMap((entry) => [...entry.sources]));
  return (["android-foss", "awesome-shizuku", "droid-atlas"] as const).filter((id) => ids.has(id)).map(names);
}

/**
 * Whether anything narrows the list under a line of category chips. They lead
 * to whole categories, so beside a narrowed list their sizes would read as
 * its answer, and are left out.
 */
function useNarrowed(implied: readonly string[]): boolean {
  return !isEmptyQuery(useListQuery(implied).query);
}

/** Category chips, largest first and the remainder last: the way down from a region. */
function CategoryChips({ view, implied }: { view: RegionView; implied: readonly string[] }) {
  const narrowed = useNarrowed(implied);
  return (
    <ChipLine label={`Categories in ${view.region.name}`} more={`All ${view.categories.length}`} figures={String(narrowed)}>
      {view.categories.map((category) => (
        <li key={category.category.id}>
          <RouteLink route={categoryRoute(category.category.id)} class="chip">
            <span class="chip-name">{category.category.name}</span>{!narrowed && <span class="n">{category.entries.length}</span>}
          </RouteLink>
        </li>
      ))}
    </ChipLine>
  );
}

export function RegionLevel({ view }: { view: RegionView }) {
  const { model } = useServices();
  const implied = useMemo(() => [`r:${view.region.id}`], [view]);
  const nouns = nounsFor(view.entries);
  const inOrder = useMemo(() => model.categories.filter((category) => category.category.region === view.region.id), [model, view]);
  const head = (
    <PlaceHead title={view.region.name}>
      <p class="head-sub">
        {onlyResources(view.entries)
          ? [plural(view.entries.length, nouns.noun, nouns.nounPlural), ...sourceNames(view.entries, (id) => model.sourceById.get(id)?.name ?? id)].join(" · ")
          : plural(view.categories.length, "category", "categories")}
      </p>
    </PlaceHead>
  );
  if (onlyResources(view.entries)) {
    return (
      <div class="view view-list view-reading place has-region" style={placeStyle(view.region.id)}>
        {head}
        <ResourceList groups={inOrder} label={`Links in ${view.region.name}`} />
      </div>
    );
  }
  return (
    <div class="view view-list place has-region" style={placeStyle(view.region.id)}>
      {head}
      <CategoryChips view={view} implied={implied} />
      <AppList
        label={`Entries in ${view.region.name}`}
        scope={view.entries}
        implied={implied}
        hiddenGroups={["region"]}
        mixed={view.categories.length > 1}
        {...nouns}
      />
    </div>
  );
}

export function CategoryLevel({ view }: { view: CategoryView }) {
  const { model } = useServices();
  const { category } = view;
  const region = model.regionById.get(category.region);
  const implied = useMemo(() => [`c:${category.id}`], [category.id]);
  const narrowed = useNarrowed(implied);
  const entries = view.entries;
  const nouns = nounsFor(entries);
  const siblings = region?.categories ?? [];
  const notes = useMemo(() => categoryNotes(model, view), [model, view]);
  const catalogs = sourceNames(entries, (id) => model.sourceById.get(id)?.name ?? id);
  const currentFirst = useMemo(
    () => [...siblings.filter((sibling) => sibling.category.id === category.id), ...siblings.filter((sibling) => sibling.category.id !== category.id)],
    [siblings, category.id],
  );

  return (
    <div class={`view view-list${onlyResources(entries) ? " view-reading" : ""} place has-region`} style={placeStyle(category.region)}>
      <PlaceHead
        overline={region ? <RouteLink route={regionRoute(region.region.id)}>{region.region.name}</RouteLink> : undefined}
        title={category.name}
      >
        <p class="head-sub">{catalogs.join(" · ")}</p>
        {notes.map((note) => (
          <blockquote key={note.text} class="head-note" dir="auto">
            {note.text}
            <footer>Note from {model.sourceById.get(note.source)?.name ?? note.source} on {note.on.map((name) => `“${name}”`).join(", ")}</footer>
          </blockquote>
        ))}
      </PlaceHead>
      {siblings.length > 1 && (
        <ChipLine label={`Other categories in ${region?.region.name ?? "this region"}`} more={`All ${siblings.length}`} figures={String(narrowed)}>
          {currentFirst.map((sibling) => (
            <li key={sibling.category.id}>
              <RouteLink
                route={categoryRoute(sibling.category.id)}
                mode="replace"
                class="chip"
                aria-current={sibling.category.id === category.id ? "page" : undefined}
              >
                <span class="chip-name">{sibling.category.name}</span>{!narrowed && <span class="n">{sibling.entries.length}</span>}
              </RouteLink>
            </li>
          ))}
        </ChipLine>
      )}
      {onlyResources(entries)
        ? <ResourceList groups={[view]} label={`Links in ${category.name}`} />
        : (
          <AppList
            label={`Entries in ${category.name}`}
            scope={entries}
            implied={implied}
            hiddenGroups={catalogs.length > 1 ? ["region", "category"] : ["region", "category", "source"]}
            {...nouns}
          />
        )}
    </div>
  );
}

interface AcrossProps {
  /** Which entries the page is about. */
  test(entry: Entry): boolean;
  /** Filter tokens the page itself stands for. */
  implied: readonly string[];
}

/** Region chips on a page that crosses regions. They are the query's region filters, so they combine with everything else, live in the URL and, as in the filter panel, count what the list would hold under the rest of the query. */
function RegionNarrowing({ entries, implied }: { entries: readonly Entry[]; implied: readonly string[] }) {
  const { model, vocabulary } = useServices();
  const { query, apply } = useListQuery(implied);
  const regions = useMemo(() => model.regions.filter((view) => entries.some((entry) => entry.app.region === view.region.id)), [model, entries]);
  const everywhere = useMemo(() => ({ ...query, filters: query.filters.filter((key) => !key.startsWith("r:")) }), [query]);
  const counts = useMemo(
    () => countOptions(vocabulary, entries, query, regions.map((view) => `r:${view.region.id}`)),
    [vocabulary, entries, query, regions],
  );
  const total = useMemo(() => runQuery(vocabulary, entries, everywhere).length, [vocabulary, entries, everywhere]);
  const active = (view: RegionView): boolean => query.filters.includes(`r:${view.region.id}`);
  if (regions.length < 2) return null;
  const chosenFirst = [...regions.filter(active), ...regions.filter((view) => !active(view))];
  return (
    <ChipLine as="group" label="Narrow to regions" more="More regions" figures={[total, ...counts.values()].join(" ")}>
      <li>
        <button type="button" class="chip" aria-pressed={everywhere.filters.length === query.filters.length} onClick={() => apply(everywhere)}>
          <span>All regions</span><span class="n">{total.toLocaleString("en")}</span>
        </button>
      </li>
      {chosenFirst.map((view) => {
        const key = `r:${view.region.id}`;
        const count = counts.get(key) ?? 0;
        return (
          <li key={key} class="place" style={placeStyle(view.region.id)}>
            <button type="button" class="chip" aria-pressed={active(view)} disabled={count === 0 && !active(view)} onClick={() => apply(toggleFilter(vocabulary, query, key))}>
              <span class="dot" /><span class="chip-name">{view.region.name}</span><span class="n">{count}</span>
            </button>
          </li>
        );
      })}
    </ChipLine>
  );
}

/** A list that crosses regions: a header, the regions to narrow it to, and the entries. */
function AcrossLevel({ title, label, test, implied, children }: AcrossProps & { title: ComponentChildren; label: string; children?: ComponentChildren }) {
  const { model } = useServices();
  const entries = useMemo(() => model.entries.filter(test), [model, test]);
  return (
    <div class="view view-list place">
      <PlaceHead title={title}>{children}</PlaceHead>
      <RegionNarrowing entries={entries} implied={implied} />
      <AppList label={label} scope={entries} within={model.entries} implied={implied} hiddenGroups={["region"]} mixed {...nounsFor(entries)} />
    </div>
  );
}

export function LensLevel({ lens }: { lens: FilterDef }) {
  return <AcrossLevel title={<><span class="head-glyph"><LensGlyph lens={lens} size={22} /></span>{lens.label}</>} label={`Apps: ${lens.label}`} test={lens.test} implied={[lens.key]} />;
}

const isApp = (entry: Entry): boolean => !entry.resource;

/** Every app, by name. The guides and sites are links, not apps, and have a region of their own. */
export function AllLevel() {
  const { model } = useServices();
  return <AcrossLevel title="All apps" label="All apps" test={isApp} implied={[]}>{model.abilities && <LevelSwitch to="phone" />}</AcrossLevel>;
}
