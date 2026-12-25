/**
 * What stands on a page whose part (`later.ts`) is not here yet: nothing,
 * since it is a moment at most, or that it could not be loaded.
 */

import { useEffect } from "preact/hooks";
import type { Later } from "./later.ts";

export function Waiting({ part }: { part: Later<unknown> }) {
  useEffect(() => void part.bring(), []);
  if (!part.failed.value) return null;
  return (
    <div class="status" role="alert">
      <div class="status-inner">
        <p class="status-title">This page could not be loaded</p>
        <div class="status-actions">
          <button type="button" class="btn btn-strong" onClick={() => window.location.reload()}>Reload</button>
        </div>
      </div>
    </div>
  );
}
