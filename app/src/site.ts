/**
 * The site's root, from the address of this script: `assets/` in a build and
 * `src/` in development are both one directory below it. The page's own
 * address cannot say it, because an entry page is deeper than the root.
 */
const script: string = import.meta.url;

export const SITE_ROOT = new URL("../", script).href;
