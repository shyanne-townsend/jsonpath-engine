import { describe, expect, it } from "vitest";
import { LexError, tokenize } from "../src/lexer.js";

function types(input: string): string[] {
  return tokenize(input).map((t) => t.type);
}

describe("lexer", () => {
  it("tokenizes a simple path", () => {
    expect(types("$.store.book")).toEqual([
      "root",
      "dot",
      "name",
      "dot",
      "name",
      "eof",
    ]);
  });

  it("distinguishes dot and dotdot", () => {
    expect(types("$..a")).toEqual(["root", "dotdot", "name", "eof"]);
  });

  it("tokenizes brackets and indices", () => {
    expect(types("$[0]")).toEqual(["root", "lbracket", "number", "rbracket", "eof"]);
  });

  it("reads negative numbers", () => {
    const toks = tokenize("$[-3]");
    const num = toks.find((t) => t.type === "number");
    expect(num?.num).toBe(-3);
  });

  it("reads decimal and exponent numbers", () => {
    const toks = tokenize("3.14 1e3 -2.5e-1");
    const nums = toks.filter((t) => t.type === "number").map((t) => t.num);
    expect(nums).toEqual([3.14, 1000, -0.25]);
  });

  it("reads single and double quoted strings", () => {
    const a = tokenize("'hi'")[0];
    const b = tokenize('"hi"')[0];
    expect(a.type).toBe("string");
    expect(a.value).toBe("hi");
    expect(b.value).toBe("hi");
  });

  it("handles escapes in strings", () => {
    const t = tokenize("'a\\n\\t\\'b'")[0];
    expect(t.value).toBe("a\n\t'b");
  });

  it("handles unicode escapes", () => {
    const t = tokenize("'\\u0041'")[0];
    expect(t.value).toBe("A");
  });

  it("tokenizes comparison operators", () => {
    const ops = tokenize("== != < <= > >=")
      .filter((t) => t.type === "op")
      .map((t) => t.value);
    expect(ops).toEqual(["==", "!=", "<", "<=", ">", ">="]);
  });

  it("tokenizes logical operators and bang", () => {
    expect(types("&& || !")).toEqual(["and", "or", "bang", "eof"]);
  });

  it("recognizes keywords", () => {
    expect(types("true false null")).toEqual(["true", "false", "null", "eof"]);
  });

  it("recognizes filter punctuation", () => {
    expect(types("[?(@.x)]")).toEqual([
      "lbracket",
      "question",
      "lparen",
      "current",
      "dot",
      "name",
      "rparen",
      "rbracket",
      "eof",
    ]);
  });

  it("throws on unterminated string", () => {
    expect(() => tokenize("'abc")).toThrow(LexError);
  });

  it("throws on unexpected character", () => {
    expect(() => tokenize("$#")).toThrow(LexError);
  });

  it("records token positions", () => {
    const toks = tokenize("$.a");
    expect(toks[0].pos).toBe(0);
    expect(toks[1].pos).toBe(1);
    expect(toks[2].pos).toBe(2);
  });
});
