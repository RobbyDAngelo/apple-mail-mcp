import { runAppleScript } from "./runner.js";
import { parseRows } from "../utils/parse.js";
import { asString } from "../utils/escape.js";
import type { MailAccount, Mailbox } from "../utils/types.js";

export async function listAccounts(): Promise<MailAccount[]> {
  const script = `
set output to ""
tell application "Mail"
  repeat with acct in every account
    set acctId to (id of acct) as string
    set acctName to (name of acct) as string
    try
      set acctType to (account type of acct) as string
    on error
      set acctType to "unknown"
    end try
    set acctEnabled to enabled of acct
    try
      set emails to email addresses of acct
      set AppleScript's text item delimiters to ","
      set emailStr to emails as string
      set AppleScript's text item delimiters to ""
    on error
      set emailStr to ""
    end try
    set output to output & acctId & fldSep & acctName & fldSep & acctType & fldSep & emailStr & fldSep & (acctEnabled as string) & recSep
  end repeat
end tell
return output
`;
  const out = await runAppleScript(script);
  return parseRows(out).map(([id, name, account_type, emails, enabled]) => ({
    id: id ?? "",
    name: name ?? "",
    account_type: account_type ?? "unknown",
    email_addresses: emails ? emails.split(",").filter((s) => s.length > 0) : [],
    enabled: enabled === "true",
  }));
}

export async function listMailboxes(account?: string): Promise<Mailbox[]> {
  const target = account
    ? `set theAccounts to {account ${asString(account)}}`
    : `set theAccounts to every account`;
  const script = `
set output to ""
tell application "Mail"
  ${target}
  repeat with acct in theAccounts
    set acctName to (name of acct) as string
    repeat with mb in every mailbox of acct
      try
        set mbName to (name of mb) as string
        set mbUnread to unread count of mb
        set mbTotal to (count of messages of mb)
        set output to output & acctName & fldSep & mbName & fldSep & (mbUnread as string) & fldSep & (mbTotal as string) & recSep
      end try
    end repeat
  end repeat
end tell
return output
`;
  const out = await runAppleScript(script);
  return parseRows(out).map(([acct, name, unread, total]) => ({
    account: acct ?? "",
    name: name ?? "",
    unread_count: Number(unread ?? 0) || 0,
    message_count: Number(total ?? 0) || 0,
  }));
}
