/**
 * Every app, asked for by pressing the place on a drawn phone where it should
 * show: the phone, and with it the list the choices make, which is the list of
 * all apps in every other way. On a wide screen the two stand side by side. In
 * a window too low for the drawing (a phone on its side) the list of all apps
 * stands here, and its own question leads to the same choices.
 */

import { useMemo } from "preact/hooks";
import { QUESTION } from "../catalog/abilities.ts";
import { ALL_APPS } from "../router/route.ts";
import { isShort, useServices } from "../services.ts";
import { AppList, nounsFor, useListQuery } from "../ui/AppList.tsx";
import { PlaceHead } from "../ui/LevelHead.tsx";
import { LevelSwitch } from "../ui/LevelSwitch.tsx";
import { RouteLink } from "../ui/Link.tsx";
import { later } from "../ui/later.ts";
import { Waiting } from "../ui/Waiting.tsx";

/** The drawing, which only this page shows. */
export const drawing = later(() => import("../ui/Phone.tsx"));

export function PhoneLevel() {
  const { model } = useServices();
  const { query, apply } = useListQuery();
  const apps = useMemo(() => model.entries.filter((entry) => !entry.resource), [model]);
  const head = <PlaceHead title={QUESTION}>{model.abilities && <p class="head-sub">Press a place, then choose what it does there</p>}<LevelSwitch to="list" /></PlaceHead>;
  if (model.abilities && isShort.value) {
    return (
      <div class="view view-list place">
        <PlaceHead title="All apps" />
        <AppList label="All apps" scope={apps} mixed {...nounsFor(apps)} />
      </div>
    );
  }
  if (!model.abilities) {
    return (
      <div class="view view-list place">
        {head}
        <div class="status"><div class="status-inner">
          <p class="status-title">This catalog doesn’t say what its apps do</p>
          <div class="status-actions"><RouteLink route={ALL_APPS} mode="replace" class="btn">See all apps</RouteLink></div>
        </div></div>
      </div>
    );
  }
  const Phone = drawing.part.value?.Phone;
  return (
    <div class="view view-list view-phone place">
      {head}
      {Phone ? (
        <div class="ph-split">
          <Phone scope={apps} query={query} apply={apply} />
          <AppList label="All apps" scope={apps} asked mixed {...nounsFor(apps)} />
        </div>
      ) : <Waiting part={drawing} />}
    </div>
  );
}
