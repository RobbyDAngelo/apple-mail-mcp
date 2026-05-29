import { test } from "node:test";
import assert from "node:assert/strict";
import { runAppleScript, AppleScriptError } from "../src/mail/runner.js";

test("runAppleScript returns stdout for a trivial script", async () => {
  const out = await runAppleScript('return "hello"', { includePreamble: false });
  assert.equal(out.trim(), "hello");
});

test("runAppleScript surfaces errors with non-zero exit", async () => {
  await assert.rejects(
    runAppleScript('error "boom"', { includePreamble: false }),
    (err: unknown) => err instanceof AppleScriptError && /boom/.test((err as Error).message),
  );
});

test("runAppleScript times out a long script", async () => {
  await assert.rejects(
    runAppleScript("delay 10\nreturn 1", { includePreamble: false, timeoutMs: 200 }),
    (err: unknown) => err instanceof AppleScriptError && /timed out/.test((err as Error).message),
  );
});

test("runAppleScript preamble defines record/field separators", async () => {
  const out = await runAppleScript('return "x" & fldSep & "y" & recSep');
  // The exact bytes should be present in output.
  assert.ok(out.includes("x"));
  assert.ok(out.includes("y"));
  assert.ok(out.includes(""));
  assert.ok(out.includes(""));
});
