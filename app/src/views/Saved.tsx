/**
 * Saved: the apps kept on this device, most recently saved first, with the
 * same list tools as everywhere else. A row names an app that is archived,
 * and the day of a release that the catalogs since Saved was last opened
 * brought (`savedMarks`). The list can be handed to Obtainium as a file.
 */

import { useMemo, useState } from "preact/hooks";
import { savedMarks, type Chip } from "../catalog/facts.ts";
import { plural } from "../lib/format.ts";
import { EXPLORE } from "../router/route.ts";
import { useServices } from "../services.ts";
import { AppList, nounsFor } from "../ui/AppList.tsx";
import { Icon } from "../ui/Icon.tsx";
import { RouteLink } from "../ui/Link.tsx";
import { later } from "../ui/later.ts";
import { Pins, usePins } from "../ui/Pins.tsx";
import { StoreNotice } from "../ui/StoreNotice.tsx";
import { offerUndo } from "../ui/UndoBar.tsx";

/** What "Export to Obtainium" opens. */
export const handover = later(() => import("../ui/ObtainiumExport.tsx"));

export function Saved() {
  const { saved, visit, model } = useServices();
  const { entries, missing, notes, savedAt } = saved.view.value;
  const since = visit.since.value;
  const nouns = nounsFor(entries);
  const [exporting, setExporting] = useState(false);
  const pins = usePins(true);
  const ObtainiumExport = handover.part.value?.ObtainiumExport;
  const marks = useMemo(() => {
    const byId = new Map<string, Chip[]>();
    for (const entry of entries) {
      const found = savedMarks(model, entry, savedAt.get(entry.app.id) ?? 0, since);
      if (found.length > 0) byId.set(entry.app.id, found);
    }
    return byId;
  }, [model, entries, savedAt, since]);

  return (
    <div class="view view-list place">
      <header class="plain-head is-root">
        <div>
          <h1>Saved</h1>
          {entries.length + missing.length > 0 && <p class="head-sub">{plural(entries.length + missing.length, nouns.noun, nouns.nounPlural)}</p>}
        </div>
        {entries.length > 0 && (
          <button type="button" class="btn" aria-expanded={exporting} onClick={() => { setExporting(!exporting); void handover.bring(); }}>
            Export to Obtainium<Icon name={exporting ? "up" : "down"} size={18} />
          </button>
        )}
      </header>

      <StoreNotice store={saved.store} what="saved apps" fresh="an empty list" />

      {exporting && entries.length > 0 && (ObtainiumExport ? <ObtainiumExport nouns={nouns} /> : handover.failed.value && <p class="settings-result is-problem" role="alert">The export could not be loaded. Reload the page.</p>)}
      <Pins pins={pins} />

      {missing.length > 0 && (
        <section class="gone" aria-labelledby="gone-title">
          <h2 class="overline" id="gone-title">No longer in the catalogs</h2>
          <ul>
            {missing.map((item) => (
              <li key={item.id}>
                <span class="gone-id" dir="auto">{item.packages[0] ?? item.id}</span>
                <button
                  type="button"
                  class="link-btn"
                  onClick={() => {
                    const at = Date.now();
                    saved.forget(item.id, at);
                    offerUndo(`Removed ${item.packages[0] ?? item.id}`, "Saved again", () => saved.restore(at));
                  }}
                >
                  Remove
                </button>
              </li>
            ))}
          </ul>
        </section>
      )}

      <AppList
        label="Saved entries"
        scope={entries}
        natural="saved"
        mixed
        {...nouns}
        metaOf={(entry) => {
          const note = notes.get(entry.app.id);
          return note ? `Note: ${note}` : undefined;
        }}
        marksOf={(entry) => marks.get(entry.app.id)}
        whenEmpty={(
          <div class="status">
            <div class="status-inner">
              <p class="status-title">Nothing saved yet</p>
              <p class="status-text">Use the bookmark on an app to keep it here.</p>
              <div class="status-actions">
                <RouteLink route={EXPLORE} class="btn"><Icon name="explore" size={18} />Explore the map</RouteLink>
              </div>
            </div>
          </div>
        )}
      />
    </div>
  );
}
