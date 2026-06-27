/**
 * Evaluator for the JSONPath engine — REFERENCE IMPLEMENTATION.
 *
 * This module walks a compiled {@link Query} AST over a JSON document and
 * produces a list of result {@link Node}s. It also contains the filter engine
 * (comparisons, boolean logic, functions) used by `[?(...)]` selectors.
 *
 * The semantics mirror the independent Python oracle in
 * `python/jsonpath_oracle/oracle.py`; both are validated against the shared
 * conformance suite.
 */

import {
  ComparisonOp,
  FilterExpr,
  Json,
  JsonObject,
  MaybeValue,
  Node,
  NOTHING,
  Query,
  Segment,
  Selector,
} from "./types.js";

function isObject(v: Json): v is JsonObject {
  return typeof v === "object" && v !== null && !Array.isArray(v);
}

function isArray(v: Json): v is Json[] {
  return Array.isArray(v);
}

/**
 * Evaluate a compiled query against a JSON document, returning the list of
 * matching nodes (value + normalized path) in document order.
 */
export function evaluate(ast: Query, root: Json): Node[] {
  const start: Node = { value: root, path: [] };
  return applySegments(ast.segments, [start], root);
}

/**
 * Apply a list of segments to a starting set of nodes. Used both for the
 * top-level query and for relative/absolute paths embedded inside filters.
 */
export function applySegments(
  segments: Segment[],
  nodes: Node[],
  root: Json,
): Node[] {
  let cur = nodes;
  for (const seg of segments) {
    const next: Node[] = [];
    for (const node of cur) {
      next.push(...applySegment(seg, node, root));
    }
    cur = next;
  }
  return cur;
}

/**
 * Apply a single segment (child or descendant) to one node, returning the
 * nodes it produces.
 */
export function applySegment(segment: Segment, node: Node, root: Json): Node[] {
  const base =
    segment.kind === "descendant" ? descendants(node) : [node];
  const out: Node[] = [];
  for (const n of base) {
    for (const sel of segment.selectors) {
      out.push(...applySelector(sel, n, root));
    }
  }
  return out;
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
  const { value, path } = node;
  const out: Node[] = [];

  switch (selector.kind) {
    case "name": {
      if (isObject(value) && Object.prototype.hasOwnProperty.call(value, selector.name)) {
        out.push({ value: value[selector.name], path: [...path, selector.name] });
      }
      break;
    }
    case "index": {
      if (isArray(value)) {
        let idx = selector.index;
        if (idx < 0) idx += value.length;
        if (idx >= 0 && idx < value.length) {
          out.push({ value: value[idx], path: [...path, idx] });
        }
      }
      break;
    }
    case "wildcard": {
      if (isArray(value)) {
        value.forEach((v, i) => out.push({ value: v, path: [...path, i] }));
      } else if (isObject(value)) {
        for (const k of Object.keys(value)) {
          out.push({ value: value[k], path: [...path, k] });
        }
      }
      break;
    }
    case "slice": {
      if (isArray(value)) {
        for (const i of sliceIndices(
          value.length,
          selector.start,
          selector.end,
          selector.step,
        )) {
          out.push({ value: value[i], path: [...path, i] });
        }
      }
      break;
    }
    case "filter": {
      for (const child of childNodes(node)) {
        if (evalFilter(selector.expr, child, root)) {
          out.push(child);
        }
      }
      break;
    }
  }
  return out;
}

