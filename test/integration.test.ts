import { test } from "node:test";
import assert from "node:assert/strict";
import { listAccounts, listMailboxes } from "../src/mail/accounts.js";
import { getRecentMessages, getUnreadMessages } from "../src/mail/messages.js";
import { searchMessages } from "../src/mail/search.js";

// These tests touch real Mail.app. They require Automation permission already granted
// and at least one account configured. They will skip cleanly if Mail isn't responsive.

// Opt-in: integration tests touch real Mail.app and require Automation permission
// already granted to the Node process / parent terminal. Run via `npm run test:integration`.
const live = process.platform === "darwin" && process.env.RUN_INTEGRATION === "1";

test("listAccounts returns at least one account on this machine", { skip: !live }, async () => {
  const accounts = await listAccounts();
  assert.ok(Array.isArray(accounts));
  assert.ok(accounts.length >= 1, "expected at least one account in Mail.app");
  for (const a of accounts) {
    assert.equal(typeof a.id, "string");
    assert.equal(typeof a.name, "string");
    assert.ok(Array.isArray(a.email_addresses));
  }
});

test("listMailboxes returns mailboxes with counts", { skip: !live }, async () => {
  const boxes = await listMailboxes();
  assert.ok(boxes.length >= 1);
  for (const b of boxes.slice(0, 5)) {
    assert.equal(typeof b.account, "string");
    assert.equal(typeof b.name, "string");
    assert.equal(typeof b.unread_count, "number");
    assert.equal(typeof b.message_count, "number");
  }
});

test("getRecentMessages returns up to limit messages", { skip: !live }, async () => {
  const msgs = await getRecentMessages({ limit: 3 });
  assert.ok(msgs.length <= 3);
  for (const m of msgs) {
    assert.equal(typeof m.message_id, "string");
    assert.equal(typeof m.subject, "string");
    assert.equal(typeof m.sender, "string");
  }
});

test("getUnreadMessages does not exceed the limit", { skip: !live }, async () => {
  const msgs = await getUnreadMessages({ limit: 5 });
  assert.ok(msgs.length <= 5);
  for (const m of msgs) assert.equal(m.read, false);
});

test("searchMessages with a benign substring returns shape", { skip: !live }, async () => {
  // Default scope (inbox, subject+sender only, 90 days) keeps this fast.
  const msgs = await searchMessages({ query: "the", limit: 5 });
  assert.ok(msgs.length <= 5);
  for (const m of msgs) {
    assert.equal(typeof m.message_id, "string");
    assert.equal(typeof m.subject, "string");
  }
});
