import { runAppleScript } from "./runner.js";
import { asString } from "../utils/escape.js";

// Shared snippet that finds a message by its RFC 822 Message-ID across all mailboxes,
// optionally narrowed to an account/mailbox. Sets `foundMsg` or `missing value`.
function locateScript(message_id: string, account?: string, mailbox?: string): string {
  const acctClause = account
    ? `set theAccounts to {account ${asString(account)}}`
    : `set theAccounts to every account`;
  const mboxClause = mailbox ? `set mboxFilter to ${asString(mailbox)}` : `set mboxFilter to ""`;
  return `
set mid to ${asString(message_id)}
${acctClause}
${mboxClause}
set foundMsg to missing value
tell application "Mail"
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
end tell
`;
}

export async function setReadStatus(opts: {
  message_id: string;
  read: boolean;
  account?: string;
  mailbox?: string;
}): Promise<{ ok: boolean }> {
  const script = `
${locateScript(opts.message_id, opts.account, opts.mailbox)}
tell application "Mail"
  if foundMsg is missing value then error "message not found"
  set read status of foundMsg to ${opts.read ? "true" : "false"}
end tell
return "ok"
`;
  await runAppleScript(script);
  return { ok: true };
}

export async function setFlagStatus(opts: {
  message_id: string;
  flagged: boolean;
  account?: string;
  mailbox?: string;
}): Promise<{ ok: boolean }> {
  const script = `
${locateScript(opts.message_id, opts.account, opts.mailbox)}
tell application "Mail"
  if foundMsg is missing value then error "message not found"
  set flagged status of foundMsg to ${opts.flagged ? "true" : "false"}
end tell
return "ok"
`;
  await runAppleScript(script);
  return { ok: true };
}

export async function moveMessage(opts: {
  message_id: string;
  destination_account: string;
  destination_mailbox: string;
  source_account?: string;
  source_mailbox?: string;
}): Promise<{ ok: boolean }> {
  const script = `
${locateScript(opts.message_id, opts.source_account, opts.source_mailbox)}
tell application "Mail"
  if foundMsg is missing value then error "message not found"
  set destMbox to mailbox ${asString(opts.destination_mailbox)} of account ${asString(opts.destination_account)}
  move foundMsg to destMbox
end tell
return "ok"
`;
  await runAppleScript(script);
  return { ok: true };
}

// Mail.app does not expose a hard delete; "delete message" moves to the
// account's Trash mailbox, which is the standard user behavior. Empty Trash
// is intentionally not exposed (too destructive for an automated tool).
export async function trashMessage(opts: {
  message_id: string;
  account?: string;
  mailbox?: string;
}): Promise<{ ok: boolean }> {
  const script = `
${locateScript(opts.message_id, opts.account, opts.mailbox)}
tell application "Mail"
  if foundMsg is missing value then error "message not found"
  delete foundMsg
end tell
return "ok"
`;
  await runAppleScript(script);
  return { ok: true };
}
