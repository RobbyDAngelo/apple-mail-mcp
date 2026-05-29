# apple-mail-mcp

A local Model Context Protocol (MCP) server that exposes **Apple Mail (Mail.app)** to Claude. Read, search, triage, and send mail across **every account configured in Mail.app**, with no external services, no per-account OAuth, and no IMAP credentials handed to a third party.

Apple Mail already does the hard part: it aggregates iCloud, Gmail, Outlook/365, Exchange, IMAP, and any other account into one inbox on your Mac. This server is the thin bridge that lets Claude talk to it.

---

## Why this exists

The usual MCP options for email are:

- **Pipedream / Composio / Zapier MCP**: cloud relays. Your messages flow through their servers.
- **Per-provider MCP** (Gmail MCP, Outlook MCP): one auth dance per provider, missing accounts left behind.
- **IMAP libraries**: you have to store app passwords for each account.

None of those work when you have 7 different accounts spread across providers and you want one tool that sees everything.

Mail.app already has the credentials. Mail.app already syncs. Mail.app exposes a clean AppleScript dictionary. This server uses `osascript` to drive it, returning structured JSON for Claude. The Mail.app process holds the keys to your accounts; this server never sees them.

---

## What you get

14 MCP tools, every one of them works across every account at once unless you scope to one:

| Tool | What it does |
|------|--------------|
| `list_accounts` | Every account, with type and email addresses |
| `list_mailboxes` | Every folder with unread + total counts |
| `get_recent_messages` | Newest N messages (inbox or any mailbox) |
| `get_unread_messages` | Unread across all accounts, newest first |
| `get_message` | Full headers, body, attachment list for one message |
| `get_thread` | Approximate thread (subject-based, like Mail.app's threading) |
| `search_messages` | Free-text + structured filters (from, to, subject, account, date, attachments) |
| `mark_message_read` | Read / unread toggle |
| `flag_message` | Star / unstar |
| `move_message` | Move to another mailbox |
| `trash_message` | Move to Trash (Mail.app's "delete", recoverable) |
| `send_message` | Compose + send (or save as draft) |
| `reply_to_message` | Reply or reply-all to an existing message |
| `save_attachments` | Save attachments from a message to disk |

Every message is identified by its **RFC 822 Message-ID**, so identity is stable across mailboxes, sync events, and restarts.

---

## Install

```bash
cd ~/apple-mail-mcp
npm install
npm run build
npm test               # unit tests (no Mail.app required)
RUN_INTEGRATION=1 npm run test:integration  # live tests against Mail.app
```

Then register the server with Claude. The included installer adds the entry to `~/.claude.json` for you:

```bash
node scripts/install-mcp.mjs
```

Or do it by hand. Add this under `mcpServers` in `~/.claude.json`:

```json
{
  "mcpServers": {
    "apple-mail": {
      "type": "stdio",
      "command": "node",
      "args": ["/Users/YOU/apple-mail-mcp/dist/server.js"]
    }
  }
}
```

Restart Claude Code (`/exit` then relaunch). The tools will show up in `/mcp`.

---

## One-time macOS permission

The first tool call will trigger a system prompt:

> **"Claude" / "Terminal" / "iTerm" wants permission to control "Mail."**

Click **OK**. macOS records the grant in **System Settings > Privacy & Security > Automation**. If you ever revoke it or hit the "not authorized to send Apple events" error, go there and re-enable Mail under whichever app launched Claude.

This server does **not** require Full Disk Access. Mail.app brokers all data access through the Automation permission system, which is per-app.

---

## Examples

Once installed, ask Claude things like:

- "What's in my inbox across all accounts? Show me the 20 newest."
- "Find every unread email from anyone @vercel.com in the last week."
- "Pull the full body of the message from Stripe about the failed payment."
- "Flag every email from my CPA so I can find them later."
- "Reply to the latest message in my Gmail account saying I'm out until Monday, save as draft."
- "Search for emails with attachments from my client newsletter, save attachments to ~/Downloads/client-attachments."
- "How many unread messages do I have per account?"

The server returns structured JSON. Claude can chain calls. For instance: search for matches, pick the one the user means, fetch the full message, then reply.

---

## Performance notes

- **Default search scope is each account's INBOX over the last 90 days, scanning subject and sender.** This stays fast (subsecond to a few seconds) even on accounts with hundreds of thousands of archived messages. Set `include_archives: true` to expand to every mailbox, `search_body: true` to scan message bodies, or `since_days: 0` to disable the date filter.
- `list_mailboxes` enumerates every folder Mail.app knows about; that can take several seconds the first time after a Mail.app cold start, especially on Exchange accounts. Subsequent calls are near-instant.
- `get_message` truncates bodies past `body_limit` (default 50KB) and returns `body_truncated: true`. Bump the limit if you need the full message.
- All operations time out after 90s by default. Override with `APPLE_MAIL_MCP_TIMEOUT_MS=180000` in the MCP server `env` block.

---

## Security model

| Concern | Mitigation |
|---|---|
| AppleScript injection | All user input is escaped via the `escapeAppleScript` utility, which doubles backslashes then escapes quotes. Tests assert that injected payloads cannot escape the string literal. |
| Body / preview poisoning the protocol stream | Bodies are flattened (control chars stripped) and record/field separators (``, ``) inside body content are replaced before serialization. |
| Sending mail without consent | `send_message` and `reply_to_message` default `send: false` (save as draft). The caller must pass `send: true` explicitly. |
| Hard-delete by accident | `trash_message` only moves to Trash; there is no "empty Trash" tool by design. |
| Unbounded reads | `body_limit`, `limit`, `since_days`, scope flags all bound the cost of any single call. |
| Process isolation | Server only spawns `/usr/bin/osascript`. No network calls, no other binaries. Stdout reserved for MCP frames; logs go to stderr. |

---

## Troubleshooting

**`osascript exited 1: ... not authorized to send Apple events ...`**
System Settings > Privacy & Security > Automation. Enable Mail under whichever process is running Claude Code (Terminal, iTerm, or Claude.app). Restart Claude.

**`osascript timed out after 90000ms`**
You probably ran `search_messages` with `include_archives: true` and `search_body: true` on a large mailbox. Try a narrower `since_days` value, or restrict to one account, or increase `APPLE_MAIL_MCP_TIMEOUT_MS`.

**`message not found`**
The message moved (Gmail's "All Mail" syncing across mailboxes, an archive job, etc.) between the time you got the Message-ID and the time you tried to act on it. Re-fetch.

**Empty results from `get_recent_messages`**
Mail.app may still be syncing. Open Mail.app, watch the activity indicator settle, retry.

---

## Architecture

```
Claude Code
  │  (MCP over stdio)
  ▼
apple-mail-mcp (Node)
  │  (spawn osascript)
  ▼
Mail.app
  │  (account-managed sync)
  ▼
iCloud / Gmail / Exchange / IMAP / ...
```

- `src/server.ts` registers tools with `@modelcontextprotocol/sdk`.
- `src/mail/*` implements one AppleScript-driven operation per file (accounts, messages, search, actions, compose, attachments).
- `src/utils/escape.ts` is the security boundary for AppleScript string literals.
- `src/utils/parse.ts` decodes the framed output (records and fields separated by ASCII control codes).
- `src/mail/runner.ts` spawns `osascript`, applies a shared preamble that defines the framing constants and auto-launches Mail.app, and converts errors into a helpful `AppleScriptError`.

---

## License

MIT. Use it, fork it, ignore it. No warranty.