/** Enumerate the immediate child nodes (array elements / object values). */
function childNodes(node: Node): Node[] {
  const { value, path } = node;
  const out: Node[] = [];
  if (isArray(value)) {
    value.forEach((v, i) => out.push({ value: v, path: [...path, i] }));
  } else if (isObject(value)) {
    for (const k of Object.keys(value)) {
      out.push({ value: value[k], path: [...path, k] });
    }
  }
  return out;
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
  const s = step ?? 1;
  if (s === 0) return [];

  // Mirror CPython's slice.indices(length): clamp lower/upper bounds depending
  // on the sign of the step, using sensible defaults for omitted bounds.
  let lower: number;
  let upper: number;
  let i: number;

  if (s > 0) {
    lower = start === null ? 0 : clamp(start, length, 0, length);
    upper = end === null ? length : clamp(end, length, 0, length);
    const out: number[] = [];
    for (i = lower; i < upper; i += s) out.push(i);
    return out;
  } else {
    upper = start === null ? length - 1 : clamp(start, length, -1, length - 1);
    lower = end === null ? -1 : clamp(end, length, -1, length - 1);
    const out: number[] = [];
    for (i = upper; i > lower; i += s) out.push(i);
    return out;
  }
}

/** Resolve a possibly-negative bound and clamp it into `[low, high]`. */
function clamp(bound: number, length: number, low: number, high: number): number {
  let b = bound;
  if (b < 0) b += length;
  if (b < low) b = low;
  if (b > high) b = high;
  return b;
}

/**
 * Collect a node and all of its descendants in document order (pre-order),
 * used to implement recursive-descent (`..`) segments.
 */
export function descendants(node: Node): Node[] {
  const out: Node[] = [node];
  const { value, path } = node;
  if (isArray(value)) {
    value.forEach((v, i) => {
      out.push(...descendants({ value: v, path: [...path, i] }));
    });
  } else if (isObject(value)) {
    for (const k of Object.keys(value)) {
      out.push(...descendants({ value: value[k], path: [...path, k] }));
    }
  }
  return out;
}

/**
 * Evaluate a filter expression against the current item `@` (the candidate
 * node being tested) and document root `$`, returning a boolean.
 */
export function evalFilter(expr: FilterExpr, current: Node, root: Json): boolean {
  switch (expr.kind) {
    case "logical":
      if (expr.op === "&&") {
        return (
          evalFilter(expr.left, current, root) &&
          evalFilter(expr.right, current, root)
        );
      }
      return (
        evalFilter(expr.left, current, root) ||
        evalFilter(expr.right, current, root)
      );
    case "not":
      return !evalFilter(expr.operand, current, root);
    case "comparison": {
      const left = evalOperand(expr.left, current, root);
      const right = evalOperand(expr.right, current, root);
      return compare(expr.op, left, right);
    }
    case "path":
      // Existence test: the path matches at least one node.
      return resolvePath(expr, current, root).length > 0;
    case "function": {
      const v = evalFunction(expr, current, root);
      if (v === NOTHING) return false;
      return truthy(v);
    }
    case "literal":
      return truthy(expr.value);
  }
}

function truthy(v: Json): boolean {
  if (v === null) return false;
  if (typeof v === "boolean") return v;
  if (typeof v === "number") return v !== 0;
  if (typeof v === "string") return v.length > 0;
  return true; // arrays and objects are truthy
}

/** Resolve a `@`/`$` path expression to a list of nodes. */
function resolvePath(
  expr: Extract<FilterExpr, { kind: "path" }>,
  current: Node,
  root: Json,
): Node[] {
  const start: Node = expr.root === "$" ? { value: root, path: [] } : current;
  return applySegments(expr.segments, [start], root);
}

/**
 * Evaluate a filter operand to a single value or the {@link NOTHING} sentinel
 * (when a path matches zero or more than one node).
 */
export function evalOperand(
  expr: FilterExpr,
  current: Node,
  root: Json,
): MaybeValue {
  switch (expr.kind) {
    case "literal":
      return expr.value;
    case "path": {
      const nodes = resolvePath(expr, current, root);
      return nodes.length === 1 ? nodes[0].value : NOTHING;
    }
    case "function":
      return evalFunction(expr, current, root);
    default:
      // Comparisons / logical expressions used as operands yield booleans.
      return evalFilter(expr, current, root);
  }
}

