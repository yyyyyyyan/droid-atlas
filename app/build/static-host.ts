/**
 * Which file answers an address, as Cloudflare Workers' static assets decide
 * it with `html_handling: auto-trailing-slash` and `not_found_handling:
 * 404-page` (scripts/wrangler-config.mjs). The local servers follow this one
 * function, so what works here works there. Measured against `wrangler dev`
 * 4.152.0.
 */

import { statSync } from "node:fs";
import { join, posix } from "node:path";

export type HostAnswer =
  | { status: 200 | 404; /** The file to send; null for a 404 the site has no page for. */ file: string | null }
  | { status: 307; location: string };

function isFile(path: string): boolean {
  try {
    return statSync(path).isFile();
  } catch {
    /* No such file, or a name longer than a file can have. */
    return false;
  }
}

/** `url` is a request's path and query, as it arrives. */
export function hostAnswer(root: string, url: string): HostAnswer {
  const cut = url.indexOf("?");
  const asked = cut === -1 ? url : url.slice(0, cut);
  const query = cut === -1 ? "" : url.slice(cut);
  let path: string;
  try {
    path = decodeURIComponent(asked);
  } catch {
    path = asked;
  }
  path = posix.normalize(`/${path.replaceAll("\\", "/").replaceAll("\0", "")}`);
  const has = (file: string): boolean => isFile(join(root, file));
  const missing = (): HostAnswer => {
    for (let at = posix.dirname(`${path}x`); ; at = posix.dirname(at)) {
      const page = posix.join(at, "404.html");
      if (has(page)) return { status: 404, file: join(root, page) };
      if (at === "/") return { status: 404, file: null };
    }
  };
  const send = (address: string, file: string): HostAnswer => {
    const location = address.split("/").map(encodeURIComponent).join("/");
    return location === asked ? { status: 200, file: join(root, file) } : { status: 307, location: location + query };
  };
  if (path.endsWith("/")) {
    if (has(`${path}index.html`)) return send(path, `${path}index.html`);
    const page = path.slice(0, -1);
    return page && has(`${page}.html`) ? send(page, `${page}.html`) : missing();
  }
  if (path.endsWith("/index.html") && has(path)) return send(path.slice(0, -"index.html".length), path);
  if (has(`${path}.html`)) return send(path, `${path}.html`);
  if (path.endsWith(".html") && has(path)) return send(path.slice(0, -".html".length), path);
  if (has(path)) return { status: 200, file: join(root, path) };
  return has(`${path}/index.html`) ? send(`${path}/`, `${path}/index.html`) : missing();
}
