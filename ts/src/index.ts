/**
 * Public API for the JSONPath engine.
 *
 * Typical usage:
 *
 * ```ts
 * import { compile, queryPaths } from "jsonpath-engine";
 *
 * const q = compile("$.store.book[?(@.price < 10)].title");
 * const titles = q.values(document);
 * ```
 */

import { evaluate } from "./evaluator.js";
import { parse } from "./parser.js";
import { toNormalizedPath } from "./path.js";
import { Json, Node, Query } from "./types.js";

export * from "./types.js";
export { parse, ParseError } from "./parser.js";
export { tokenize, LexError } from "./lexer.js";
export { evaluate } from "./evaluator.js";
export { toNormalizedPath } from "./path.js";

/**
 * A compiled query. Holds the parsed AST and offers ergonomic methods for
 * running it against documents.
 */
export class CompiledQuery {
  constructor(public readonly ast: Query) {}

  /** Run the query, returning full result nodes (value + path). */
  nodes(root: Json): Node[] {
    return evaluate(this.ast, root);
  }

  /** Run the query, returning just the matched values. */
  values(root: Json): Json[] {
    return this.nodes(root).map((n) => n.value);
  }

  /** Run the query, returning normalized path strings for each match. */
  paths(root: Json): string[] {
    return this.nodes(root).map((n) => toNormalizedPath(n.path));
  }
}

/** Compile a query string into a reusable {@link CompiledQuery}. */
export function compile(queryString: string): CompiledQuery {
  return new CompiledQuery(parse(queryString));
}

/** One-shot helper: compile and run, returning values. */
export function queryValues(queryString: string, root: Json): Json[] {
  return compile(queryString).values(root);
}

/** One-shot helper: compile and run, returning normalized path strings. */
export function queryPaths(queryString: string, root: Json): string[] {
  return compile(queryString).paths(root);
}
