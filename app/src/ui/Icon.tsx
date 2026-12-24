/**
 * A small stroke-icon set drawn by us. Sources and stores are named in words.
 * A project's own mark stands in for its name in one case only: where its
 * license allows a redrawing, it is redrawn here in one color and in this
 * set's stroke. F-Droid's license does (`fdroid` below). Shizuku's does not
 * (its repository forbids using the icon for anything but Shizuku itself),
 * and neither does IzzyOnDroid's (it must be used unaltered): those two are a
 * drop, which is what "shizuku" means, and drawn letters.
 */

function circle(cx: number, cy: number, r: number): string {
  return `M${cx - r} ${cy}a${r} ${r} 0 1 0 ${2 * r} 0a${r} ${r} 0 1 0 ${-2 * r} 0z`;
}

const ICONS = {
  explore: [circle(12, 12, 9), "M15.6 8.4l-2.1 5.1-5.1 2.1 2.1-5.1z"],
  search: [circle(11, 11, 6.5), "M20 20l-4.3-4.3"],
  bookmark: ["M7.5 4h9a1.5 1.5 0 0 1 1.5 1.5V20l-6-4.2L6 20V5.5A1.5 1.5 0 0 1 7.5 4z"],
  close: ["M6 6l12 12M18 6L6 18"],
  back: ["M20 12H5M11 5.5L4.5 12l6.5 6.5"],
  prev: ["M15 6l-6 6 6 6"],
  next: ["M9 6l6 6-6 6"],
  down: ["M6 9.5l6 6 6-6"],
  up: ["M6 14.5l6-6 6 6"],
  settings: ["M4 7.5h9M19 7.5h1M4 16.5h1M11 16.5h9", circle(16, 7.5, 2.5), circle(8, 16.5, 2.5)],
  check: ["M5 12.5l4.5 4.5L19 7.5"],
  copy: ["M10.5 9h8a1.5 1.5 0 0 1 1.5 1.5v8a1.5 1.5 0 0 1-1.5 1.5h-8A1.5 1.5 0 0 1 9 18.5v-8A1.5 1.5 0 0 1 10.5 9z", "M5 15V6a2 2 0 0 1 2-2h8"],
  share: [circle(17.5, 5.5, 2.5), circle(6.5, 12, 2.5), circle(17.5, 18.5, 2.5), "M8.7 10.8l6.6-4M8.7 13.2l6.6 4"],
  store: ["M12 4v10.5M7.5 10.5L12 15l4.5-4.5M5 19.5h14"],
  import: ["M8 4h8a4 4 0 0 1 4 4v8a4 4 0 0 1-4 4H8a4 4 0 0 1-4-4V8a4 4 0 0 1 4-4z", "M12 8.5v7M8.5 12h7"],
  source: ["M8.5 7.5L4 12l4.5 4.5M15.5 7.5L20 12l-4.5 4.5"],
  web: [circle(12, 12, 9), "M3 12h18", "M12 3c2.6 2.5 3.9 5.5 3.9 9s-1.3 6.5-3.9 9c-2.6-2.5-3.9-5.5-3.9-9S9.4 5.5 12 3z"],
  warn: ["M12 4.5l8.5 15h-17z", "M12 10.5v4M12 17.2v.3"],
  offline: ["M4.5 4.5l15 15", "M9 16.2a4.6 4.6 0 0 1 4.6-.9", "M5.6 12.6a9.4 9.4 0 0 1 3.1-2M12.5 9.6a9.4 9.4 0 0 1 5.9 3", "M12 19.6v.2"],
  drop: ["M12 3.5c3.2 3.7 5.5 6.7 5.5 10a5.5 5.5 0 0 1-11 0c0-3.3 2.3-6.3 5.5-10z", "M9.2 13.8a2.8 2.8 0 0 0 2.5 2.5"],
  /* The prompt of a root shell. */
  root: ["M10 4.5L8 19.5M16 4.5l-2 15", "M5 9.5h15M4 14.5h15"],
  /*
   * Redrawn from the F-Droid logo of 2015 (fdroid-logo-2015/fdroid-logo.svg in
   * https://gitlab.com/fdroid/artwork), Copyright 2012 William Theaker, 2013
   * Robert Martinez, 2015 Andrew Nayenko, used under GPL-3.0-or-later.
   * Changed on 2026-11-16: redrawn by hand in one color as a stroke icon; the
   * head and the body are outlines, the eyes are dots, and of the copyleft
   * sign in the body only its inner letter is kept.
   */
  fdroid: ["M4.5 2l2 3M19.5 2l-2 3", "M5.5 5h13a2 2 0 0 1 2 2v12.5a2 2 0 0 1-2 2h-13a2 2 0 0 1-2-2V7a2 2 0 0 1 2-2z", "M3.5 10.5h17", "M8.5 7.75v.01M15.5 7.75v.01", "M10.3 14.2a2.5 2.5 0 1 1 0 3.6"],
  izzy: ["M7.5 3.5h9a4 4 0 0 1 4 4v9a4 4 0 0 1-4 4h-9a4 4 0 0 1-4-4v-9a4 4 0 0 1 4-4z", "M8.3 7.5v9", "M11.5 11h4.7l-4.7 5.5h4.7"],
  box: ["M12 3.5l7.5 4.2v8.6L12 20.5l-7.5-4.2V7.7z", "M4.8 7.9L12 12l7.2-4.1M12 12v8.3"],
  shield: ["M12 3.5l7 2.8v5.4c0 4.2-2.8 7.2-7 8.8-4.2-1.6-7-4.6-7-8.8V6.3z", "M9 12l2.2 2.2 3.9-4.1"],
  updated: ["M19.5 12A7.5 7.5 0 1 1 17.2 6.6l2.3 1.9", "M19.5 4v4.5H15"],
  added: ["M6 5.5h12a1.5 1.5 0 0 1 1.5 1.5v11.5a1.5 1.5 0 0 1-1.5 1.5H6a1.5 1.5 0 0 1-1.5-1.5V7A1.5 1.5 0 0 1 6 5.5z", "M8.5 3.5v3.5M15.5 3.5v3.5", "M12 10.5v6M9 13.5h6"],
  sort: ["M7 5v14M3.5 15.5L7 19l3.5-3.5M14 7h7M14 12h5M14 17h3"],
  filter: ["M4 7h16M7 12h10M10 17h4"],
  pin: ["M9 4h6l-1 6 3 3H7l3-3z", "M12 13v7"],
  rows: ["M4 6h16M4 12h16M4 18h16"],
  dense: ["M4 5h16M4 9.7h16M4 14.3h16M4 19h16"],
  key: ["M4 6h4M4 12h4M4 18h4", "M11 6h9M11 12h9M11 18h9"],
  external: ["M9 7h8v8M17 7L7 17"],
  link: ["M10.6 13.4a3.6 3.6 0 0 0 5.1 0l3-3a3.6 3.6 0 0 0-5.1-5.1l-1.1 1.1", "M13.4 10.6a3.6 3.6 0 0 0-5.1 0l-3 3a3.6 3.6 0 0 0 5.1 5.1l1.1-1.1"],
  star: ["M12 3.6l2.6 5.3 5.8.8-4.2 4.1 1 5.8-5.2-2.7-5.2 2.7 1-5.8-4.2-4.1 5.8-.8z"],
  info: [circle(12, 12, 9), "M12 11v5.5M12 7.6v.3"],
  phone: ["M8.5 3h7A1.5 1.5 0 0 1 17 4.5v15a1.5 1.5 0 0 1-1.5 1.5h-7A1.5 1.5 0 0 1 7 19.5v-15A1.5 1.5 0 0 1 8.5 3z", "M11 18h2"],
  /* What an app does, and the place on a phone where it shows. */
  switch: ["M8 7h8a5 5 0 0 1 0 10H8A5 5 0 0 1 8 7z", circle(16, 12, 2)],
  widget: ["M5.5 4h13A1.5 1.5 0 0 1 20 5.5v13a1.5 1.5 0 0 1-1.5 1.5h-13A1.5 1.5 0 0 1 4 18.5v-13A1.5 1.5 0 0 1 5.5 4z", circle(12, 12, 4.5), "M12 9.8V12l1.5 1"],
  hold: [circle(12, 8.5, 4.5), "M4.5 16.5h15M4.5 20.5h9"],
  home: ["M4 11.2L12 4.5l8 6.7M6.3 9.8v9.7h11.4V9.8"],
  wallpaper: ["M5.5 4h13A1.5 1.5 0 0 1 20 5.5v13a1.5 1.5 0 0 1-1.5 1.5h-13A1.5 1.5 0 0 1 4 18.5v-13A1.5 1.5 0 0 1 5.5 4z", "M10.2 9l5 3-5 3z"],
  photo: ["M5.5 5h13A1.5 1.5 0 0 1 20 6.5v11a1.5 1.5 0 0 1-1.5 1.5h-13A1.5 1.5 0 0 1 4 17.5v-11A1.5 1.5 0 0 1 5.5 5z", "M4.5 17l5-5 3.5 3.5 2.5-2.3 4 3.8", circle(15.3, 9.2, 1.2)],
  text: ["M5 7V5h14v2M12 5v14M9.5 19h5"],
  video: ["M4.5 6.5h9A1.5 1.5 0 0 1 15 8v8a1.5 1.5 0 0 1-1.5 1.5h-9A1.5 1.5 0 0 1 3 16V8a1.5 1.5 0 0 1 1.5-1.5z", "M15 11l6-3.2v8.4L15 13"],
  sound: ["M9 17.5V6l10-2v11.5", circle(6.5, 17.5, 2.5), circle(16.5, 15.5, 2.5)],
  document: ["M6.5 3.5h7.5l4.5 4.5v12.5h-12z", "M14 3.5V8h4.5M9.5 12.5h6M9.5 16h6"],
  keyboard: ["M4 6.5h16A1.5 1.5 0 0 1 21.5 8v8a1.5 1.5 0 0 1-1.5 1.5H4A1.5 1.5 0 0 1 2.5 16V8A1.5 1.5 0 0 1 4 6.5z", "M6.5 10v.01M10.2 10v.01M13.8 10v.01M17.5 10v.01M8.5 14h7"],
  selection: ["M8 5.5h8v7H8z", "M8 5.5v13M16 5.5v13", circle(8, 19, 1.5), circle(16, 19, 1.5)],
  password: [circle(8, 12, 4), "M12 12h8.5v3.5M17 12v2.5"],
  alarm: [circle(12, 13, 7), "M12 9v4l2.7 1.8M4 6l3-2.5M20 6l-3-2.5"],
  tv: ["M4.5 5h15A1.5 1.5 0 0 1 21 6.5v9a1.5 1.5 0 0 1-1.5 1.5h-15A1.5 1.5 0 0 1 3 15.5v-9A1.5 1.5 0 0 1 4.5 5z", "M8 20h8"],
  car: ["M4 17v-4.2l2.2-6h11.6l2.2 6V17zM4 12.8h16M6 17v2M18 17v2", "M7.4 14.9v.01M16.6 14.9v.01"],
  place: ["M12 21c4.2-4.7 6.5-8 6.5-11a6.5 6.5 0 0 0-13 0c0 3 2.3 6.3 6.5 11z", circle(12, 10, 2.3)],
  camera: ["M4.5 8H8l1.6-2.5h4.8L16 8h3.5A1.5 1.5 0 0 1 21 9.5v8a1.5 1.5 0 0 1-1.5 1.5h-15A1.5 1.5 0 0 1 3 17.5v-8A1.5 1.5 0 0 1 4.5 8z", circle(12, 13, 3.2)],
  microphone: ["M12 3.5a2.8 2.8 0 0 1 2.8 2.8V11a2.8 2.8 0 0 1-5.6 0V6.3A2.8 2.8 0 0 1 12 3.5z", "M5.8 11a6.2 6.2 0 0 0 12.4 0M12 17.2v3.3"],
  person: [circle(12, 8, 3.8), "M4.5 20c.6-4 3.6-6 7.5-6s6.9 2 7.5 6"],
  plus: ["M12 5v14M5 12h14"],
  shift: ["M12 4.5l7.5 8H15v6.5H9v-6.5H4.5z"],
  erase: ["M9 5.5h10.5A1.5 1.5 0 0 1 21 7v10a1.5 1.5 0 0 1-1.5 1.5H9L3 12z", "M11.5 9.5l5 5M16.5 9.5l-5 5"],
  enter: ["M19 6v6.5H5.5M9.5 8.5l-4 4 4 4"],
  sun: [circle(12, 12, 3.6), "M12 3.5v2M12 18.5v2M3.5 12h2M18.5 12h2M6 6l1.4 1.4M16.6 16.6L18 18M18 6l-1.4 1.4M7.4 16.6L6 18"],
} as const;

