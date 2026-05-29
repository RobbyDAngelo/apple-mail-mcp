import { test } from "node:test";
import assert from "node:assert/strict";
import { parseRows, REC_SEP, FIELD_SEP } from "../src/utils/parse.js";

test("parseRows splits records and fields", () => {
  const input = `a${FIELD_SEP}b${FIELD_SEP}c${REC_SEP}d${FIELD_SEP}e${FIELD_SEP}f${REC_SEP}`;
  const rows = parseRows(input);
  assert.deepEqual(rows, [
    ["a", "b", "c"],
    ["d", "e", "f"],
  ]);
});

test("parseRows tolerates trailing whitespace", () => {
  const input = `a${FIELD_SEP}b${REC_SEP}\n  `;
  assert.deepEqual(parseRows(input), [["a", "b"]]);
});

test("parseRows handles empty fields", () => {
  const input = `a${FIELD_SEP}${FIELD_SEP}c${REC_SEP}`;
  assert.deepEqual(parseRows(input), [["a", "", "c"]]);
});

test("parseRows handles empty input", () => {
  assert.deepEqual(parseRows(""), []);
});
