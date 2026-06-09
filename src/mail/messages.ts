import { runAppleScript } from "./runner.js";
import { parseRows } from "../utils/parse.js";
import { asString } from "../utils/escape.js";
import { isWithinDays, compareDatesDesc } from "../utils/dates.js";
import type { MessageSummary, MessageDetail } from "../utils/types.js";

const DEFAULT_BODY_LIMIT = 50_000;

// Build the AS snippet that loops a `theMessages` list and serializes summaries.
// Reused by recent/unread/search to keep one canonical summary shape.
//
// Note: this loop does NOT fetch `content of msg`. On large mailboxes Mail.app
// reads the whole body to satisfy `content`, which made bulk listings 10-100x
// slower. The preview field in summaries is intentionally left empty; callers
// who need the body call `get_message`, which fetches it on demand.
const SUMMARY_LOOP = `
repeat with msg in theMessages
  try
    set mid to (message id of msg) as string
  on error
    set mid to ""
  end try
  try
    set subj to (subject of msg) as string
  on error
    set subj to "(no subject)"
  end try
  try
    set sndr to (sender of msg) as string
  on error
    set sndr to ""
  end try
  try
    set dt to (date received of msg) as string
  on error
    set dt to ""
  end try
  set wasRead to read status of msg
  set wasFlagged to flagged status of msg
  try
    set wasReplied to was replied to of msg
  on error
    set wasReplied to false
  end try
  try
    set attCount to count of mail attachments of msg
  on error
    set attCount to 0
  end try
  set acctName to (name of (account of (mailbox of msg))) as string
  set mboxName to (name of (mailbox of msg)) as string
  set output to output & mid & fldSep & acctName & fldSep & mboxName & fldSep & subj & fldSep & sndr & fldSep & dt & fldSep & (wasRead as string) & fldSep & (wasFlagged as string) & fldSep & (attCount as string) & fldSep & "" & fldSep & (wasReplied as string) & recSep
end repeat
`;

const HELPERS = `
on flattenLine(s)
  set AppleScript's text item delimiters to {return, linefeed, tab}
  set parts to text items of s
  set AppleScript's text item delimiters to " "
  set joined to parts as string
  set AppleScript's text item delimiters to ""
  return joined
end flattenLine
`;

function parseSummaries(out: string): MessageSummary[] {
  return parseRows(out).map(
    ([message_id, account, mailbox, subject, sender, date_received, read, flagged, atts, preview, replied]) => ({
      message_id: message_id ?? "",
      account: account ?? "",
      mailbox: mailbox ?? "",
      subject: subject ?? "",
      sender: sender ?? "",
      date_received: date_received ?? "",
      read: read === "true",
      flagged: flagged === "true",
      has_attachments: Number(atts ?? 0) > 0,
      preview: preview ?? "",
      was_replied_to: replied === "true",
    }),
  );
}

export async function getRecentMessages(opts: {
  account?: string;
  mailbox?: string;
  limit?: number;
  unread_only?: boolean;
  since_days?: number;
}): Promise<MessageSummary[]> {
  const limit = Math.max(1, Math.min(opts.limit ?? 25, 200));
  const sinceDays = opts.since_days ?? 14;
  // Scan the last N indices per inbox. Gmail accounts can have non-chronological
  // index order (All Mail re-syncs surface old messages at the end), so we pull
  // a buffer per account and sort by date_received in Node.
  const perAccountScan = Math.min(Math.max(limit * 4, 40), 200);

  let scopeSetup: string;
  if (opts.account && opts.mailbox) {
    scopeSetup = `set scopeMailboxes to {mailbox ${asString(opts.mailbox)} of account ${asString(opts.account)}}`;
  } else if (opts.account) {
    scopeSetup = `set scopeMailboxes to {mailbox "INBOX" of account ${asString(opts.account)}}`;
  } else {
    // Iterate each account's INBOX mailbox separately. Mail.app exposes a
    // top-level unified `inbox` reference, but searching that single huge
    // collection is dramatically slower than iterating per account.
    // Note: per-account uses `mailbox "INBOX" of acct`, NOT `inbox of acct`
    // (the latter is invalid in Mail.app's dictionary).
    scopeSetup = `set scopeMailboxes to {}
repeat with acct in every account
  try
    set end of scopeMailboxes to (mailbox "INBOX" of acct)
  end try
end repeat`;
  }

  // Push the date filter into AppleScript. Gmail-style accounts can have
  // non-chronological insertion order in INBOX (re-syncs surface old mail at
  // high indices), so a Node-side date filter on the last N indices misses
  // the messages we actually want. The `whose date received > X` clause
  // costs more on huge mailboxes but is the only way to reliably get "messages
  // from the last N days."
  const clauses = [];
  if (opts.unread_only) clauses.push("read status is false");
  if (sinceDays > 0) clauses.push(`date received > (current date) - (${Math.floor(sinceDays)} * days)`);
  const whereClause = clauses.length > 0 ? ` whose ${clauses.join(" and ")}` : "";

  const script = `
${HELPERS}
set output to ""
tell application "Mail"
  ${scopeSetup}
  repeat with mb in scopeMailboxes
    try
      set candidate to (messages of mb${whereClause})
      set msgCount to count of candidate
      if msgCount > 0 then
        set theMessages to {}
        set startIdx to msgCount
        set endIdx to msgCount - ${perAccountScan - 1}
        if endIdx < 1 then set endIdx to 1
        repeat with i from startIdx to endIdx by -1
          set end of theMessages to item i of candidate
        end repeat
        ${SUMMARY_LOOP}
      end if
    on error errMsg
      -- skip mailboxes that error (e.g. transient sync issues)
    end try
  end repeat
end tell
return output
`;
  const out = await runAppleScript(script);
  const summaries = parseSummaries(out);
  summaries.sort((a, b) => compareDatesDesc(a.date_received, b.date_received));
  return summaries.slice(0, limit);
}

