import { test } from "node:test";
import assert from "node:assert/strict";
import { parseAppleDate, isWithinDays, compareDatesDesc } from "../src/utils/dates.js";

test("parseAppleDate handles AS locale format", () => {
  const t = parseAppleDate("Tuesday, March 3, 2026 at 7:54:34 AM");
  assert.ok(!Number.isNaN(t));
  const d = new Date(t);
  assert.equal(d.getUTCFullYear(), 2026);
  assert.equal(d.getMonth(), 2); // March = month 2 in local time
});

test("parseAppleDate handles short weekday abbreviation", () => {
  const t = parseAppleDate("Mon, Mar 1, 2026 at 1:39 AM");
  assert.ok(!Number.isNaN(t));
});

test("parseAppleDate handles 24h time without AM/PM", () => {
  const t = parseAppleDate("Friday, June 12, 2015 at 16:26:16");
  assert.ok(!Number.isNaN(t));
  assert.equal(new Date(t).getUTCFullYear(), 2015);
});

test("parseAppleDate returns NaN for garbage", () => {
  assert.ok(Number.isNaN(parseAppleDate("not a date")));
});

test("parseAppleDate returns NaN for empty string", () => {
  assert.ok(Number.isNaN(parseAppleDate("")));
});

test("isWithinDays correctly filters old dates", () => {
  const old = "Tuesday, June 9, 2015 at 4:01:10 PM";
  assert.equal(isWithinDays(old, 30), false);
});

test("isWithinDays returns true for unparseable input (keep, don't drop)", () => {
  assert.equal(isWithinDays("???", 7), true);
});

test("isWithinDays returns true when days <= 0 (no filter)", () => {
  assert.equal(isWithinDays("Tuesday, June 9, 2015 at 4:01:10 PM", 0), true);
});

test("compareDatesDesc sorts newest first", () => {
  const a = "Tuesday, March 3, 2026 at 7:54:34 AM";
  const b = "Tuesday, June 9, 2015 at 4:01:10 PM";
  assert.ok(compareDatesDesc(a, b) < 0);
  assert.ok(compareDatesDesc(b, a) > 0);
});

test("compareDatesDesc places unparseable last", () => {
  assert.ok(compareDatesDesc("Tuesday, March 3, 2026 at 7:54:34 AM", "???") < 0);
  assert.ok(compareDatesDesc("???", "Tuesday, March 3, 2026 at 7:54:34 AM") > 0);
});
