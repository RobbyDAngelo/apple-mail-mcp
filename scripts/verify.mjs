#!/usr/bin/env node
// Live, end-to-end check of every read tool against your real Mail.app.
// Prints a structured report. Will exit 1 if any required step fails.
// Does NOT send mail, mark messages, move, or delete anything.

import { resolve, dirname } from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = dirname(fileURLToPath(import.meta.url));
const ROOT = resolve(__dirname, "..");

// Use the source via tsx so this runs without an explicit build step.
process.env.TSX_TSCONFIG_PATH = `${ROOT}/tsconfig.json`;

const { listAccounts, listMailboxes } = await import(`${ROOT}/src/mail/accounts.ts`);
const { getRecentMessages, getUnreadMessages, getMessage } = await import(`${ROOT}/src/mail/messages.ts`);
const { searchMessages } = await import(`${ROOT}/src/mail/search.ts`);

const fmt = (obj) => JSON.stringify(obj, null, 2);

function step(name) {
  process.stdout.write(`\n=== ${name} ===\n`);
}

const errors = [];
async function check(name, fn) {
  step(name);
  try {
    const out = await fn();
    process.stdout.write(typeof out === "string" ? out : fmt(out));
    process.stdout.write("\n");
    return out;
  } catch (err) {
    const msg = err?.stack ?? err?.message ?? String(err);
    process.stderr.write(`FAIL: ${msg}\n`);
    errors.push({ name, error: msg });
    return null;
  }
}

const accounts = await check("list_accounts", () => listAccounts());

if (accounts && accounts.length > 0) {
  const first = accounts[0];
  await check(`list_mailboxes (account: ${first.name})`, () => listMailboxes(first.name));
}

await check("get_recent_messages (limit 3)", () => getRecentMessages({ limit: 3 }));
const unread = await check("get_unread_messages (limit 5)", () => getUnreadMessages({ limit: 5 }));

await check("search_messages (subject only, 90 days, limit 3, query 'invoice')", () =>
  searchMessages({ query: "invoice", limit: 3 }),
);

// If we found any messages above, fetch one in full as a final smoke test.
if (Array.isArray(unread) && unread.length > 0) {
  const target = unread[0];
  await check(`get_message (subject: "${target.subject.slice(0, 60)}")`, () =>
    getMessage({
      message_id: target.message_id,
      account: target.account,
      mailbox: target.mailbox,
      body_limit: 2000,
    }),
  );
}

step("summary");
if (errors.length === 0) {
  console.log("All checks passed.");
  process.exit(0);
} else {
  console.log(`${errors.length} step(s) failed:`);
  for (const e of errors) console.log(`  - ${e.name}: ${e.error.split("\n")[0]}`);
  process.exit(1);
}
