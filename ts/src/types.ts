/**
 * Core type definitions for the JSONPath engine.
 *
 * The engine operates over arbitrary JSON values. A query is compiled into an
 * abstract syntax tree (AST) of {@link Segment}s, each of which contains one or
 * more {@link Selector}s. Evaluating the AST against a JSON document yields a
 * list of {@link Node}s (value + normalized path location).
 */

/** Any JSON value the engine can operate over. */
export type Json =
  | null
  | boolean
  | number
  | string
  | Json[]
  | { [key: string]: Json };

/** A JSON object. */
export type JsonObject = { [key: string]: Json };

/**
 * A path component identifying a location inside a JSON document. Object keys
 * are represented as strings; array indices as numbers.
 */
export type PathComponent = string | number;

/**
 * A result node produced by evaluation: the value found plus the location at
 * which it was found, expressed as a list of path components from the root.
 */
export interface Node {
  value: Json;
  path: PathComponent[];
}

// ---------------------------------------------------------------------------
// AST: selectors
// ---------------------------------------------------------------------------

/** Selects a single named child of an object: `.name` or `['name']`. */
export interface NameSelector {
  kind: "name";
  name: string;
}

/** Selects a single array element by index (may be negative): `[3]`, `[-1]`. */
export interface IndexSelector {
  kind: "index";
  index: number;
}

/** Selects all children of an object or array: `*` or `[*]`. */
export interface WildcardSelector {
  kind: "wildcard";
}

/** Selects a range of array elements: `[start:end:step]`. */
export interface SliceSelector {
  kind: "slice";
  start: number | null;
  end: number | null;
  step: number | null;
}

/** Selects children for which a filter expression evaluates truthy: `[?(...)]`. */
export interface FilterSelector {
  kind: "filter";
  expr: FilterExpr;
}

export type Selector =
  | NameSelector
  | IndexSelector
  | WildcardSelector
  | SliceSelector
  | FilterSelector;

// ---------------------------------------------------------------------------
// AST: segments
// ---------------------------------------------------------------------------

/**
 * A child segment applies its selectors to the immediate children of the
 * current nodes: `.a`, `[0]`, `[*]`, `['a','b']`, `[?(...)]`.
 */
export interface ChildSegment {
  kind: "child";
  selectors: Selector[];
}

/**
 * A descendant segment applies its selectors to the current nodes and all of
 * their descendants (recursive descent): `..a`, `..[*]`, `..[?(...)]`.
 */
export interface DescendantSegment {
  kind: "descendant";
  selectors: Selector[];
}

export type Segment = ChildSegment | DescendantSegment;

/** A compiled query: the root identifier `$` followed by a list of segments. */
export interface Query {
  kind: "query";
  segments: Segment[];
}

// ---------------------------------------------------------------------------
// AST: filter expressions
// ---------------------------------------------------------------------------

export type ComparisonOp = "==" | "!=" | "<" | "<=" | ">" | ">=";
export type LogicalOp = "&&" | "||";

/** A literal value appearing inside a filter: number, string, bool, or null. */
export interface LiteralExpr {
  kind: "literal";
  value: Json;
}

/**
 * A relative or absolute path used inside a filter. `$` refers to the document
 * root; `@` refers to the current item being filtered. A path that resolves to
 * exactly one node yields that node's value; one that resolves to zero nodes
 * yields the special "nothing" sentinel; multiple nodes yield "nothing" in
 * comparison context but are truthy in existence context.
 */
export interface PathExpr {
  kind: "path";
  /** Whether the path is rooted at `$` (absolute) or `@` (relative). */
  root: "$" | "@";
  segments: Segment[];
}

/** A comparison between two operands: `@.price < 10`. */
export interface ComparisonExpr {
  kind: "comparison";
  op: ComparisonOp;
  left: FilterExpr;
  right: FilterExpr;
}

/** A boolean combination of two sub-expressions: `a && b`, `a || b`. */
export interface LogicalExpr {
  kind: "logical";
  op: LogicalOp;
  left: FilterExpr;
  right: FilterExpr;
}

/** Logical negation: `!@.active`. */
export interface NotExpr {
  kind: "not";
  operand: FilterExpr;
}

/** A function call inside a filter: `length(@.tags)`, `count(@..book)`. */
export interface FunctionExpr {
  kind: "function";
  name: string;
  args: FilterExpr[];
}

export type FilterExpr =
  | LiteralExpr
  | PathExpr
  | ComparisonExpr
  | LogicalExpr
  | NotExpr
  | FunctionExpr;

/**
 * Sentinel representing "no value" — produced when a path inside a filter
 * matches nothing. It is distinct from JSON `null`.
 */
export const NOTHING = Symbol("nothing");
export type Nothing = typeof NOTHING;

/** A value that may be a concrete JSON value or the {@link NOTHING} sentinel. */
export type MaybeValue = Json | Nothing;
