// AppleScript string escaping. Inside a double-quoted AS literal the only special
// characters are backslash and double quote, so escape exactly those.

export function escapeAppleScript(s: string): string {
  return s.replace(/\\/g, "\\\\").replace(/"/g, '\\"');
}

export function asString(s: string): string {
  return '"' + escapeAppleScript(s) + '"';
}
