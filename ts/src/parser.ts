/**
 * Recursive-descent parser for the JSONPath query language.
 *
 * Grammar (informal):
 *
 *   query        := '$' segment*
 *   segment      := child-segment | descendant-segment
 *   child-segment:= '.' ( name | '*' ) | '[' bracketed ']'
 *   descendant   := '..' ( name | '*' | '[' bracketed ']' )
 *   bracketed    := selector ( ',' selector )*
 *   selector     := name-sel | index-or-slice | wildcard | filter
 *   filter       := '?' '(' expr ')'  |  '?' expr
 *   expr         := or-expr
 *   or-expr      := and-expr ( '||' and-expr )*
 *   and-expr     := not-expr ( '&&' not-expr )*
 *   not-expr     := '!' not-expr | comparison
 *   comparison   := operand ( op operand )?
 *   operand      := literal | path | function
 *
 * The parser is shared by both the query compiler and the filter-expression
 * compiler (filters embed relative `@` paths and absolute `$` paths).
 */

import { LexError, Token, tokenize, TokenType } from "./lexer.js";
import {
  ComparisonOp,
  FilterExpr,
  Query,
  Segment,
  Selector,
} from "./types.js";

export class ParseError extends Error {
  constructor(
    message: string,
    public readonly pos: number,
  ) {
    super(`${message} (at position ${pos})`);
    this.name = "ParseError";
  }
}

const FUNCTIONS = new Set(["length", "count", "value"]);

class Parser {
  private tokens: Token[];
  private i = 0;

  constructor(input: string) {
    this.tokens = tokenize(input);
  }

  private peek(offset = 0): Token {
    return this.tokens[Math.min(this.i + offset, this.tokens.length - 1)];
  }

  private next(): Token {
    return this.tokens[this.i++];
  }

  private expect(type: TokenType): Token {
    const t = this.peek();
    if (t.type !== type) {
      throw new ParseError(
        `expected ${type} but found '${t.value || t.type}'`,
        t.pos,
      );
    }
    return this.next();
  }

  private atEnd(): boolean {
    return this.peek().type === "eof";
  }

  // -- query ---------------------------------------------------------------

  parseQuery(): Query {
    this.expect("root");
    const segments = this.parseSegments();
    if (!this.atEnd()) {
      const t = this.peek();
      throw new ParseError(`unexpected token '${t.value || t.type}'`, t.pos);
    }
    return { kind: "query", segments };
  }

  private parseSegments(): Segment[] {
    const segments: Segment[] = [];
    for (;;) {
      const t = this.peek();
      if (t.type === "dot") {
        this.next();
        segments.push(this.parseDotSegment());
      } else if (t.type === "dotdot") {
        this.next();
        segments.push(this.parseDescendantSegment());
      } else if (t.type === "lbracket") {
        this.next();
        const selectors = this.parseBracketed();
        this.expect("rbracket");
        segments.push({ kind: "child", selectors });
      } else {
        break;
      }
    }
    return segments;
  }

  /** Parse the part after a single `.` — either `name` or `*`. */
  private parseDotSegment(): Segment {
    const t = this.peek();
    if (t.type === "name") {
      this.next();
      return { kind: "child", selectors: [{ kind: "name", name: t.value }] };
    }
    if (t.type === "star") {
      this.next();
      return { kind: "child", selectors: [{ kind: "wildcard" }] };
    }
    throw new ParseError(
      `expected name or '*' after '.' but found '${t.value || t.type}'`,
      t.pos,
    );
  }

  /** Parse the part after `..` — `name`, `*`, or a `[...]` group. */
  private parseDescendantSegment(): Segment {
    const t = this.peek();
    if (t.type === "name") {
      this.next();
      return {
        kind: "descendant",
        selectors: [{ kind: "name", name: t.value }],
      };
    }
    if (t.type === "star") {
      this.next();
      return { kind: "descendant", selectors: [{ kind: "wildcard" }] };
    }
    if (t.type === "lbracket") {
      this.next();
      const selectors = this.parseBracketed();
      this.expect("rbracket");
      return { kind: "descendant", selectors };
    }
    throw new ParseError(
      `expected name, '*' or '[' after '..' but found '${t.value || t.type}'`,
      t.pos,
    );
  }

  // -- bracketed selectors -------------------------------------------------

  private parseBracketed(): Selector[] {
    const selectors: Selector[] = [this.parseSelector()];
    while (this.peek().type === "comma") {
      this.next();
      selectors.push(this.parseSelector());
    }
    return selectors;
  }

