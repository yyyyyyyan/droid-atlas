/**
 * Saved apps handed to Obtainium as a file: how many go, which stay behind
 * and why, and what to press in Obtainium once the file is saved. An app
 * that stays behind leads to its sheet, where one with a source has "Add to
 * Obtainium" on Android. Those no catalog has any more are only counted: the
 * page names them just below.
 */

import { useState } from "preact/hooks";
import { plural } from "../lib/format.ts";
import { PRODUCT_SLUG } from "../product.ts";
import { announce, useServices } from "../services.ts";
import { obtainiumExport, type LeftOut } from "../state/obtainium.ts";
import { exportFileName } from "../state/transfer.ts";
import { downloadText } from "./download.ts";
import { Icon } from "./Icon.tsx";
import { AppLink } from "./Link.tsx";

const WHY: readonly (readonly [LeftOut, string])[] = [
  ["source", "No known release"],
  ["id", "Package id uncertain"],
  ["twin", "Same package id as another saved app"],
  ["gone", "No longer in the catalogs"],
];

/** Brings a result above the bottom bar when it appears, so a tap never seems to do nothing. */
const intoView = (element: Element | null): void => element?.scrollIntoView({ block: "nearest" });

/** @param nouns what the page calls the saved entries: apps, links or entries */
export function ObtainiumExport({ nouns }: { nouns: { noun: string; nounPlural: string } }) {
  const { saved, platform } = useServices();
  const [done, setDone] = useState("");
  const { count, text, left } = obtainiumExport(saved.view.value);
  const download = (): void => {
    const name = exportFileName(`${PRODUCT_SLUG}-obtainium`, Date.now());
    downloadText(name, text);
    const said = `Export saved ${platform === "android" ? "to Downloads " : ""}as ${name}. In Obtainium, open Settings, Import/export, Obtainium import.`;
    setDone(said);
    announce(said);
  };
  return (
    <section class="gone handover" aria-label="Export to Obtainium">
      <p>{count.toLocaleString("en")} of {plural(count + left.length, `saved ${nouns.noun}`, `saved ${nouns.nounPlural}`)} can be exported.</p>
      {count > 0 && (
        <>
          <p class="settings-note">Importing replaces the settings of these apps if Obtainium already has them.</p>
          <button type="button" class="btn btn-strong" onClick={download}><Icon name="store" size={18} />Download file</button>
        </>
      )}
      {done && <p ref={intoView} class="settings-result is-ok">{done}</p>}
      {left.length > 0 && <h2 class="overline">Left out · {left.length.toLocaleString("en")}</h2>}
      {WHY.map(([why, title]) => {
        const items = left.filter((item) => item.why === why);
        return items.length > 0 && (
          <div key={why}>
            <h3 id={`left-${why}`}>{title} · {items.length.toLocaleString("en")}</h3>
            {why === "id" && platform === "android" && <p class="settings-note">Add these from their own pages.</p>}
            {why !== "gone" && (
              <ul aria-labelledby={`left-${why}`}>
                {items.map(({ entry, name }) => entry && <li key={entry.app.id}><AppLink appId={entry.app.id}><span dir="auto">{name}</span></AppLink></li>)}
              </ul>
            )}
          </div>
        );
      })}
    </section>
  );
}
