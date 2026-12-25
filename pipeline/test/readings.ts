/** Invented package readings for tests; no real app's manifest is used. */
import type { CurrentReading, EarlierReading, PackageInterfaces, PackageSurfaces, RequestedPermission } from "../../schema/package-reading.ts";

export interface FakeReading {
  pkg?: string;
  /** `owner/name` of the repository whose release holds the file; without it the file is F-Droid's. */
  slug?: string;
  file?: string;
  version?: string;
  readAt?: string;
  interfaces?: Partial<PackageInterfaces>;
}

export function earlierReading({ pkg = "org.example.app", slug, file = `${pkg}_1.apk`, version = "1.0", readAt = "2026-11-20T08:00:00.000Z", interfaces }: FakeReading = {}): EarlierReading {
  return {
    format: 1,
    evidence: "statically-discovered",
    source: slug ? { host: "github", url: `https://github.com/${slug}/releases/download/v1/${file}` } : { host: "fdroid", url: `https://f-droid.org/repo/${file}` },
    file: { name: file, sizeBytes: 100, sha256: null },
    readAt,
    package: pkg,
    version: { name: version, code: 1 },
    manifest: { sha256: "a".repeat(64), sizeBytes: 10 },
    transfer: { requests: 3, bytes: 900 },
    interfaces: { tiles: [], taskerPlugin: [], shareTargets: [], links: [], actions: [], shizuku: { permission: false, provider: false }, ...interfaces },
  };
}

export function reading({ surfaces, permissions = [], applicationEnabled = null, ...rest }: FakeReading & { surfaces?: Partial<PackageSurfaces>; permissions?: RequestedPermission[]; applicationEnabled?: CurrentReading["applicationEnabled"] } = {}): CurrentReading {
  return {
    ...earlierReading(rest),
    format: 2,
    surfaces: { widgets: [], shortcuts: [], home: [], wallpapers: [], keyboards: [], autofill: [], textActions: [], television: [], car: false, ...surfaces },
    permissions,
    applicationEnabled,
  };
}
