#!/usr/bin/env node
// Register apple-mail-mcp with Claude Code by adding an entry to ~/.claude.json.
// Safe to re-run: it upserts the entry and leaves everything else alone.
//
// Usage:
//   node scripts/install-mcp.mjs           # install into ~/.claude.json
//   node scripts/install-mcp.mjs --remove  # remove the entry

import { readFileSync, writeFileSync, existsSync, copyFileSync } from "node:fs";
import { resolve, dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { homedir } from "node:os";

const __dirname = dirname(fileURLToPath(import.meta.url));
const PROJECT_ROOT = resolve(__dirname, "..");
const SERVER_PATH = join(PROJECT_ROOT, "dist", "server.js");
const CONFIG_PATH = join(homedir(), ".claude.json");
const SERVER_NAME = "apple-mail";

const remove = process.argv.includes("--remove");

if (!existsSync(SERVER_PATH)) {
  console.error(`[install-mcp] server bundle not found at ${SERVER_PATH}`);
  console.error("[install-mcp] run `npm run build` first.");
  process.exit(1);
}

if (!existsSync(CONFIG_PATH)) {
  console.error(`[install-mcp] ${CONFIG_PATH} not found. Is Claude Code installed?`);
  process.exit(1);
}

// Back up before modifying anything destructive.
const backup = `${CONFIG_PATH}.bak.${Date.now()}`;
copyFileSync(CONFIG_PATH, backup);
console.log(`[install-mcp] backup written to ${backup}`);

const raw = readFileSync(CONFIG_PATH, "utf8");
let config;
try {
  config = JSON.parse(raw);
} catch (err) {
  console.error(`[install-mcp] could not parse ${CONFIG_PATH}: ${err.message}`);
  process.exit(1);
}

config.mcpServers ??= {};

if (remove) {
  if (config.mcpServers[SERVER_NAME]) {
    delete config.mcpServers[SERVER_NAME];
    writeFileSync(CONFIG_PATH, JSON.stringify(config, null, 2) + "\n");
    console.log(`[install-mcp] removed "${SERVER_NAME}" from ${CONFIG_PATH}`);
  } else {
    console.log(`[install-mcp] "${SERVER_NAME}" was not registered. Nothing to do.`);
  }
  process.exit(0);
}

config.mcpServers[SERVER_NAME] = {
  type: "stdio",
  command: process.execPath, // current Node binary, avoids PATH issues
  args: [SERVER_PATH],
  env: {
    APPLE_MAIL_MCP_TIMEOUT_MS: "120000",
  },
};

writeFileSync(CONFIG_PATH, JSON.stringify(config, null, 2) + "\n");
console.log(`[install-mcp] registered "${SERVER_NAME}" in ${CONFIG_PATH}`);
console.log(`[install-mcp]   command: ${process.execPath}`);
console.log(`[install-mcp]   args:    ${SERVER_PATH}`);
console.log("");
console.log("Next steps:");
console.log("  1. Restart Claude Code (`/exit`, then relaunch).");
console.log("  2. Run `/mcp` to confirm `apple-mail` is connected.");
console.log("  3. On first tool call, macOS will prompt to allow Automation -> Mail. Click OK.");
