import { describe, expect, it } from "vitest";
import { compile, queryPaths, queryValues } from "../src/index.js";
import { sliceIndices } from "../src/evaluator.js";
import { Json } from "../src/types.js";

const DOC: Json = {
  a: { b: { c: 42 } },
  arr: [10, 20, 30, 40, 50],
  people: [
    { name: "x", age: 1, roles: ["a", "b"] },
    { name: "y", age: 2, roles: ["a"] },
    { name: "z", age: 3, roles: [] },
  ],
  flag: true,
  nothing: null,
  nested: { deep: { value: "found" } },
};

describe("evaluator: basic access", () => {
  it("returns the root for $", () => {
    expect(queryValues("$", DOC)).toEqual([DOC]);
  });

  it("resolves deep child access", () => {
    expect(queryValues("$.a.b.c", DOC)).toEqual([42]);
  });

  it("resolves bracket name access", () => {
    expect(queryValues("$['a']['b']['c']", DOC)).toEqual([42]);
  });

  it("returns empty for a missing key", () => {
    expect(queryValues("$.a.x", DOC)).toEqual([]);
  });

  it("indexes arrays", () => {
    expect(queryValues("$.arr[0]", DOC)).toEqual([10]);
    expect(queryValues("$.arr[4]", DOC)).toEqual([50]);
  });

  it("supports negative indices", () => {
    expect(queryValues("$.arr[-1]", DOC)).toEqual([50]);
    expect(queryValues("$.arr[-2]", DOC)).toEqual([40]);
  });

  it("returns empty for out-of-range indices", () => {
    expect(queryValues("$.arr[99]", DOC)).toEqual([]);
    expect(queryValues("$.arr[-99]", DOC)).toEqual([]);
  });
});

describe("evaluator: wildcards", () => {
  it("expands array wildcards", () => {
    expect(queryValues("$.arr[*]", DOC)).toEqual([10, 20, 30, 40, 50]);
  });

  it("expands object wildcards", () => {
    expect(queryValues("$.a.b.*", DOC)).toEqual([42]);
  });

  it("supports dot-star", () => {
    expect(queryValues("$.people[*].name", DOC)).toEqual(["x", "y", "z"]);
  });
});

describe("evaluator: slices", () => {
  it("slices ranges", () => {
    expect(queryValues("$.arr[1:3]", DOC)).toEqual([20, 30]);
  });
  it("handles open bounds", () => {
    expect(queryValues("$.arr[:2]", DOC)).toEqual([10, 20]);
    expect(queryValues("$.arr[3:]", DOC)).toEqual([40, 50]);
  });
  it("handles steps", () => {
    expect(queryValues("$.arr[::2]", DOC)).toEqual([10, 30, 50]);
  });
  it("handles negative step reversal", () => {
    expect(queryValues("$.arr[::-1]", DOC)).toEqual([50, 40, 30, 20, 10]);
  });
  it("handles negative bounds", () => {
    expect(queryValues("$.arr[-2:]", DOC)).toEqual([40, 50]);
  });
  it("returns empty for zero step", () => {
    expect(queryValues("$.arr[0:5:0]", DOC)).toEqual([]);
  });
});

describe("evaluator: unions", () => {
  it("selects multiple indices in order", () => {
    expect(queryValues("$.arr[0,2,4]", DOC)).toEqual([10, 30, 50]);
  });
  it("preserves duplicates", () => {
    expect(queryValues("$.arr[1,1]", DOC)).toEqual([20, 20]);
  });
});

describe("evaluator: descendants", () => {
  it("finds descendants by name", () => {
    expect(queryValues("$..value", DOC)).toEqual(["found"]);
  });
  it("finds all ages", () => {
    expect(queryValues("$..age", DOC)).toEqual([1, 2, 3]);
  });
});

describe("evaluator: filters", () => {
  it("filters by comparison", () => {
    expect(queryValues("$.people[?(@.age > 1)].name", DOC)).toEqual(["y", "z"]);
  });
  it("filters by existence", () => {
    expect(queryValues("$.people[?(@.name)].age", DOC)).toEqual([1, 2, 3]);
  });
  it("filters by negated existence", () => {
    expect(queryValues("$.people[?(!@.missing)].name", DOC)).toEqual([
      "x",
      "y",
      "z",
    ]);
  });
  it("filters with boolean and", () => {
    expect(queryValues("$.people[?(@.age >= 2 && @.age <= 2)].name", DOC)).toEqual([
      "y",
    ]);
  });
  it("filters with boolean or", () => {
    expect(
      queryValues("$.people[?(@.age == 1 || @.age == 3)].name", DOC),
    ).toEqual(["x", "z"]);
  });
  it("filters using length()", () => {
    expect(queryValues("$.people[?(length(@.roles) == 1)].name", DOC)).toEqual([
      "y",
    ]);
  });
  it("filters using count()", () => {
    expect(queryValues("$.people[?(count(@.roles[*]) == 2)].name", DOC)).toEqual([
      "x",
    ]);
  });
  it("filters comparing to an absolute root reference", () => {
    const doc: Json = { limit: 25, items: [{ v: 10 }, { v: 30 }, { v: 20 }] };
    expect(queryValues("$.items[?(@.v < $.limit)].v", doc)).toEqual([10, 20]);
  });
  it("treats booleans as distinct from numbers", () => {
    const doc: Json = { items: [{ x: true }, { x: 1 }] };
    expect(queryValues("$.items[?(@.x == true)]", doc)).toEqual([{ x: true }]);
    expect(queryValues("$.items[?(@.x == 1)]", doc)).toEqual([{ x: 1 }]);
  });
  it("filters the current scalar item with @", () => {
    expect(queryValues("$.arr[?(@ < 30)]", DOC)).toEqual([10, 20]);
  });
});

describe("evaluator: normalized paths", () => {
  it("renders paths in bracket notation", () => {
    expect(queryPaths("$.people[1].name", DOC)).toEqual([
      "$['people'][1]['name']",
    ]);
  });
  it("renders array index paths", () => {
    expect(queryPaths("$.arr[0,2]", DOC)).toEqual(["$['arr'][0]", "$['arr'][2]"]);
  });
});

describe("evaluator: compiled query reuse", () => {
  it("can run a compiled query repeatedly", () => {
    const q = compile("$.arr[*]");
    expect(q.values(DOC)).toEqual([10, 20, 30, 40, 50]);
    expect(q.values({ arr: [1] })).toEqual([1]);
  });
});

describe("sliceIndices helper", () => {
  it("computes default indices", () => {
    expect(sliceIndices(5, null, null, null)).toEqual([0, 1, 2, 3, 4]);
  });
  it("computes reversed indices", () => {
    expect(sliceIndices(5, null, null, -1)).toEqual([4, 3, 2, 1, 0]);
  });
  it("computes stepped ranges", () => {
    expect(sliceIndices(5, 1, 4, 2)).toEqual([1, 3]);
  });
  it("returns empty on zero step", () => {
    expect(sliceIndices(5, 0, 5, 0)).toEqual([]);
  });
  it("clamps out-of-range bounds", () => {
    expect(sliceIndices(3, -100, 100, null)).toEqual([0, 1, 2]);
  });
});