  private parseSelector(): Selector {
    const t = this.peek();
    switch (t.type) {
      case "star":
        this.next();
        return { kind: "wildcard" };
      case "string":
        this.next();
        return { kind: "name", name: t.value };
      case "question":
        this.next();
        return this.parseFilterSelector();
      case "number":
      case "colon":
        return this.parseIndexOrSlice();
      default:
        throw new ParseError(
          `unexpected token '${t.value || t.type}' in bracket selector`,
          t.pos,
        );
    }
  }

  private parseFilterSelector(): Selector {
    // Accept both `?(expr)` and `?expr`.
    let parenWrapped = false;
    if (this.peek().type === "lparen") {
      this.next();
      parenWrapped = true;
    }
    const expr = this.parseExpr();
    if (parenWrapped) this.expect("rparen");
    return { kind: "filter", expr };
  }

  /**
   * Parse either a single index `[3]` / `[-1]` or a slice `[start:end:step]`.
   * Any of the three slice components may be omitted.
   */
  private parseIndexOrSlice(): Selector {
    const first = this.maybeNumber();
    if (this.peek().type !== "colon") {
      if (first === null) {
        const t = this.peek();
        throw new ParseError(`expected index or slice`, t.pos);
      }
      return { kind: "index", index: first };
    }
    // It's a slice.
    this.expect("colon");
    const end = this.maybeNumber();
    let step: number | null = null;
    if (this.peek().type === "colon") {
      this.next();
      step = this.maybeNumber();
    }
    return { kind: "slice", start: first, end, step };
  }

  private maybeNumber(): number | null {
    const t = this.peek();
    if (t.type === "number") {
      this.next();
      if (!Number.isInteger(t.num)) {
        throw new ParseError(`array index must be an integer`, t.pos);
      }
      return t.num as number;
    }
    return null;
  }

  // -- filter expressions --------------------------------------------------

  private parseExpr(): FilterExpr {
    return this.parseOr();
  }

  private parseOr(): FilterExpr {
    let left = this.parseAnd();
    while (this.peek().type === "or") {
      this.next();
      const right = this.parseAnd();
      left = { kind: "logical", op: "||", left, right };
    }
    return left;
  }

  private parseAnd(): FilterExpr {
    let left = this.parseNot();
    while (this.peek().type === "and") {
      this.next();
      const right = this.parseNot();
      left = { kind: "logical", op: "&&", left, right };
    }
    return left;
  }

  private parseNot(): FilterExpr {
    if (this.peek().type === "bang") {
      this.next();
      const operand = this.parseNot();
      return { kind: "not", operand };
    }
    return this.parseComparison();
  }

  private parseComparison(): FilterExpr {
    const left = this.parsePrimary();
    const t = this.peek();
    if (t.type === "op") {
      this.next();
      const right = this.parsePrimary();
      return {
        kind: "comparison",
        op: t.value as ComparisonOp,
        left,
        right,
      };
    }
    return left;
  }

  /** Parse a single operand: literal, path, function call, or `( expr )`. */
  private parsePrimary(): FilterExpr {
    const t = this.peek();
    switch (t.type) {
      case "lparen": {
        this.next();
        const inner = this.parseExpr();
        this.expect("rparen");
        return inner;
      }
      case "number":
        this.next();
        return { kind: "literal", value: t.num as number };
      case "string":
        this.next();
        return { kind: "literal", value: t.value };
      case "true":
        this.next();
        return { kind: "literal", value: true };
      case "false":
        this.next();
        return { kind: "literal", value: false };
      case "null":
        this.next();
        return { kind: "literal", value: null };
      case "current":
        this.next();
        return { kind: "path", root: "@", segments: this.parseSegments() };
      case "root":
        this.next();
        return { kind: "path", root: "$", segments: this.parseSegments() };
      case "name": {
        // Function call.
        const name = t.value;
        if (!FUNCTIONS.has(name)) {
          throw new ParseError(`unknown function '${name}'`, t.pos);
        }
        this.next();
        this.expect("lparen");
        const args: FilterExpr[] = [];
        if (this.peek().type !== "rparen") {
          args.push(this.parseExpr());
          while (this.peek().type === "comma") {
            this.next();
            args.push(this.parseExpr());
          }
        }
        this.expect("rparen");
        return { kind: "function", name, args };
      }
      default:
        throw new ParseError(
          `unexpected token '${t.value || t.type}' in expression`,
          t.pos,
        );
    }
  }
}

/** Compile a query string into an AST. Throws {@link ParseError} on failure. */
export function parse(input: string): Query {
  try {
    return new Parser(input).parseQuery();
  } catch (err) {
    if (err instanceof LexError) {
      throw new ParseError(err.message.replace(/ \(at position \d+\)$/, ""), err.pos);
    }
    throw err;
  }
}
