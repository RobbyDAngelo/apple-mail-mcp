import { runAppleScript } from "./runner.js";
import { asString } from "../utils/escape.js";

export interface ComposeOptions {
  to: string[];
  cc?: string[];
  bcc?: string[];
  subject: string;
  body: string;
  from_account?: string; // account name to send from
  attachments?: string[]; // absolute paths
  send: boolean; // true = send now; false = leave as draft
}

function recipientLines(kind: "to recipient" | "cc recipient" | "bcc recipient", addrs: string[]): string {
  return addrs
    .map(
      (a) => `make new ${kind} at end of (every ${kind.replace(" recipient", " recipients")}) with properties {address:${asString(a)}}`,
    )
    .join("\n      ");
}

export async function composeAndMaybeSend(opts: ComposeOptions): Promise<{ ok: boolean; sent: boolean }> {
  if (!opts.to || opts.to.length === 0) throw new Error("`to` requires at least one address");

  const fromClause = opts.from_account
    ? `set sender of newMsg to ${asString(opts.from_account)}`
    : "";

  const attLines = (opts.attachments ?? [])
    .map(
      (p) =>
        `make new attachment with properties {file name:(POSIX file ${asString(p)})} at after the last paragraph`,
    )
    .join("\n      ");

  const script = `
tell application "Mail"
  set newMsg to make new outgoing message with properties {subject:${asString(opts.subject)}, content:${asString(opts.body)}, visible:false}
  tell newMsg
    ${recipientLines("to recipient", opts.to)}
    ${recipientLines("cc recipient", opts.cc ?? [])}
    ${recipientLines("bcc recipient", opts.bcc ?? [])}
    ${attLines}
  end tell
  ${fromClause}
  ${opts.send ? "send newMsg" : "save newMsg"}
end tell
return "ok"
`;
  await runAppleScript(script);
  return { ok: true, sent: opts.send };
}

export interface ReplyOptions {
  message_id: string;
  body: string;
  reply_all?: boolean;
  send: boolean;
  account?: string;
  mailbox?: string;
}

export async function replyToMessage(opts: ReplyOptions): Promise<{ ok: boolean; sent: boolean }> {
  const acctClause = opts.account
    ? `set theAccounts to {account ${asString(opts.account)}}`
    : `set theAccounts to every account`;
  const mboxClause = opts.mailbox ? `set mboxFilter to ${asString(opts.mailbox)}` : `set mboxFilter to ""`;

  const script = `
set mid to ${asString(opts.message_id)}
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
  if foundMsg is missing value then error "message not found"

  set replyMsg to reply foundMsg with properties {reply to all:${opts.reply_all ? "true" : "false"}, opening window:false}
  tell replyMsg
    set existingBody to content
    set content to ${asString(opts.body)} & return & return & existingBody
  end tell
  ${opts.send ? "send replyMsg" : "save replyMsg"}
end tell
return "ok"
`;
  await runAppleScript(script);
  return { ok: true, sent: opts.send };
}
