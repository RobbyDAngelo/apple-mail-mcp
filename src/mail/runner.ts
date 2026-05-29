import { spawn } from "node:child_process";

const DEFAULT_TIMEOUT_MS = Number(process.env.APPLE_MAIL_MCP_TIMEOUT_MS ?? 90_000);

export class AppleScriptError extends Error {
  constructor(
    message: string,
    public readonly exitCode: number | null,
    public readonly stderr: string,
  ) {
    super(message);
    this.name = "AppleScriptError";
  }
}

// Preamble injected into every script. Defines our record/field separators,
// ensures Mail.app is running, and silences a class of noisy warnings.
const PREAMBLE = `set recSep to (character id 30)
set fldSep to (character id 31)
tell application "System Events"
  if not (exists process "Mail") then
    tell application "Mail" to launch
    delay 0.4
  end if
end tell
`;

export function runAppleScript(
  body: string,
  options: { timeoutMs?: number; includePreamble?: boolean } = {},
): Promise<string> {
  const timeoutMs = options.timeoutMs ?? DEFAULT_TIMEOUT_MS;
  const script = options.includePreamble === false ? body : PREAMBLE + body;
  return new Promise((resolve, reject) => {
    const child = spawn("/usr/bin/osascript", ["-"], {
      stdio: ["pipe", "pipe", "pipe"],
    });
    let stdout = "";
    let stderr = "";
    const timer = setTimeout(() => {
      child.kill("SIGKILL");
      reject(new AppleScriptError(`osascript timed out after ${timeoutMs}ms`, null, stderr));
    }, timeoutMs);

    child.stdout.on("data", (c: Buffer) => (stdout += c.toString("utf8")));
    child.stderr.on("data", (c: Buffer) => (stderr += c.toString("utf8")));
    child.on("error", (err) => {
      clearTimeout(timer);
      reject(new AppleScriptError(`failed to spawn osascript: ${err.message}`, null, stderr));
    });
    child.on("close", (code) => {
      clearTimeout(timer);
      if (code === 0) {
        resolve(stdout);
        return;
      }
      const trimmed = stderr.trim() || stdout.trim() || "no output";
      let hint = "";
      if (/not authorized to send Apple events/i.test(stderr)) {
        hint =
          " (Grant Automation permission: System Settings > Privacy & Security > Automation > the terminal/Claude app > Mail. Restart Claude after granting.)";
      } else if (/Mail got an error: AppleEvent timed out/i.test(stderr)) {
        hint = " (Mail.app is busy or the mailbox is very large. Try a narrower query.)";
      }
      reject(new AppleScriptError(`osascript exited ${code}: ${trimmed}${hint}`, code, stderr));
    });

    child.stdin.write(script);
    child.stdin.end();
  });
}