function evalFunction(
  expr: Extract<FilterExpr, { kind: "function" }>,
  current: Node,
  root: Json,
): MaybeValue {
  switch (expr.name) {
    case "length": {
      const v = evalOperand(expr.args[0], current, root);
      if (v === NOTHING) return NOTHING;
      if (typeof v === "string") return v.length;
      if (isArray(v)) return v.length;
      if (isObject(v)) return Object.keys(v).length;
      return NOTHING;
    }
    case "count": {
      const arg = expr.args[0];
      if (arg.kind === "path") {
        return resolvePath(arg, current, root).length;
      }
      const v = evalOperand(arg, current, root);
      return v === NOTHING ? 0 : 1;
    }
    case "value": {
      const arg = expr.args[0];
      if (arg.kind === "path") {
        const nodes = resolvePath(arg, current, root);
        return nodes.length === 1 ? nodes[0].value : NOTHING;
      }
      return evalOperand(arg, current, root);
    }
    default:
      return NOTHING;
  }
}

function isNumber(v: MaybeValue): v is number {
  return typeof v === "number";
}

function isBoolean(v: MaybeValue): v is boolean {
  return typeof v === "boolean";
}

/** Compare two operand values under JSONPath comparison semantics. */
function compare(op: ComparisonOp, left: MaybeValue, right: MaybeValue): boolean {
  const leftNothing = left === NOTHING;
  const rightNothing = right === NOTHING;

  if (leftNothing || rightNothing) {
    if (op === "==") return leftNothing && rightNothing;
    if (op === "!=") return !(leftNothing && rightNothing);
    return false;
  }

  if (op === "==") return valuesEqual(left, right);
  if (op === "!=") return !valuesEqual(left, right);

  // Ordering: only numbers-vs-numbers or strings-vs-strings.
  if (isBoolean(left) || isBoolean(right)) return false;
  if (isNumber(left) && isNumber(right)) {
    return orderNumbers(op, left, right);
  }
  if (typeof left === "string" && typeof right === "string") {
    return orderCompare(op, left < right, left <= right, left > right, left >= right);
  }
  return false;
}

function orderNumbers(op: ComparisonOp, a: number, b: number): boolean {
  return orderCompare(op, a < b, a <= b, a > b, a >= b);
}

function orderCompare(
  op: ComparisonOp,
  lt: boolean,
  le: boolean,
  gt: boolean,
  ge: boolean,
): boolean {
  switch (op) {
    case "<":
      return lt;
    case "<=":
      return le;
    case ">":
      return gt;
    case ">=":
      return ge;
    default:
      return false;
  }
}

/** Structural equality with booleans distinct from numbers. */
function valuesEqual(a: Json, b: Json): boolean {
  if (typeof a === "boolean" || typeof b === "boolean") {
    return typeof a === "boolean" && typeof b === "boolean" && a === b;
  }
  if (typeof a === "number" && typeof b === "number") {
    return a === b;
  }
  if (a === null || b === null) {
    return a === null && b === null;
  }
  if (typeof a === "string" && typeof b === "string") {
    return a === b;
  }
  if (isArray(a) && isArray(b)) {
    return a.length === b.length && a.every((x, i) => valuesEqual(x, b[i]));
  }
  if (isObject(a) && isObject(b)) {
    const ka = Object.keys(a);
    const kb = Object.keys(b);
    if (ka.length !== kb.length) return false;
    return ka.every(
      (k) => Object.prototype.hasOwnProperty.call(b, k) && valuesEqual(a[k], b[k]),
    );
  }
  return false;
}

// ---------------------------------------------------------------------------
// Convenience wrappers.
// ---------------------------------------------------------------------------

/** Parse-free convenience: evaluate a pre-compiled query, returning nodes. */
export function query(ast: Query, root: Json): Node[] {
  return evaluate(ast, root);
}

/** Like {@link query} but returns just the matched values. */
export function queryValues(ast: Query, root: Json): Json[] {
  return evaluate(ast, root).map((n) => n.value);
}