export async function getUnreadMessages(opts: {
  limit?: number;
  account?: string;
  since_days?: number;
}): Promise<MessageSummary[]> {
  const limit = Math.max(1, Math.min(opts.limit ?? 50, 500));
  const sinceDays = opts.since_days ?? 0;
  const acctFilter = opts.account
    ? `set theAccounts to {account ${asString(opts.account)}}`
    : `set theAccounts to every account`;
  const dateClause =
    sinceDays > 0 ? ` and (date received > (current date) - (${Math.floor(sinceDays)} * days))` : "";

  const script = `
${HELPERS}
set output to ""
set perAccountCap to ${limit}
set collected to 0
tell application "Mail"
  ${acctFilter}
  repeat with acct in theAccounts
    if collected >= ${limit} then exit repeat
    try
      set inboxMbox to mailbox "INBOX" of acct
      set unreadMsgs to (messages of inboxMbox whose (read status is false)${dateClause})
      set unreadCount to count of unreadMsgs
      set theMessages to {}
      set remaining to ${limit} - collected
      set startIdx to unreadCount
      set endIdx to unreadCount - remaining + 1
      if endIdx < 1 then set endIdx to 1
      repeat with i from startIdx to endIdx by -1
        set end of theMessages to item i of unreadMsgs
        set collected to collected + 1
      end repeat
      ${SUMMARY_LOOP}
    on error errMsg
      -- swallow per-account errors so one bad account doesnt block the rest
    end try
  end repeat
end tell
return output
`;
  const out = await runAppleScript(script);
  return parseSummaries(out);
}

