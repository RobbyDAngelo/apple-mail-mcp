#!/usr/bin/env node
// Find every message associated with a name across every Mail.app account.
// Stages from cheap to expensive so we always get a useful result even when
// Mail.app gets cranky.

import { resolve, dirname } from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = dirname(fileURLToPath(import.meta.url));
const ROOT = resolve(__dirname, "..");

// Soft cap each osascript at 4 minutes. Mail's own AppleEvent timeout is
// usually 2-4 minutes, so this gives us a chance to fail fast.
process.env.APPLE_MAIL_MCP_TIMEOUT_MS = process.env.APPLE_MAIL_MCP_TIMEOUT_MS ?? "240000";

process.on("unhandledRejection", (reason) => {
  console.error(`[find-by-name] UNHANDLED REJECTION: ${reason?.message ?? reason}`);
  console.error("[find-by-name] continuing to next stage despite the error");
});

const { listAccounts } = await import(`${ROOT}/src/mail/accounts.ts`);
const { searchMessages } = await import(`${ROOT}/src/mail/search.ts`);
const { getMessage } = await import(`${ROOT}/src/mail/messages.ts`);
const { parseAppleDate } = await import(`${ROOT}/src/utils/dates.ts`);

const name = process.argv[2] ?? "Brian Toelle";
const lastName = name.split(/\s+/).pop();
const sinceDays = Number(process.argv[3] ?? 90);

console.error(`[find-by-name] target: "${name}" (last-name fragment: "${lastName}"), window: ${sinceDays}d`);

const accounts = await listAccounts().catch((err) => {
  console.error(`[find-by-name] listAccounts FAILED: ${err.message}`);
  return [];
});
console.error(`[find-by-name] accounts: ${accounts.map((a) => a.name).join(", ")}`);

const seen = new Map();
async function safeSearch(label, opts) {
  console.error(`[find-by-name] ${label}`);
  const t0 = Date.now();
  try {
    const results = await searchMessages(opts);
    const dt = ((Date.now() - t0) / 1000).toFixed(1);
    console.error(`[find-by-name]   -> ${results.length} hits (${dt}s)`);
    for (const m of results) {
      if (!m.message_id) continue;
      if (!seen.has(m.message_id)) seen.set(m.message_id, m);
    }
  } catch (err) {
    const dt = ((Date.now() - t0) / 1000).toFixed(1);
    console.error(`[find-by-name]   FAILED after ${dt}s: ${err.message?.split("\n")[0]}`);
  }
}

// Stage 1: per-account INBOX, sender contains last name. Cheapest possible.
for (const acct of accounts) {
  await safeSearch(`[${acct.name}] INBOX sender~${lastName}`, {
    from: lastName,
    since_days: sinceDays,
    account: acct.name,
    mailbox: "INBOX",
    limit: 100,
  });
}

// Stage 2: per-account INBOX, subject/sender contains full name. Still cheap.
for (const acct of accounts) {
  await safeSearch(`[${acct.name}] INBOX subject/sender~"${name}"`, {
    query: name,
    since_days: sinceDays,
    account: acct.name,
    mailbox: "INBOX",
    limit: 100,
  });
}

// Stage 3: per-account, sender filter, all mailboxes. Catches archived mail.
// Slower; the safeSearch will swallow per-account timeouts.
for (const acct of accounts) {
  await safeSearch(`[${acct.name}] ALL sender~${lastName}`, {
    from: lastName,
    since_days: sinceDays,
    account: acct.name,
    include_archives: true,
    limit: 50,
  });
}

const all = Array.from(seen.values()).sort((a, b) => {
  const ta = parseAppleDate(a.date_received);
  const tb = parseAppleDate(b.date_received);
  if (Number.isNaN(ta) && Number.isNaN(tb)) return 0;
  if (Number.isNaN(ta)) return 1;
  if (Number.isNaN(tb)) return -1;
  return tb - ta;
});

console.error(`[find-by-name] total unique matches: ${all.length}`);

const detailed = [];
for (const m of all.slice(0, 30)) {
  try {
    const full = await getMessage({
      message_id: m.message_id,
      account: m.account,
      mailbox: m.mailbox,
      body_limit: 2000,
    });
    if (full) detailed.push(full);
  } catch (err) {
    console.error(`[find-by-name] getMessage failed for "${m.subject?.slice(0, 50)}": ${err.message?.split("\n")[0]}`);
  }
}

const payload = {
  query: name,
  last_days: sinceDays,
  total_matches: all.length,
  fetched_full: detailed.length,
  by_account: all.reduce((acc, m) => {
    acc[m.account] = (acc[m.account] || 0) + 1;
    return acc;
  }, {}),
  messages: detailed.map((m) => ({
    date: m.date_received,
    from: m.sender,
    to: m.recipients_to,
    cc: m.recipients_cc,
    subject: m.subject,
    account: m.account,
    mailbox: m.mailbox,
    read: m.read,
    flagged: m.flagged,
    has_attachments: m.has_attachments,
    body: m.body,
    body_truncated: m.body_truncated,
    attachments: m.attachments,
  })),
  remaining_summary_only: all.slice(30).map((m) => ({
    date: m.date_received,
    from: m.sender,
    subject: m.subject,
    account: m.account,
    read: m.read,
  })),
};

process.stdout.write(JSON.stringify(payload, null, 2));
