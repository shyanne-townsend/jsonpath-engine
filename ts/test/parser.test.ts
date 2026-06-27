import { describe, expect, it } from "vitest";
import { parse, ParseError } from "../src/parser.js";
import {
  ChildSegment,
  DescendantSegment,
  FilterSelector,
  SliceSelector,
} from "../src/types.js";

describe("parser", () => {
  it("parses the root identity", () => {
    const q = parse("$");
    expect(q.segments).toEqual([]);
  });

  it("parses dotted child segments", () => {
    const q = parse("$.a.b");
    expect(q.segments).toHaveLength(2);
    const s0 = q.segments[0] as ChildSegment;
    expect(s0.kind).toBe("child");
    expect(s0.selectors[0]).toEqual({ kind: "name", name: "a" });
  });

  it("parses wildcard child", () => {
    const q = parse("$.*");
    const s = q.segments[0] as ChildSegment;
    expect(s.selectors[0]).toEqual({ kind: "wildcard" });
  });

  it("parses bracket name selectors", () => {
    const q = parse("$['a']");
    const s = q.segments[0] as ChildSegment;
    expect(s.selectors[0]).toEqual({ kind: "name", name: "a" });
  });

  it("parses index selectors including negatives", () => {
    const q = parse("$[-2]");
    const s = q.segments[0] as ChildSegment;
    expect(s.selectors[0]).toEqual({ kind: "index", index: -2 });
  });

  it("parses unions", () => {
    const q = parse("$[0,1,'x']");
    const s = q.segments[0] as ChildSegment;
    expect(s.selectors).toHaveLength(3);
    expect(s.selectors[2]).toEqual({ kind: "name", name: "x" });
  });

  it("parses full slices", () => {
    const q = parse("$[1:5:2]");
    const sel = (q.segments[0] as ChildSegment).selectors[0] as SliceSelector;
    expect(sel).toEqual({ kind: "slice", start: 1, end: 5, step: 2 });
  });

  it("parses open-ended slices", () => {
    const sel = (parse("$[:3]").segments[0] as ChildSegment)
      .selectors[0] as SliceSelector;
    expect(sel).toEqual({ kind: "slice", start: null, end: 3, step: null });
    const sel2 = (parse("$[2:]").segments[0] as ChildSegment)
      .selectors[0] as SliceSelector;
    expect(sel2).toEqual({ kind: "slice", start: 2, end: null, step: null });
    const sel3 = (parse("$[::-1]").segments[0] as ChildSegment)
      .selectors[0] as SliceSelector;
    expect(sel3).toEqual({ kind: "slice", start: null, end: null, step: -1 });
  });

  it("parses descendant segments", () => {
    const q = parse("$..a");
    const s = q.segments[0] as DescendantSegment;
    expect(s.kind).toBe("descendant");
    expect(s.selectors[0]).toEqual({ kind: "name", name: "a" });
  });

  it("parses descendant with brackets", () => {
    const q = parse("$..[0]");
    const s = q.segments[0] as DescendantSegment;
    expect(s.kind).toBe("descendant");
    expect(s.selectors[0]).toEqual({ kind: "index", index: 0 });
  });

  it("parses a comparison filter", () => {
    const q = parse("$[?(@.price < 10)]");
    const sel = (q.segments[0] as ChildSegment).selectors[0] as FilterSelector;
    expect(sel.kind).toBe("filter");
    expect(sel.expr.kind).toBe("comparison");
  });

  it("parses filter without parentheses", () => {
    const q = parse("$[?@.x]");
    const sel = (q.segments[0] as ChildSegment).selectors[0] as FilterSelector;
    expect(sel.kind).toBe("filter");
    expect(sel.expr.kind).toBe("path");
  });

  it("parses boolean logic with precedence", () => {
    const q = parse("$[?(@.a == 1 || @.b == 2 && @.c == 3)]");
    const sel = (q.segments[0] as ChildSegment).selectors[0] as FilterSelector;
    // || is lowest precedence, so top node is logical-or
    expect(sel.expr.kind).toBe("logical");
    if (sel.expr.kind === "logical") {
      expect(sel.expr.op).toBe("||");
      expect(sel.expr.right.kind).toBe("logical");
    }
  });

  it("parses negation", () => {
    const q = parse("$[?(!@.x)]");
    const sel = (q.segments[0] as ChildSegment).selectors[0] as FilterSelector;
    expect(sel.expr.kind).toBe("not");
  });

  it("parses function calls", () => {
    const q = parse("$[?(length(@.tags) == 2)]");
    const sel = (q.segments[0] as ChildSegment).selectors[0] as FilterSelector;
    if (sel.expr.kind === "comparison") {
      expect(sel.expr.left.kind).toBe("function");
      if (sel.expr.left.kind === "function") {
        expect(sel.expr.left.name).toBe("length");
      }
    } else {
      throw new Error("expected comparison");
    }
  });

  it("parses absolute root references in filters", () => {
    const q = parse("$.book[?(@.price < $.limit)]");
    const sel = (q.segments[1] as ChildSegment).selectors[0] as FilterSelector;
    if (sel.expr.kind === "comparison" && sel.expr.right.kind === "path") {
      expect(sel.expr.right.root).toBe("$");
    } else {
      throw new Error("expected absolute path on right");
    }
  });

  it("rejects a query not starting with $", () => {
    expect(() => parse(".a")).toThrow(ParseError);
  });

  it("rejects trailing garbage", () => {
    expect(() => parse("$.a b")).toThrow(ParseError);
  });

  it("rejects unknown functions", () => {
    expect(() => parse("$[?(bogus(@.x) == 1)]")).toThrow(ParseError);
  });

  it("rejects non-integer indices", () => {
    expect(() => parse("$[1.5]")).toThrow(ParseError);
  });
});
