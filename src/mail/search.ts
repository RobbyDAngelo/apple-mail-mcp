import { runAppleScript } from "./runner.js";
import { parseRows } from "../utils/parse.js";
import { asString } from "../utils/escape.js";
import type { MessageSummary } from "../utils/types.js";

export interface SearchOptions {
  query?: string;
  from?: string;
  to?: string;
  subject?: string;
  account?: string;
  mailbox?: string;
  unread_only?: boolean;
  has_attachments?: boolean;
  since_days?: number;
  limit?: number;
  search_body?: boolean;
  include_archives?: boolean;
}

// Why this is shaped the way it is:
// - Default scope is each account's INBOX. Scanning every mailbox (Archives,
//   All Mail, Sent, etc.) is what makes "search my email" feel slow. Opt in
//   via include_archives.
// - Default does NOT scan message bodies. AppleScript `content contains ...`
//   reads every body across the scope and is the dominant cost. Opt in via
//   search_body.
// - Default time window is 90 days, also for speed. Pass since_days: 0 to
//   disable the date filter.
export async function searchMessages(opts: SearchOptions): Promise<MessageSummary[]> {
  const limit = Math.max(1, Math.min(opts.limit ?? 25, 200));
  const sinceDays = opts.since_days ?? 90;
  const searchBody = opts.search_body === true;
  const includeArchives = opts.include_archives === true;
  const hasAttachments = opts.has_attachments === true;

  const clauses: string[] = [];
  if (opts.query) {
    const q = asString(opts.query);
    if (searchBody) {
      clauses.push(`((subject contains ${q}) or (content contains ${q}) or (sender contains ${q}))`);
    } else {
      clauses.push(`((subject contains ${q}) or (sender contains ${q}))`);
    }
  }
  if (opts.from) clauses.push(`(sender contains ${asString(opts.from)})`);
  if (opts.subject) clauses.push(`(subject contains ${asString(opts.subject)})`);
  if (opts.unread_only) clauses.push(`(read status is false)`);
  if (sinceDays && sinceDays > 0) {
    clauses.push(`(date received > (current date) - (${Math.floor(sinceDays)} * days))`);
  }
  const whereClause = clauses.length > 0 ? ` whose ${clauses.join(" and ")}` : "";

  let scope: string;
  if (opts.account && opts.mailbox) {
    // `mailbox "X" of account` only matches a TOP-LEVEL mailbox. Providers
    // like Gmail nest Sent under a container ("[Gmail]/Sent Mail"), so that
    // form throws "Can't get mailbox ...". `every mailbox ... whose name is`
    // recurses the full mailbox tree and matches by leaf name, finding nested
    // Sent / Archive / etc. mailboxes.
    scope = `set scopeMailboxes to (every mailbox of account ${asString(opts.account)} whose name is ${asString(opts.mailbox)})`;
  } else if (opts.account && includeArchives) {
    scope = `set scopeMailboxes to (every mailbox of account ${asString(opts.account)})`;
  } else if (opts.account) {
    scope = `set scopeMailboxes to {mailbox "INBOX" of account ${asString(opts.account)}}`;
  } else if (includeArchives) {
    scope = `set scopeMailboxes to {}
repeat with acct in every account
  try
    repeat with mb in every mailbox of acct
      set end of scopeMailboxes to mb
    end repeat
  end try
end repeat`;
  } else {
    // Default: each account's INBOX mailbox. `inbox of acct` is invalid in
    // Mail.app's dictionary; the per-account inbox is `mailbox "INBOX"`.
    scope = `set scopeMailboxes to {}
repeat with acct in every account
  try
    set end of scopeMailboxes to (mailbox "INBOX" of acct)
  end try
end repeat`;
  }

  // Post-filter for `to` and `has_attachments` because both are expensive in
  // a `whose` clause (to recipients are a collection, mail attachments are
  // a count). We pull a generous candidate slice then filter in AS.
  const toFilter = opts.to ? asString(opts.to) : `""`;

  const script = `
on flattenLine(s)
  set AppleScript's text item delimiters to {return, linefeed, tab}
  set parts to text items of s
  set AppleScript's text item delimiters to " "
  set joined to parts as string
  set AppleScript's text item delimiters to ""
  return joined
end flattenLine

set toFilter to ${toFilter}
set requireAttachments to ${hasAttachments ? "true" : "false"}
set output to ""
set collected to 0
tell application "Mail"
  ${scope}
  repeat with mb in scopeMailboxes
    if collected >= ${limit} then exit repeat
    try
      set matches to (messages of mb${whereClause})
      set matchCount to count of matches
      if matchCount > 0 then
        set startIdx to matchCount
        set endIdx to matchCount - ((${limit} - collected) * 3) + 1
        if endIdx < 1 then set endIdx to 1
        repeat with i from startIdx to endIdx by -1
          if collected >= ${limit} then exit repeat
          set msg to item i of matches
          if requireAttachments then
            if (count of mail attachments of msg) is 0 then
              -- skip
            else
              set my_keep to true
            end if
          else
            set my_keep to true
          end if
          if my_keep is true then
            if toFilter is not "" then
              set toMatch to false
              try
                repeat with r in (to recipients of msg)
                  if (address of r) contains toFilter then
                    set toMatch to true
                    exit repeat
                  end if
                end repeat
              end try
              if not toMatch then set my_keep to false
            end if
          end if
          if my_keep is true then
            try
              set mid to (message id of msg) as string
            on error
              set mid to ""
            end try
            set subj to (subject of msg) as string
            set sndr to (sender of msg) as string
            set dt to (date received of msg) as string
            set wasRead to read status of msg
            set wasFlagged to flagged status of msg
            try
              set wasReplied to was replied to of msg
            on error
              set wasReplied to false
            end try
            set attCount to count of mail attachments of msg
            set acctName to (name of (account of mb)) as string
            set mboxName to (name of mb) as string
            -- preview omitted in bulk loops to keep them fast; use get_message for full body
            set output to output & mid & fldSep & acctName & fldSep & mboxName & fldSep & subj & fldSep & sndr & fldSep & dt & fldSep & (wasRead as string) & fldSep & (wasFlagged as string) & fldSep & (attCount as string) & fldSep & "" & fldSep & (wasReplied as string) & recSep
            set collected to collected + 1
          end if
          set my_keep to false
        end repeat
      end if
    on error errMsg
      -- skip mailboxes that error (transient sync issues, locked folders, etc.)
    end try
  end repeat
end tell
return output
`;
  const out = await runAppleScript(script);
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