export type IconName = keyof typeof ICONS;

export function Icon({ name, size = 24, filled = false }: { name: IconName; size?: number; filled?: boolean }) {
  return (
    <svg class={filled ? "icon is-filled" : "icon"} viewBox="0 0 24 24" width={size} height={size} aria-hidden="true">
      {ICONS[name].map((d) => <path d={d} />)}
    </svg>
  );
}

/** The app's own mark: three tiles of a map. */
/**
 * The app's mark, the drawing of `icons/d1-mark-*.svg`, with its fills from
 * the theme in CSS. Beside it, for a screen of one device pixel per CSS
 * pixel, the drawing fitted to the pixel grid at 18 px (the mark of
 * `icons/d1-favicon-24-bare-dark.svg`): CSS shows the one that suits.
 */
export function Mark() {
  return (
    <span class="mark" aria-hidden="true">
      <svg class="mark-full" viewBox="136 104 256 304" focusable="false">
        <path class="k1" d="M170 104L240 104A152 152 0 0 1 243.72 104.05A8 8 0 0 1 250.92 109A386.07 386.07 0 0 1 279.35 233.53A8 8 0 0 1 271.36 242L144 242A8 8 0 0 1 136 234L136 138A34 34 0 0 1 170 104Z" />
        <path class="k3" d="M136 374L136 278A8 8 0 0 1 144 270L271.36 270A8 8 0 0 1 279.35 278.47A386.07 386.07 0 0 1 250.92 403A8 8 0 0 1 243.72 407.95A152 152 0 0 1 240 408L170 408A34 34 0 0 1 136 374Z" />
        <path class="k2" d="M289.14 112.16A152 152 0 0 1 390.22 232.78A8 8 0 0 1 382.31 242L315.43 242A8 8 0 0 1 307.44 234.42A414.07 414.07 0 0 0 284.07 117.29A4 4 0 0 1 289.14 112.16Z" />
        <path class="k2" d="M284.07 394.71A414.07 414.07 0 0 0 307.44 277.58A8 8 0 0 1 315.43 270L382.31 270A8 8 0 0 1 390.22 279.22A152 152 0 0 1 289.14 399.84A4 4 0 0 1 284.07 394.71Z" />
      </svg>
      <svg class="mark-fitted" viewBox="5 3 15 18" focusable="false">
        <path class="k1" d="M7 3L11 3A9 9 0 0 1 14 3.51L14 11L5 11L5 5A2 2 0 0 1 7 3Z" />
        <path class="k3" d="M5 19L5 13L14 13L14 20.49A9 9 0 0 1 11 21L7 21A2 2 0 0 1 5 19Z" />
        <path class="k2" d="M16 4.52A9 9 0 0 1 19.94 11L16 11L16 4.52Z" />
        <path class="k2" d="M16 19.48L16 13L19.94 13A9 9 0 0 1 16 19.48Z" />
      </svg>
    </span>
  );
}
