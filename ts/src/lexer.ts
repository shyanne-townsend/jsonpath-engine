/**
 * Lexer for the JSONPath query language.
 *
 * Converts a raw query string into a flat list of {@link Token}s consumed by
 * the parser. The lexer is intentionally permissive about whitespace and tracks
 * source positions so the parser can produce useful error messages.
 */

export type TokenType =
  | "root" // $
  | "current" // @
  | "dot" // .
  | "dotdot" // ..
  | "star" // *
  | "lbracket" // [
  | "rbracket" // ]
  | "lparen" // (
  | "rparen" // )
  | "comma" // ,
  | "colon" // :
  | "question" // ?
  | "bang" // !
  | "name" // bareword identifier (object key / function name)
  | "string" // quoted string literal
  | "number" // numeric literal
  | "true"
  | "false"
  | "null"
  | "op" // comparison operator: == != < <= > >=
  | "and" // &&
  | "or" // ||
  | "eof";

export interface Token {
  type: TokenType;
  /** The literal text or decoded value of the token. */
  value: string;
  /** Numeric value, present only for number tokens. */
  num?: number;
  /** Zero-based index into the source where this token starts. */
  pos: number;
}

export class LexError extends Error {
  constructor(
    message: string,
    public readonly pos: number,
  ) {
    super(`${message} (at position ${pos})`);
    this.name = "LexError";
  }
}

const NAME_START = /[A-Za-z_]/;
const NAME_CHAR = /[A-Za-z0-9_]/;

/** Tokenize a query string into a list of tokens ending with an `eof` token. */
export function tokenize(input: string): Token[] {
  const tokens: Token[] = [];
  let i = 0;
  const n = input.length;

  const push = (type: TokenType, value: string, pos: number, num?: number) => {
    if (num === undefined) {
      tokens.push({ type, value, pos });
    } else {
      tokens.push({ type, value, pos, num });
    }
  };

  while (i < n) {
    const ch = input[i];
    const start = i;

    // Whitespace
    if (ch === " " || ch === "\t" || ch === "\n" || ch === "\r") {
      i++;
      continue;
    }

    switch (ch) {
      case "$":
        push("root", "$", start);
        i++;
        continue;
      case "@":
        push("current", "@", start);
        i++;
        continue;
      case ".":
        if (input[i + 1] === ".") {
          push("dotdot", "..", start);
          i += 2;
        } else {
          push("dot", ".", start);
          i++;
        }
        continue;
      case "*":
        push("star", "*", start);
        i++;
        continue;
      case "[":
        push("lbracket", "[", start);
        i++;
        continue;
      case "]":
        push("rbracket", "]", start);
        i++;
        continue;
      case "(":
        push("lparen", "(", start);
        i++;
        continue;
      case ")":
        push("rparen", ")", start);
        i++;
        continue;
      case ",":
        push("comma", ",", start);
        i++;
        continue;
      case ":":
        push("colon", ":", start);
        i++;
        continue;
      case "?":
        push("question", "?", start);
        i++;
        continue;
      case "!":
        if (input[i + 1] === "=") {
          push("op", "!=", start);
          i += 2;
        } else {
          push("bang", "!", start);
          i++;
        }
        continue;
      case "=":
        if (input[i + 1] === "=") {
          push("op", "==", start);
          i += 2;
          continue;
        }
        throw new LexError(`unexpected character '='`, start);
      case "<":
        if (input[i + 1] === "=") {
          push("op", "<=", start);
          i += 2;
        } else {
          push("op", "<", start);
          i++;
        }
        continue;
      case ">":
        if (input[i + 1] === "=") {
          push("op", ">=", start);
          i += 2;
        } else {
          push("op", ">", start);
          i++;
        }
        continue;
      case "&":
        if (input[i + 1] === "&") {
          push("and", "&&", start);
          i += 2;
          continue;
        }
        throw new LexError(`unexpected character '&'`, start);
      case "|":
        if (input[i + 1] === "|") {
          push("or", "||", start);
          i += 2;
          continue;
        }
        throw new LexError(`unexpected character '|'`, start);
      case '"':
      case "'": {
        const { value, next } = readString(input, i, ch);
        push("string", value, start);
        i = next;
        continue;
      }
    }

    // Numbers (with optional leading minus, fraction, exponent).
    if (ch === "-" || isDigit(ch)) {
      const { text, value, next } = readNumber(input, i);
      push("number", text, start, value);
      i = next;
      continue;
    }

    // Barewords / keywords.
    if (NAME_START.test(ch)) {
      let j = i + 1;
      while (j < n && NAME_CHAR.test(input[j])) j++;
      const word = input.slice(i, j);
      if (word === "true") push("true", word, start);
      else if (word === "false") push("false", word, start);
      else if (word === "null") push("null", word, start);
      else push("name", word, start);
      i = j;
      continue;
    }

    throw new LexError(`unexpected character '${ch}'`, start);
  }

  tokens.push({ type: "eof", value: "", pos: n });
  return tokens;
}

function isDigit(ch: string): boolean {
  return ch >= "0" && ch <= "9";
}

function readNumber(
  input: string,
  start: number,
): { text: string; value: number; next: number } {
  let i = start;
  const n = input.length;
  if (input[i] === "-") i++;
  while (i < n && isDigit(input[i])) i++;
  if (input[i] === ".") {
    i++;
    while (i < n && isDigit(input[i])) i++;
  }
  if (input[i] === "e" || input[i] === "E") {
    i++;
    if (input[i] === "+" || input[i] === "-") i++;
    while (i < n && isDigit(input[i])) i++;
  }
  const text = input.slice(start, i);
  const value = Number(text);
  if (Number.isNaN(value)) {
    throw new LexError(`invalid number '${text}'`, start);
  }
  return { text, value, next: i };
}

function readString(
  input: string,
  start: number,
  quote: string,
): { value: string; next: number } {
  let i = start + 1;
  const n = input.length;
  let out = "";
  while (i < n) {
    const ch = input[i];
    if (ch === "\\") {
      const esc = input[i + 1];
      switch (esc) {
        case "n":
          out += "\n";
          break;
        case "t":
          out += "\t";
          break;
        case "r":
          out += "\r";
          break;
        case "b":
          out += "\b";
          break;
        case "f":
          out += "\f";
          break;
        case "/":
          out += "/";
          break;
        case "\\":
          out += "\\";
          break;
        case "'":
          out += "'";
          break;
        case '"':
          out += '"';
          break;
        case "u": {
          const hex = input.slice(i + 2, i + 6);
          if (!/^[0-9a-fA-F]{4}$/.test(hex)) {
            throw new LexError(`invalid unicode escape '\\u${hex}'`, i);
          }
          out += String.fromCharCode(parseInt(hex, 16));
          i += 4;
          break;
        }
        default:
          throw new LexError(`invalid escape '\\${esc ?? ""}'`, i);
      }
      i += 2;
      continue;
    }
    if (ch === quote) {
      return { value: out, next: i + 1 };
    }
    out += ch;
    i++;
  }
  throw new LexError(`unterminated string literal`, start);
}
