import { test } from "node:test";
import assert from "node:assert/strict";
import { escapeAppleScript, asString } from "../src/utils/escape.js";

test("escapeAppleScript escapes backslashes", () => {
  assert.equal(escapeAppleScript("a\\b"), "a\\\\b");
});

test("escapeAppleScript escapes double quotes", () => {
  assert.equal(escapeAppleScript('he said "hi"'), 'he said \\"hi\\"');
});

test("escapeAppleScript escapes backslash before quote in correct order", () => {
  // Order matters: backslashes must be doubled before quotes are escaped,
  // otherwise the escape-slash itself gets doubled.
  assert.equal(escapeAppleScript('\\"'), '\\\\\\"');
});

test("escapeAppleScript leaves normal chars alone", () => {
  assert.equal(escapeAppleScript("hello world 123 !@#"), "hello world 123 !@#");
});

test("asString wraps in double quotes", () => {
  assert.equal(asString("hello"), '"hello"');
});

test("asString defends against injection via embedded quote", () => {
  // Attack: pretending to close the string and append AS code.
  const malicious = '" & (do shell script "rm -rf /") & "';
  const escaped = asString(malicious);
  // The closing quote inside the malicious string must be escaped.
  assert.ok(escaped.startsWith('"\\"'));
  assert.ok(escaped.endsWith('\\""'));
  // The result must contain exactly two unescaped quotes (the outer wrappers).
  const unescapedQuotes = (escaped.match(/(^|[^\\])"/g) ?? []).length;
  assert.equal(unescapedQuotes, 2);
});
