/**
 * A static file server for the site under test, standing in for the host the
 * site is published on: which file answers an address, and what redirects, is
 * `app/build/static-host.ts`. No header beyond the content type is added.
 *
 *   node serve.ts [--port 4322]
 */

import { createReadStream } from "node:fs";
import { createServer } from "node:http";
import { extname } from "node:path";
import { parseArgs } from "node:util";
import { hostAnswer } from "../../app/build/static-host.ts";
import { siteDir, siteReady } from "./site.ts";

const TYPES: Record<string, string> = {
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".mjs": "text/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".json": "application/json",
  ".webmanifest": "application/manifest+json",
  ".map": "application/json",
  ".svg": "image/svg+xml",
  ".png": "image/png",
  ".webp": "image/webp",
  ".ico": "image/x-icon",
  ".woff2": "font/woff2",
  ".woff": "font/woff",
  ".txt": "text/plain; charset=utf-8",
  ".xml": "application/xml; charset=utf-8",
  ".md": "text/markdown; charset=utf-8",
};

const { values } = parseArgs({ options: { port: { type: "string", default: "4322" } } });
const root = siteDir();
if (!siteReady(root)) {
  console.error(`no site to serve: ${root} has no index.html and data/version.json`);
  process.exit(1);
}

const server = createServer((request, response) => {
  const answer = hostAnswer(root, request.url ?? "/");
  if (answer.status === 307) {
    response.writeHead(307, { location: answer.location }).end();
    return;
  }
  if (answer.file === null) {
    response.writeHead(404, { "content-type": "text/plain" }).end("not found");
    return;
  }
  response.writeHead(answer.status, { "content-type": TYPES[extname(answer.file)] ?? "application/octet-stream" });
  createReadStream(answer.file).pipe(response);
});

server.listen(Number(values.port), "localhost", () => {
  console.log(`serving ${root} on port ${values.port}`);
});
