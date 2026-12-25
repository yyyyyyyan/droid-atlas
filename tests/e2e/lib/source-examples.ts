/**
 * What Obtainium should track, worked out by hand for one app of each kind:
 * what the catalog says of the app, and the answer. Neither the app nor
 * `links-oracle.ts` has a part in the answers, so the two cannot be wrong
 * together.
 */

import type { AtlasApp, GithubFacts } from "./catalog.ts";

export interface SourceExample {
  what: string;
  repo: AtlasApp["repo"];
  packages: string[];
  channels: AtlasApp["channels"];
  github: Partial<GithubFacts>;
  /** The address "Add to Obtainium" gives. */
  link: string;
  /** The package id in the exported file, or null where the app is left out as "Package id uncertain". */
  id: string | null;
}

const RELEASE = { tag: "v1", publishedAt: "2026-01-02T03:04:05Z", hasApk: true };
export const NO_FACTS: GithubFacts = { stars: 1, pushedAt: "2026-01-02T03:04:05Z", archived: false, movedTo: null, forkOf: null, release: RELEASE };

export const SOURCE_EXAMPLES: readonly SourceExample[] = [
  {
    what: "one app with one id: its releases, though a store lists it",
    repo: { host: "github", url: "https://github.com/example/plain", slug: "example/plain" },
    packages: ["org.example.plain"],
    channels: [{ type: "fdroid", pkg: "org.example.plain", variant: null, listed: true }],
    github: {},
    link: "https://github.com/example/plain",
    id: "org.example.plain",
  },
  {
    what: "an id that names one build, with a confirmed listing: the listing",
    repo: { host: "github", url: "https://github.com/example/build", slug: "example/build" },
    packages: ["org.example.build.fdroid"],
    channels: [{ type: "fdroid", pkg: "org.example.build.fdroid", variant: null, listed: true }],
    github: {},
    link: "https://f-droid.org/packages/org.example.build.fdroid",
    id: "org.example.build.fdroid",
  },
  {
    what: "a fork with a confirmed listing: the listing",
    repo: { host: "github", url: "https://github.com/example/fork", slug: "example/fork" },
    packages: ["org.example.fork"],
    channels: [{ type: "izzy", pkg: "org.example.fork", variant: null, listed: true }],
    github: { forkOf: "upstream/app" },
    link: "https://apt.izzysoft.de/fdroid/index/apk/org.example.fork",
    id: "org.example.fork",
  },
  {
    what: "a fork whose only listing is gone: the releases, and no entry in the file",
    repo: { host: "github", url: "https://github.com/example/delisted", slug: "example/delisted" },
    packages: ["org.example.delisted"],
    channels: [{ type: "fdroid", pkg: "org.example.delisted", variant: null, listed: false }],
    github: { forkOf: "upstream/app" },
    link: "https://github.com/example/delisted",
    id: null,
  },
  {
    what: "a shared repository with a confirmed listing: the listing",
    repo: { host: "github", url: "https://github.com/example/suite", slug: "example/suite", multiPackage: true },
    packages: ["org.example.mail"],
    channels: [{ type: "izzy", pkg: "org.example.mail", variant: null, listed: true }],
    github: {},
    link: "https://apt.izzysoft.de/fdroid/index/apk/org.example.mail",
    id: "org.example.mail",
  },
  {
    what: "a shared repository without one: the releases, and no entry in the file",
    repo: { host: "github", url: "https://github.com/example/pair", slug: "example/pair", multiPackage: true },
    packages: ["org.example.calendar"],
    channels: [],
    github: {},
    link: "https://github.com/example/pair",
    id: null,
  },
  {
    what: "a renamed repository: its releases at the new address",
    repo: { host: "github", url: "https://github.com/example/old-name", slug: "example/old-name" },
    packages: ["org.example.renamed"],
    channels: [],
    github: { movedTo: "example/new-name" },
    link: "https://github.com/example/new-name",
    id: "org.example.renamed",
  },
];
