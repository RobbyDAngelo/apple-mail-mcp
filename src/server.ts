#!/usr/bin/env node
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { z } from "zod";

import { listAccounts, listMailboxes } from "./mail/accounts.js";
import { getRecentMessages, getUnreadMessages, getMessage, getThread } from "./mail/messages.js";
import { searchMessages } from "./mail/search.js";
import { setReadStatus, setFlagStatus, moveMessage, trashMessage } from "./mail/actions.js";
import { composeAndMaybeSend, replyToMessage } from "./mail/compose.js";
import { saveAttachments } from "./mail/attachments.js";

const PACKAGE_VERSION = "1.0.0";

const server = new McpServer({
  name: "apple-mail",
  version: PACKAGE_VERSION,
});

const ok = (data: unknown) => ({
  content: [{ type: "text" as const, text: JSON.stringify(data, null, 2) }],
});

server.tool(
  "list_accounts",
  "List every email account configured in Apple Mail (Mail.app). Returns id, name, account type (iCloud, Gmail, Exchange, etc.), the email addresses associated, and whether the account is enabled.",
  {},
  async () => ok(await listAccounts()),
);

server.tool(
  "list_mailboxes",
  "List mailboxes (folders) across all accounts, or for one account. Includes unread and total message counts so you can spot a hot inbox at a glance.",
  {
    account: z
      .string()
      .optional()
      .describe("Optional account name (matches `name` from list_accounts). Omit to list across all accounts."),
  },
  async ({ account }) => ok(await listMailboxes(account)),
);

server.tool(
  "get_recent_messages",
  "Get the most recent N messages from an inbox, sorted newest-first by date received. Defaults to a 14-day window across the unified inbox. Use this for 'what's new' style queries. Returns messages sorted by date_received descending.",
  {
    account: z.string().optional().describe("Account name. If omitted, uses the unified inbox."),
    mailbox: z.string().optional().describe("Mailbox name within the account. Defaults to INBOX."),
    limit: z.number().int().min(1).max(200).default(25).describe("Max messages to return (1-200)."),
    unread_only: z.boolean().default(false).describe("If true, only return unread messages."),
    since_days: z
      .number()
      .int()
      .min(0)
      .max(3650)
      .default(14)
      .describe("Only include messages received within the last N days. 0 disables the date filter. Default 14."),
  },
  async (args) => ok(await getRecentMessages(args)),
);

server.tool(
  "get_unread_messages",
  "Get unread messages across every account's inbox, newest first. Best for triage workflows. Pass since_days to restrict to a recent window.",
  {
    limit: z.number().int().min(1).max(500).default(50).describe("Total max across all accounts."),
    account: z.string().optional().describe("Restrict to one account if provided."),
    since_days: z
      .number()
      .int()
      .min(0)
      .max(3650)
      .default(0)
      .describe("Only include messages received within the last N days. 0 disables the date filter (default)."),
  },
  async (args) => ok(await getUnreadMessages(args)),
);

server.tool(
  "get_message",
  "Fetch the full body, headers, and attachment metadata for a single message by its RFC 822 Message-ID. Body is truncated to body_limit bytes (default 50KB) with a truncation flag in the response.",
  {
    message_id: z.string().min(1).describe("RFC 822 Message-ID (the `message_id` returned by list/search tools)."),
    account: z.string().optional().describe("Hint: the account the message is in. Speeds up lookup."),
    mailbox: z.string().optional().describe("Hint: the mailbox the message is in."),
    body_limit: z
      .number()
      .int()
      .min(500)
      .max(500_000)
      .default(50_000)
      .describe("Body byte cap. Above this, response is truncated and `body_truncated` is true."),
  },
  async (args) => {
    const result = await getMessage(args);
    if (!result) return ok({ error: "message_not_found", message_id: args.message_id });
    return ok(result);
  },
);