export async function getMessage(opts: {
  message_id: string;
  account?: string;
  mailbox?: string;
  body_limit?: number;
}): Promise<MessageDetail | null> {
  const bodyLimit = Math.max(500, Math.min(opts.body_limit ?? DEFAULT_BODY_LIMIT, 500_000));
  const acctClause = opts.account
    ? `set theAccounts to {account ${asString(opts.account)}}`
    : `set theAccounts to every account`;
  const mboxClause = opts.mailbox ? `set mboxFilter to ${asString(opts.mailbox)}` : `set mboxFilter to ""`;

  const script = `
${HELPERS}
set output to ""
set mid to ${asString(opts.message_id)}
set bodyLimit to ${bodyLimit}
tell application "Mail"
  ${acctClause}
  ${mboxClause}
  set foundMsg to missing value
  repeat with acct in theAccounts
    if foundMsg is not missing value then exit repeat
    repeat with mb in every mailbox of acct
      if foundMsg is not missing value then exit repeat
      if mboxFilter is "" or (name of mb) is mboxFilter then
        try
          set candidates to (messages of mb whose message id is mid)
          if (count of candidates) > 0 then
            set foundMsg to item 1 of candidates
            exit repeat
          end if
        end try
      end if
    end repeat
  end repeat
  if foundMsg is missing value then return ""

  set msg to foundMsg
  set subj to (subject of msg) as string
  set sndr to (sender of msg) as string
  try
    set rt to (reply to of msg) as string
  on error
    set rt to ""
  end try
  set dtR to (date received of msg) as string
  try
    set dtS to (date sent of msg) as string
  on error
    set dtS to ""
  end try
  set wasRead to read status of msg
  set wasFlagged to flagged status of msg
  set acctName to (name of (account of (mailbox of msg))) as string
  set mboxName to (name of (mailbox of msg)) as string

  set toList to ""
  try
    set tRec to to recipients of msg
    set tAddrs to {}
    repeat with r in tRec
      set end of tAddrs to (address of r) as string
    end repeat
    set AppleScript's text item delimiters to ", "
    set toList to tAddrs as string
    set AppleScript's text item delimiters to ""
  end try

  set ccList to ""
  try
    set cRec to cc recipients of msg
    set cAddrs to {}
    repeat with r in cRec
      set end of cAddrs to (address of r) as string
    end repeat
    set AppleScript's text item delimiters to ", "
    set ccList to cAddrs as string
    set AppleScript's text item delimiters to ""
  end try

  set fullBody to ""
  try
    set fullBody to (content of msg) as string
  end try
  set bodyBytes to length of fullBody
  set truncated to "false"
  if bodyBytes > bodyLimit then
    set fullBody to (text 1 thru bodyLimit of fullBody) & "..."
    set truncated to "true"
  end if
  set fullBody to my flattenBody(fullBody)

  set attInfo to ""
  try
    set atts to mail attachments of msg
    repeat with a in atts
      set aname to ""
      try
        set aname to (name of a) as string
      end try
      set amime to ""
      try
        set amime to (mime type of a) as string
      end try
      set asize to 0
      try
        set asize to (file size of a) as integer
      end try
      set attInfo to attInfo & aname & "|" & amime & "|" & (asize as string) & ";"
    end repeat
  end try

  set preview to ""
  try
    if (length of (content of msg)) > 240 then
      set preview to text 1 thru 240 of (content of msg)
    else
      set preview to (content of msg)
    end if
  end try
  set preview to my flattenLine(preview)

  set output to (message id of msg) & fldSep & acctName & fldSep & mboxName & fldSep & subj & fldSep & sndr & fldSep & dtR & fldSep & (wasRead as string) & fldSep & (wasFlagged as string) & fldSep & (count of mail attachments of msg) & fldSep & preview & fldSep & toList & fldSep & ccList & fldSep & rt & fldSep & dtS & fldSep & fullBody & fldSep & truncated & fldSep & (bodyBytes as string) & fldSep & attInfo
end tell
return output

on flattenBody(s)
  -- Body keeps newlines but normalizes CRLF and trims trailing whitespace.
  set AppleScript's text item delimiters to (ASCII character 13) & (ASCII character 10)
  set parts to text items of s
  set AppleScript's text item delimiters to (ASCII character 10)
  set joined to parts as string
  set AppleScript's text item delimiters to (ASCII character 13)
  set parts2 to text items of joined
  set AppleScript's text item delimiters to (ASCII character 10)
  set joined2 to parts2 as string
  set AppleScript's text item delimiters to ""
  -- Replace record/field separators that might appear in body content
  set AppleScript's text item delimiters to (character id 30)
  set p3 to text items of joined2
  set AppleScript's text item delimiters to " "
  set joined3 to p3 as string
  set AppleScript's text item delimiters to (character id 31)
  set p4 to text items of joined3
  set AppleScript's text item delimiters to " "
  set joined4 to p4 as string
  set AppleScript's text item delimiters to ""
  return joined4
end flattenBody
`;
  const out = await runAppleScript(script);
  if (!out.trim()) return null;
  const parts = out.replace(/\s+$/, "").split("");
  const [
    message_id,
    account,
    mailbox,
    subject,
    sender,
    date_received,
    read,
    flagged,
    attCount,
    preview,
    recipients_to,
    recipients_cc,
    reply_to,
    date_sent,
    body,
    body_truncated,
    body_bytes,
    attInfo,
  ] = parts;

  const attachments = (attInfo ?? "")
    .split(";")
    .filter((s) => s.length > 0)
    .map((entry) => {
      const [name, mime_type, size] = entry.split("|");
      return { name: name ?? "", mime_type: mime_type ?? "", size: Number(size ?? 0) || 0 };
    });

  return {
    message_id: message_id ?? "",
    account: account ?? "",
    mailbox: mailbox ?? "",
    subject: subject ?? "",
    sender: sender ?? "",
    date_received: date_received ?? "",
    read: read === "true",
    flagged: flagged === "true",
    has_attachments: Number(attCount ?? 0) > 0,
    preview: preview ?? "",
    recipients_to: recipients_to ?? "",
    recipients_cc: recipients_cc ?? "",
    reply_to: reply_to ?? "",
    date_sent: date_sent ?? "",
    body: body ?? "",
    body_truncated: body_truncated === "true",
    body_bytes: Number(body_bytes ?? 0) || 0,
    attachments,
  };
}

export async function getThread(opts: { message_id: string; limit?: number }): Promise<MessageSummary[]> {
  const limit = Math.max(1, Math.min(opts.limit ?? 50, 200));
  const script = `
${HELPERS}
set output to ""
set mid to ${asString(opts.message_id)}
tell application "Mail"
  set foundMsg to missing value
  repeat with acct in every account
    if foundMsg is not missing value then exit repeat
    repeat with mb in every mailbox of acct
      if foundMsg is not missing value then exit repeat
      try
        set candidates to (messages of mb whose message id is mid)
        if (count of candidates) > 0 then
          set foundMsg to item 1 of candidates
          exit repeat
        end if
      end try
    end repeat
  end repeat
  if foundMsg is missing value then return ""

  set subj to subject of foundMsg
  set theMessages to {}
  repeat with acct in every account
    if (count of theMessages) >= ${limit} then exit repeat
    repeat with mb in every mailbox of acct
      if (count of theMessages) >= ${limit} then exit repeat
      try
        set matches to (messages of mb whose subject contains subj)
        repeat with m in matches
          if (count of theMessages) >= ${limit} then exit repeat
          set end of theMessages to m
        end repeat
      end try
    end repeat
  end repeat
  ${SUMMARY_LOOP}
end tell
return output
`;
  const out = await runAppleScript(script);
  return parseSummaries(out);
}
