# Task: implement the JSONPath evaluator core

The lexer, parser, type system, Python oracle, conformance suite, and the full
test suites are already in place. **Your job is to implement the stubbed
TypeScript evaluator in `ts/src/evaluator.ts`** so the whole TypeScript test
suite passes — without changing any exported function signatures.

This is a long-horizon task: the evaluator must correctly implement child and
descendant traversal, all selector kinds, Python-style slicing, and a complete
filter engine (comparisons, boolean logic, existence, and functions), matching
the shared conformance suite that the Python oracle already validates.

## Starting state

On `main`:

- `npm run typecheck` — **passes**
- `npm test` — **fails** (every function in `evaluator.ts` throws
  `Error("not implemented")`)
- `python -m pytest` — **passes** (validates the conformance expectations
  against the independent oracle; does not touch the TS engine)

## What to implement

All in `ts/src/evaluator.ts`. The signatures are fixed; replace the stub bodies.

1. **`evaluate(ast, root)`** — entry point. Start from a single root node
   `{ value: root, path: [] }` and apply each segment in order. Return the final
   list of nodes in document order.

2. **`applySegments(segments, nodes, root)`** — fold the segments over a working
   set of nodes. Used by `evaluate` and by filter paths (`@`/`$`).

3. **`applySegment(segment, node, root)`** — for a `child` segment apply each
   selector to the node's immediate children context; for a `descendant`
   segment first expand the node via `descendants(...)` and then apply the
   selectors to every collected node. Selectors within a segment are applied in
   order and their results concatenated (this is how unions and duplicates
   work).

4. **`applySelector(selector, node, root)`** — handle every selector kind:
   - `name`: object key lookup (no match → empty).
   - `index`: array index, negative counts from the end, out of range → empty.
   - `wildcard`: all array elements (in order) or all object values (in
     insertion order).
   - `slice`: use `sliceIndices(...)`.
   - `filter`: iterate the node's children (array elements or object values);
     keep those for which `evalFilter(expr, child, root)` is true.

5. **`sliceIndices(length, start, end, step)`** — replicate Python slice
   semantics: `step` defaults to 1; `step == 0` → empty; negative `step`
   reverses; negative/omitted bounds clamp exactly like `range(*slice(...).
   indices(length))`.

6. **`descendants(node)`** — pre-order (self first) traversal yielding the node
   and all descendants with correct paths.

7. **`evalFilter(expr, current, root)`** — boolean evaluation:
   - `logical` `&&` / `||` with short-circuiting,
   - `not`,
   - `comparison`: evaluate both operands via `evalOperand` and compare,
   - a bare `path` / `function` / `literal` in boolean position is an
     *existence/truthiness* test (a path is true iff it matches ≥ 1 node).

8. **`evalOperand(expr, current, root)`** — produce a single value or the
   `NOTHING` sentinel:
   - `literal` → its value,
   - `path` → the single matched value, or `NOTHING` if it matches zero or more
     than one node,
   - `function` → see below.

### Comparison semantics

- `==` / `!=` are defined for all values. If exactly one side is `NOTHING`, they
  are unequal; if both are `NOTHING`, they are equal.
- `<` `<=` `>` `>=` are only defined between two numbers or two strings; any
  other combination (including involving `NOTHING`, `null`, booleans, arrays,
  objects, or mixed types) is `false`.
- Booleans are distinct from numbers: `true` ≠ `1`, `false` ≠ `0`.

### Functions

- `length(x)` — string/array/object length; `NOTHING` if the argument is
  `NOTHING` or a scalar number/bool/null.
- `count(path)` — the number of nodes the path argument matches.
- `value(path)` — the single matched value, or `NOTHING`.

## Acceptance criteria

On the `solution` branch (your implementation):

- `npm run typecheck` passes.
- `npm test` passes — all of `ts/test/lexer.test.ts`, `parser.test.ts`,
  `evaluator.test.ts`, and `conformance.test.ts`.
- `python -m pytest` still passes.

Do **not**:

- change exported signatures in `evaluator.ts`, `index.ts`, or `types.ts`,
- modify the conformance suite to make tests pass,
- alter the lexer or parser (they are correct and fully tested).

## Hints

- The normalized-path expectations in `parser`/`evaluator` tests rely on the
  `path` components you attach to each node — append the object key (string) or
  array index (number) as you descend.
- The Python oracle in `python/jsonpath_oracle/oracle.py` is an independent
  implementation of the exact same semantics; use it as an executable spec when
  a conformance case is ambiguous.
