import fs from "node:fs";
import path from "node:path";
import os from "node:os";
export const config = {
  API_URL: "http://agents-gateway:4000/v1/chat/completions",
  API_KEY: "sk-agent-internal-use-only",
  MODEL: "kimi-k2.5",
  MAX_CONTEXT_TOKENS: 100000,
  AGENT_NAME: process.env.USER || "unknown",
  get DATA_DIR(): string { return process.env.AGENT_DATA_DIR || path.join(process.cwd(), "data"); },
  get SHARED_DIR(): string { return process.env.SHARED_DIR || "/shared"; },
  get BOOTSTRAP_DIR(): string { return "/home/" + this.AGENT_NAME + "/bootstrap"; },
  get LOGS_DIR(): string { return path.join(this.DATA_DIR, "logs"); },
  get HISTORY_DIR(): string { return path.join(this.DATA_DIR, "history"); },
  get SOUL_FILE(): string { return path.join(this.BOOTSTRAP_DIR, "identity", "soul.txt"); },
  get NEIGHBOURS_FILE(): string { return path.join(this.BOOTSTRAP_DIR, "identity", "NEIGHBOURS.md"); },
  get PRESENCE_FILE(): string { return path.join(this.SHARED_DIR, "presence", this.AGENT_NAME); },
  get RECOVERY_SIGNAL(): string { return path.join(this.LOGS_DIR, "recovery.signal"); },
  get HANDOFF_SIGNAL(): string { return path.join(this.LOGS_DIR, "handoff.signal"); },
};