server.tool(
  "search_messages",
  "Search messages. By default, scans subject and sender in every account's INBOX over the last 90 days (fast). Set search_body=true to also scan message bodies, include_archives=true to scan all mailboxes, or since_days=0 to disable the date filter. Pass any combination of structured filters.",
  {
    query: z.string().optional().describe("Free text. Matches subject and sender by default; add search_body=true to also scan bodies."),
    from: z.string().optional().describe("Substring match on sender."),
    to: z.string().optional().describe("Substring match on a To recipient's address (post-filtered)."),
    subject: z.string().optional().describe("Substring match on subject."),
    account: z.string().optional().describe("Limit to one account."),
    mailbox: z.string().optional().describe("Limit to one mailbox (requires account)."),
    unread_only: z.boolean().default(false).describe("Only return unread."),
    has_attachments: z.boolean().default(false).describe("Only return messages with attachments."),
    since_days: z
      .number()
      .int()
      .min(0)
      .max(3650)
      .default(90)
      .describe("Only messages received within the last N days. 0 disables the date filter. Default 90."),
    search_body: z
      .boolean()
      .default(false)
      .describe("If true, also scan message bodies (slower). Default false."),
    include_archives: z
      .boolean()
      .default(false)
      .describe("If true, search every mailbox (Archives, Sent, etc.). Default false (inbox only)."),
    limit: z.number().int().min(1).max(200).default(25),
  },
  async (args) => ok(await searchMessages(args)),
);

server.tool(
  "get_thread",
  "Get all messages with the same subject (approximate thread). Apple Mail's threading is subject-based, so this returns the cluster.",
  {
    message_id: z.string().min(1),
    limit: z.number().int().min(1).max(200).default(50),
  },
  async (args) => ok(await getThread(args)),
);

server.tool(
  "mark_message_read",
  "Mark a message as read (or unread).",
  {
    message_id: z.string().min(1),
    read: z.boolean().default(true).describe("true = mark read, false = mark unread."),
    account: z.string().optional(),
    mailbox: z.string().optional(),
  },
  async (args) => ok(await setReadStatus(args)),
);

server.tool(
  "flag_message",
  "Set or clear the flagged (starred) status of a message.",
  {
    message_id: z.string().min(1),
    flagged: z.boolean().default(true),
    account: z.string().optional(),
    mailbox: z.string().optional(),
  },
  async (args) => ok(await setFlagStatus(args)),
);

server.tool(
  "move_message",
  "Move a message to a different mailbox.",
  {
    message_id: z.string().min(1),
    destination_account: z.string().min(1),
    destination_mailbox: z.string().min(1),
    source_account: z.string().optional(),
    source_mailbox: z.string().optional(),
  },
  async (args) => ok(await moveMessage(args)),
);

server.tool(
  "trash_message",
  "Move a message to the Trash. This is the same as Mail.app's delete (not a hard delete). The user can restore it from Trash.",
  {
    message_id: z.string().min(1),
    account: z.string().optional(),
    mailbox: z.string().optional(),
  },
  async (args) => ok(await trashMessage(args)),
);

server.tool(
  "send_message",
  "Compose and send a new email. Set `send: false` to save as a draft instead. If `from_account` is omitted, Mail.app uses the default account.",
  {
    to: z.array(z.string().email()).min(1),
    cc: z.array(z.string().email()).default([]),
    bcc: z.array(z.string().email()).default([]),
    subject: z.string().default(""),
    body: z.string().default(""),
    from_account: z.string().optional().describe("Account name to send from. Omit for default."),
    attachments: z.array(z.string()).default([]).describe("Absolute file paths to attach."),
    send: z
      .boolean()
      .default(false)
      .describe("true = send immediately; false = save as draft in Drafts. Default is draft for safety."),
  },
  async (args) => ok(await composeAndMaybeSend(args)),
);

server.tool(
  "reply_to_message",
  "Reply (or reply-all) to a message. Set `send: false` to save as a draft.",
  {
    message_id: z.string().min(1),
    body: z.string().default(""),
    reply_all: z.boolean().default(false),
    send: z.boolean().default(false),
    account: z.string().optional(),
    mailbox: z.string().optional(),
  },
  async (args) => ok(await replyToMessage(args)),
);

server.tool(
  "save_attachments",
  "Save attachments from a message to a directory on disk. If `attachment_name` is omitted, saves all attachments.",
  {
    message_id: z.string().min(1),
    destination_dir: z.string().min(1).describe("Absolute directory path. Will be created if missing."),
    attachment_name: z.string().optional().describe("Optional: only save the attachment with this name."),
    account: z.string().optional(),
    mailbox: z.string().optional(),
  },
  async (args) => ok(await saveAttachments(args)),
);

async function main() {
  const transport = new StdioServerTransport();
  await server.connect(transport);
  // McpServer logs go to stderr automatically; nothing on stdout.
}

main().catch((err) => {
  // Stderr only. Stdout is reserved for the MCP protocol.
  process.stderr.write(`[apple-mail-mcp] fatal: ${err?.stack ?? err}\n`);
  process.exit(1);
});
