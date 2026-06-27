/**
 * Helpers for rendering result-node locations as normalized JSONPath strings.
 *
 * A normalized path uses bracket notation throughout, e.g.
 * `$['store']['book'][0]['title']`. This format is unambiguous and is what the
 * conformance suite uses when it asserts on paths (rather than values).
 */

import { PathComponent } from "./types.js";

/** Render a list of path components as a normalized JSONPath string. */
export function toNormalizedPath(components: PathComponent[]): string {
  let out = "$";
  for (const c of components) {
    if (typeof c === "number") {
      out += `[${c}]`;
    } else {
      out += `['${escapeKey(c)}']`;
    }
  }
  return out;
}

function escapeKey(key: string): string {
  return key.replace(/\\/g, "\\\\").replace(/'/g, "\\'");
}
