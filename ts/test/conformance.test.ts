import { readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { queryValues } from "../src/index.js";
import { Json } from "../src/types.js";

const __dirname = dirname(fileURLToPath(import.meta.url));
const FIXTURES = resolve(__dirname, "../../fixtures");

interface SuiteCase {
  name: string;
  query: string;
  document: string;
  expected: Json[];
  unordered?: boolean;
}

interface Suite {
  documents: Record<string, string>;
  cases: SuiteCase[];
}

function loadJson<T>(file: string): T {
  return JSON.parse(readFileSync(resolve(FIXTURES, file), "utf-8")) as T;
}

const suite = loadJson<Suite>("conformance.json");
const documents: Record<string, Json> = {};
for (const [key, filename] of Object.entries(suite.documents)) {
  documents[key] = loadJson<Json>(filename);
}

function multiset(values: Json[]): string[] {
  return values.map((v) => JSON.stringify(v)).sort();
}

describe("shared conformance suite", () => {
  it("contains a meaningful number of cases", () => {
    expect(suite.cases.length).toBeGreaterThanOrEqual(40);
  });

  for (const c of suite.cases) {
    it(`${c.name}: ${c.query}`, () => {
      const doc = documents[c.document];
      const actual = queryValues(c.query, doc);
      if (c.unordered) {
        expect(multiset(actual)).toEqual(multiset(c.expected));
      } else {
        expect(actual).toEqual(c.expected);
      }
    });
  }
});
