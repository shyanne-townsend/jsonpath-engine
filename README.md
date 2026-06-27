# jsonpath-engine

A small **JSONPath-like query language** implemented as a polyglot project:

- a **TypeScript** engine (lexer → parser → evaluator) that runs queries over
  arbitrary JSON, and
- a **Python** reference oracle + conformance harness + CLI that independently
  validates the shared test suite.

Both sides consume the same JSON **conformance suite** (`fixtures/conformance.json`),
so the two implementations are held to identical expectations.

> This repository is a *stub + reference solution* exercise. On the `main`
> branch the TypeScript **evaluator core is stubbed** and its tests fail; a
> complete implementation lives on the `solution` branch where everything
> passes. See [`TASK.md`](./TASK.md).

---

## Query language

A query starts at the document root `$` and is a sequence of *segments*. Each
segment contains one or more *selectors*.

### Grammar (informal)

```
query        := '$' segment*
segment      := child-segment | descendant-segment
child-segment:= '.' ( NAME | '*' )
              | '[' selector ( ',' selector )* ']'
descendant   := '..' ( NAME | '*' | '[' selector ( ',' selector )* ']' )

selector     := NAME-in-quotes        ['key']
              | INT                    [3]   [-1]
              | '*'                    [*]
              | slice                  [start:end:step]
              | filter                 [?(expr)]   or   [?expr]

slice        := INT? ':' INT? ( ':' INT? )?

expr         := or
or           := and ( '||' and )*
and          := not ( '&&' not )*
not          := '!' not | comparison
comparison   := operand ( ('=='|'!='|'<'|'<='|'>'|'>=') operand )?
operand      := literal | path | function | '(' expr ')'
path         := ('@' | '$') segment*          @ = current item, $ = root
function     := ('length'|'count'|'value') '(' ( expr ( ',' expr )* )? ')'
literal      := STRING | NUMBER | 'true' | 'false' | 'null'
```

### Supported syntax

| Feature | Example | Meaning |
| --- | --- | --- |
| Root | `$` | the whole document |
| Child (dot) | `$.store.book` | named child access |
| Child (bracket) | `$['store']['book']` | quoted named child access |
| Index | `$.a[0]`, `$.a[-1]` | array element (negative counts from end) |
| Wildcard | `$.a[*]`, `$.a.*` | all children of array or object |
| Slice | `$.a[1:5]`, `$.a[::2]`, `$.a[::-1]` | Python-style `start:end:step` |
| Union | `$.a[0,2,4]`, `$['x','y']` | multiple selectors in one segment |
| Descendant | `$..price`, `$..[0]` | recursive descent |
| Filter | `$.book[?(@.price < 10)]` | keep children matching a predicate |
| Comparisons | `== != < <= > >=` | scalar comparisons |
| Boolean logic | `&&`, `\|\|`, `!` | combine predicates |
| Existence | `[?(@.isbn)]`, `[?(!@.isbn)]` | path matches at least one node |
| Functions | `length(@.tags)`, `count(@..book)`, `value(@.x)` | helpers in filters |
| Absolute refs in filters | `[?(@.price < $.expensive)]` | compare against the root |

Slices follow Python semantics exactly (including negative bounds, negative
steps, and an empty result when `step == 0`). Booleans are **not** equal to
numbers (`true != 1`).

---

## Components

### TypeScript engine (`ts/`)

```
ts/src/
  types.ts       AST + Node + Json type definitions
  lexer.ts       string → tokens
  parser.ts      tokens → query AST (and filter-expression AST)
  evaluator.ts   AST × JSON → result nodes   ← STUBBED on main
  path.ts        normalized JSONPath rendering
  index.ts       public API (compile / queryValues / queryPaths)
```

Public API:

```ts
import { compile, queryValues, queryPaths } from "jsonpath-engine";

const q = compile("$.store.book[?(@.price < 10)].title");
q.values(doc);   // matched values
q.paths(doc);    // ["$['store']['book'][0]['title']", ...]
q.nodes(doc);    // [{ value, path }, ...]

queryValues("$..author", doc);
```

Run:

```bash
npm install
npm run typecheck   # passes on every branch
npm test            # fails on main (stubs), passes on solution
npm run build       # emit dist/
```

### Python oracle + harness + CLI (`python/`)

```
python/jsonpath_oracle/
  oracle.py      independent reference evaluator
  suite.py       loader for the shared conformance suite
  cli.py         run a query against a JSON file
python/tests/    pytest suite (validates the conformance expectations)
```

The Python side is **complete** (not stubbed). Its tests validate that every
expected result in the conformance suite is what the independent oracle
produces — proving the expectations are correct before the TS engine is held to
them.

Run:

```bash
cd python
python -m pytest
```

CLI:

```bash
python -m jsonpath_oracle.cli '$.store.book[?(@.price < 10)].title' ../fixtures/bookstore.json
python -m jsonpath_oracle.cli --paths '$..author' ../fixtures/bookstore.json
echo '{"a":[1,2,3]}' | python -m jsonpath_oracle.cli '$.a[*]' -
```

---

## Conformance suite (interop)

`fixtures/conformance.json` is the shared contract. Each case:

```json
{
  "name": "filter price less than ten",
  "query": "$.store.book[?(@.price < 10)].title",
  "document": "bookstore",
  "expected": ["Sayings of the Century", "Moby Dick"]
}
```

`document` resolves through the suite's `documents` map to a JSON file under
`fixtures/`. The Python harness checks expectations against the oracle; the
TypeScript suite checks the same expectations against the engine.

---

## Layout

```
fixtures/        shared JSON documents + conformance suite
ts/src, ts/test  TypeScript engine + vitest tests
python/          Python oracle, harness, CLI, pytest tests
```

## License

MIT
