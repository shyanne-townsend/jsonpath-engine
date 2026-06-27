/**
 * Evaluator for the JSONPath engine — THE STUBBED CORE.
 *
 * This module walks a compiled {@link Query} AST over a JSON document and
 * produces a list of result {@link Node}s. It also contains the filter engine
 * (comparisons, boolean logic, functions) used by `[?(...)]` selectors.
 *
 * ────────────────────────────────────────────────────────────────────────
 *  IMPLEMENTATION STATUS: STUBBED. Every function below throws
 *  `Error("not implemented")`. The complete implementation lives on the
 *  `solution` branch. See TASK.md for the acceptance criteria.
 * ────────────────────────────────────────────────────────────────────────
 *
 * The public entry points (`evaluate`, `query`, `queryValues`) and all helper
 * signatures are stable: implement their bodies without changing the exported
 * shapes, and the full TS + Python conformance suites will pass.
 */

import {
  FilterExpr,
  Json,
  MaybeValue,
  Node,
  Query,
  Segment,
  Selector,
} from "./types.js";

/**
 * Internal helper used by every stub below. It "consumes" its arguments (so the
 * strict `noUnusedParameters` check passes on `main`) and then throws. The
 * complete implementation on the `solution` branch replaces each stub body.
 */
function notImplemented(..._args: unknown[]): never {
  throw new Error("not implemented");
}

/**
 * Evaluate a compiled query against a JSON document, returning the list of
 * matching nodes (value + normalized path) in document order.
 */
export function evaluate(ast: Query, root: Json): Node[] {
  return notImplemented(ast, root);
}

/**
 * Apply a list of segments to a starting set of nodes. Used both for the
 * top-level query and for relative/absolute paths embedded inside filters.
 *
 * @param segments  the segments to apply in order
 * @param nodes     the current working set of nodes
 * @param root      the document root (needed for absolute `$` paths in filters)
 */
export function applySegments(
  segments: Segment[],
  nodes: Node[],
  root: Json,
): Node[] {
  return notImplemented(segments, nodes, root);
}

/**
 * Apply a single segment (child or descendant) to one node, returning the
 * nodes it produces.
 */
export function applySegment(segment: Segment, node: Node, root: Json): Node[] {
  return notImplemented(segment, node, root);
}

/**
 * Apply a single selector to one node, returning the nodes it produces.
 * Handles name, index, wildcard, slice, and filter selectors.
 */
export function applySelector(
  selector: Selector,
  node: Node,
  root: Json,
): Node[] {
  return notImplemented(selector, node, root);
}

/**
 * Resolve the start/end/step of an array slice against an array of the given
 * length, returning the concrete list of indices to select, honoring negative
 * bounds and negative steps exactly like Python slicing semantics.
 */
export function sliceIndices(
  length: number,
  start: number | null,
  end: number | null,
  step: number | null,
): number[] {
  return notImplemented(length, start, end, step);
}

/**
 * Collect a node and all of its descendants in document order (pre-order),
 * used to implement recursive-descent (`..`) segments.
 */
export function descendants(node: Node): Node[] {
  return notImplemented(node);
}

/**
 * Evaluate a filter expression against the current item `@` (the candidate
 * node being tested) and document root `$`, returning a boolean.
 */
export function evalFilter(expr: FilterExpr, current: Node, root: Json): boolean {
  return notImplemented(expr, current, root);
}

/**
 * Evaluate a filter operand to a single value, the {@link NOTHING} sentinel
 * (when a path matches nothing or matches multiple nodes in a comparison
 * context), used by comparisons and functions.
 */
export function evalOperand(
  expr: FilterExpr,
  current: Node,
  root: Json,
): MaybeValue {
  return notImplemented(expr, current, root);
}

// ---------------------------------------------------------------------------
// Convenience wrappers (these delegate to the stubbed core and therefore also
// fail until the core is implemented — but their shapes are part of the spec).
// ---------------------------------------------------------------------------

/** Parse-free convenience: evaluate a pre-compiled query, returning nodes. */
export function query(ast: Query, root: Json): Node[] {
  return evaluate(ast, root);
}

/** Like {@link query} but returns just the matched values. */
export function queryValues(ast: Query, root: Json): Json[] {
  return evaluate(ast, root).map((n) => n.value);
}
