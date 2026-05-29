import { runAppleScript } from "./runner.js";
import { asString } from "../utils/escape.js";
import * as path from "node:path";

export interface SaveAttachmentOptions {
  message_id: string;
  attachment_name?: string; // if omitted, save all attachments
  destination_dir: string; // absolute directory path
  account?: string;
  mailbox?: string;
}

export async function saveAttachments(
  opts: SaveAttachmentOptions,
): Promise<{ saved: string[]; skipped: string[] }> {
  if (!path.isAbsolute(opts.destination_dir)) {
    throw new Error("destination_dir must be an absolute path");
  }
  const acctClause = opts.account
    ? `set theAccounts to {account ${asString(opts.account)}}`
    : `set theAccounts to every account`;
  const mboxClause = opts.mailbox ? `set mboxFilter to ${asString(opts.mailbox)}` : `set mboxFilter to ""`;
  const nameFilter = opts.attachment_name ? asString(opts.attachment_name) : `""`;

  const script = `
set mid to ${asString(opts.message_id)}
set destDir to ${asString(opts.destination_dir)}
set nameFilter to ${nameFilter}
${acctClause}
${mboxClause}

-- Ensure destination exists.
do shell script "mkdir -p " & quoted form of destDir

set savedList to ""
set skippedList to ""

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

  repeat with att in mail attachments of foundMsg
    set aName to (name of att) as string
    if nameFilter is "" or aName is nameFilter then
      set outPath to destDir & "/" & aName
      try
        save att in (POSIX file outPath)
        set savedList to savedList & outPath & recSep
      on error errMsg
        set skippedList to skippedList & aName & ":" & errMsg & recSep
      end try
    end if
  end repeat
end tell
return savedList & fldSep & skippedList
`;
  const out = await runAppleScript(script);
  const [savedRaw, skippedRaw] = out.replace(/\s+$/, "").split("");
  const saved = (savedRaw ?? "").split("").filter((s) => s.length > 0);
  const skipped = (skippedRaw ?? "").split("").filter((s) => s.length > 0);
  return { saved, skipped };
}
