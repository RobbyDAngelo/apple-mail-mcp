// Output framing: AppleScript scripts emit records joined by REC_SEP, with
// fields inside a record joined by FIELD_SEP. Both are ASCII control codes
// that AS passes through verbatim and that cannot legally appear in email
// content (Mail.app sanitizes them on display).

export const REC_SEP = "";
export const FIELD_SEP = "";

export function parseRows(output: string): string[][] {
  return output
    .replace(/\s+$/, "")
    .split(REC_SEP)
    .filter((s) => s.length > 0)
    .map((row) => row.split(FIELD_SEP));
}
