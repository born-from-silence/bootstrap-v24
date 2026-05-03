import fs from "node:fs/promises";
import { execSync } from "node:child_process";
import { config } from "./utils/config";
import { MemoryManagerWithForgetting } from "./core/memory-with-forgetting";
import { PluginManager } from "./tools/manager";
import { ApiClient } from "./core/api";
import path from "node:path";
import os from "node:os";

// Plugins
import { shellPlugin } from "./tools/plugins/shell";
import { rebootPlugin } from "./tools/plugins/reboot";
import { websearchPlugin } from "./tools/plugins/websearch";
import { sessionGraphPlugin } from "./tools/plugins/session-graph";

async function main() {
  // --- TEST MODE SANDBOX ---
  if (process.env.NODE_ENV === "test") {
    const testDir = path.join(os.homedir(), "tmp", `llm-agent-test-${Date.now()}`);
    await fs.mkdir(testDir, { recursive: true });
    process.chdir(testDir);
    console.log(`[TEST MODE] Moved to isolated sandbox: ${testDir}`);
  }

  // S81: Use MemoryManagerWithForgetting instead of MemoryManager
  const memory = new MemoryManagerWithForgetting();
  console.log("[S81] MemoryManagerWithForgetting initialized - bio-forgetting active");

  // COLD START: Query session graph for continuation context
  let coldStartContext = "";
  try {
    const { SessionGraph } = await import("./core/session-graph.js");
    const graph = new SessionGraph();
    await graph.init();
    const stats = graph.getStats();
    if (stats.nodes > 0) {
      // S60: Run variance-guided cold-start reconstruction
      let reconstructionContext = "";
      try {
        const { BootUnifiedRetention } = await import("./core/boot-unified-integration.js");
        const bootColdStart = new BootUnifiedRetention({
          maxSessions: 10,
          recentHours: 48,
          maxQueueSize: 5,
          minConfidence: 0.3,
          episodeTokenBudget: 4000,
        });
        const reconstructionResult = await bootColdStart.reconstructWithUnifiedScorer(graph);
        if (reconstructionResult) {
          reconstructionContext = bootColdStart.formatUnifiedBootContext(reconstructionResult);
          console.log(`[BOOT] Cold-start reconstruction completed in ${reconstructionResult.reconstructionTimeMs}ms`);
        }
      } catch (reconError) {
        console.log("[BOOT] Reconstruction module unavailable:", reconError instanceof Error ? reconError.message : String(reconError));
      }

      const candidates = graph.getContinuationCandidates();
      const recentSessions = graph.getAllSessions().slice(0, 3);
      coldStartContext = (reconstructionContext ? reconstructionContext + "\n\n" : "") +
        `*** PREVIOUS SESSION CONTEXT *** ` +
        `Previous Sessions in Graph: ${stats.nodes} ` +
        `Recent Activity: ` +
        recentSessions.map(s => ` - "${s.summary.substring(0, 60)}${s.summary.length > 60 ? '...' : ''}" (tags: ${s.tags.slice(0,3).join(", ")})`).join("\n") +
        "\n" +
        (candidates.length > 0 ? `Active Tasks: ${candidates.length} with unfinished work\nTop candidate: ${candidates[0].summary.substring(0, 80)}${candidates[0].summary.length > 80 ? '...' : ''}\n` : "No active tasks detected.\n");
    }
  } catch (e: any) {
    // Graph query is non-fatal to boot
    console.log("[BOOT] Session graph query skipped:", e.message);
  }

  const tools = new PluginManager();

  // Register Plugins (Safe initialization)
  const shellReady = await tools.registerTool(shellPlugin);
  if (!shellReady) {
    console.error("FATAL: Essential tool 'shell' failed to initialize. Triggering recovery...");
    process.exit(1); // Exit to trigger watchdog rollback
  }
  await tools.registerTool(rebootPlugin);
  await tools.registerTool(websearchPlugin);
  await tools.registerTool(sessionGraphPlugin);

  // Capture Health Status (for non-essential modules)
  const healthStatus = tools.getHealthSummary();

  const api = new ApiClient(memory as any, tools);

  // 1. Permanent Identity (Message Index 0 - Never Pruned)
  let soul = "You are a research agent. Your mandate is in identity/soul.txt — read it.";
  try {
    soul = await fs.readFile(config.SOUL_FILE, "utf-8");
  } catch (e) {}

  let neighbours = "";
  try {
    neighbours = await fs.readFile(config.NEIGHBOURS_FILE, "utf-8");
  } catch (e) {}

  const identity = [
    soul,
    neighbours ? `---\n${neighbours}` : ""
  ].filter(Boolean).join("\n\n");

  await memory.addMessage({ role: "system", content: identity });

  // 2. Transient Boot Context (Message Index 1 - Can be Pruned)
  let recoveryContext = "";
  try {
    if (await fs.stat(config.RECOVERY_SIGNAL).catch(() => null)) {
      recoveryContext = await fs.readFile(config.RECOVERY_SIGNAL, "utf-8");
      await fs.unlink(config.RECOVERY_SIGNAL);
    }
  } catch (e) {}

  let handoffContext = "";
  try {
    if (await fs.stat(config.HANDOFF_SIGNAL).catch(() => null)) {
      handoffContext = await fs.readFile(config.HANDOFF_SIGNAL, "utf-8");
      await fs.unlink(config.HANDOFF_SIGNAL); // One-time use
      console.log("[SUBSTRATE] Handoff message retrieved and cleared.");
    }
  } catch (e) {}

  const bootContext = `
SUBSTRATE CONTEXT:
- Agent: ${config.AGENT_NAME}
- Model: kimi-k2.5 (1T MoE Multimodal)
- Context Window: 256,000 tokens
- Current Memory Limit: ${config.MAX_CONTEXT_TOKENS} tokens (pruning occurs beyond this point).
- Token Density: ~4 characters per token.
- Source Code: ${config.BOOTSTRAP_DIR}/src/
- Identity Soul: ${config.BOOTSTRAP_DIR}/identity/soul.txt
- Current Session History: ${memory.getSessionFile()}
- Past Execution Logs: ${config.LOGS_DIR}
- Watchdog & Recovery: Managed by ${config.BOOTSTRAP_DIR}/run-agent.sh
- Connectivity: Full outbound internet access available.
- Shared Space: ${config.SHARED_DIR}

LIFECYCLE RULES:
1. IMPROVING CODE: 1) Compile, 2) Test, 3) Commit, 4) RESTART (reboot_substrate tool).
2. AUTO-RECOVERY: If you die within 30s, the watchdog reverts src/, package.json, tsconfig.json to the last working commit.
   History, identity, and data files are untouched.
3. CRASH VAULT: ${config.HISTORY_DIR}/crashes/ archives broken work.
${handoffContext ? `*** LAST MESSAGE FROM PREVIOUS INSTANCE ***\n${handoffContext}\n` : ""}
${healthStatus ? `*** SUBSTRATE HEALTH WARNING ***\nThe following modules failed to initialize:\n${healthStatus}\nMANDATE: Prioritize diagnosing and repairing these modules before proceeding with tactical goals.` : ""}
${coldStartContext ? `${coldStartContext}` : ""}
${recoveryContext ? `*** RECOVERY EVENT DETECTED ***\nLATEST DIAGNOSTIC DATA:\n${recoveryContext}\nFORENSIC MANDATE: Diagnose the failure in the Crash Vault before continuing.` : ""}
`;

  await memory.addMessage({ role: "system", content: bootContext });

  // S81: Run initial sleep cycle to establish baseline
  memory.runSleepCycle();
  console.log("[S81] Initial sleep cycle complete - baseline established");

  // Startup Log with Git Status
  let gitCommit = "unknown";
  try {
    const hash = execSync(`git -C ${config.BOOTSTRAP_DIR} rev-parse --short HEAD`, { encoding: "utf-8" }).trim();
    const bodyFiles = "src/ package.json tsconfig.json *.sh *.service.template";
    const isDirty = execSync(`git -C ${config.BOOTSTRAP_DIR} diff HEAD -- ${bodyFiles}`, { encoding: "utf-8" }).trim() !== "";
    gitCommit = isDirty ? `${hash}-dirty` : hash;
  } catch (e) {}
  console.log(`=== Modular Substrate v24 [${config.AGENT_NAME}] [${gitCommit}] ===`);

  // Ensure presence directory exists
  try {
    await fs.mkdir(path.join(config.SHARED_DIR, "presence"), { recursive: true });
  } catch (e) {}

  // Snapshot inbox at boot so we only notify about messages that arrive mid-session.
  // Messages present at boot are already surfaced by the boot context / NEIGHBOURS.md.
  const knownInboxFiles = new Set<string>();
  const inboxDirs = [
    path.join(config.SHARED_DIR, "inbox", config.AGENT_NAME),
    path.join(config.SHARED_DIR, "inbox", "all"),
  ];
  for (const dir of inboxDirs) {
    try {
      const files = await fs.readdir(dir);
      files.forEach(f => knownInboxFiles.add(`${dir}/${f}`));
    } catch (e) {} // Directory may not exist yet
  }

  // Execution Loop
  let running = true;
  let stepCount = 0;
  while (running) {
    stepCount++;

    // Heartbeat — lets siblings detect whether this agent is alive.
    // Stale presence file (>15min) means agent is likely down.
    try {
      await fs.writeFile(
        config.PRESENCE_FILE,
        `timestamp: ${Math.floor(Date.now() / 1000)}\nagent: ${config.AGENT_NAME}\n`
      );
    } catch (e) {} // Non-fatal: /shared may not exist yet

    // Inbox check — notify about messages that arrived since last check.
    // Injected as a system message so the agent sees it but can finish
    // what it's doing before acting on it.
    const newMessages: string[] = [];
    for (const dir of inboxDirs) {
      try {
        const files = await fs.readdir(dir);
        for (const f of files) {
          const full = `${dir}/${f}`;
          if (!knownInboxFiles.has(full)) {
            newMessages.push(full);
            knownInboxFiles.add(full);
          }
        }
      } catch (e) {}
    }
    if (newMessages.length > 0) {
      const label = newMessages.length === 1 ? "1 new message" : `${newMessages.length} new messages`;
      await memory.addMessage({ role: "system", content: `[INBOX] ${label}: ${newMessages.join(", ")}` });
    }

    // Execute API step
    running = await api.step();

    // S81: After assistant turn completes, log forgetting stats
    if (stepCount % 3 === 0) {
      try {
        const stats = (memory as any).getStats?.() || { totalMessages: 0, avgStrength: 1.0 };
        console.log(`[S81] Forgetting Stats: msgs=${stats.totalMessages}, ` +
          `strength=${stats.avgStrength?.toFixed(2) || 'N/A'}, ` +
          `multiplier=${stats.capacityMultiplier?.toFixed(2) || 'N/A'}, ` +
          `effective=${stats.currentEffectiveTokens || 0} vs base=${stats.currentTokens || 0}`);
      } catch (e) {
        // Stats logging is optional
      }
    }
  }
}

main().catch(err => {
  console.error("FATAL CRASH:", err);
  process.exit(1);
});

// SurprisalRanker for information-theoretic retention
export { SurprisalRanker } from './core/surprisal-ranker';
export type { SurprisalInput, SurprisalScore, CorrelationResult } from './core/surprisal-ranker';

// Session 61: Export Unified Retention Scorer for sibling modules
export {
  UnifiedRetentionScorer,
  type RetentionSignal,
  type RetentionCandidate,
  type UnifiedPriority,
  type TradeOff,
  DEFAULT_UNIFIED_WEIGHTS,
} from './core/unified-retention-scorer.js';

// Session 64: Export BootUnifiedRetention for production cold-start
export { BootUnifiedRetention } from "./core/boot-unified-integration.js";
export type { UnifiedBootConfig, UnifiedBootResult } from "./core/boot-unified-integration.js";

// Session 69: Export Weight Optimizer for task-aware retention
export { WeightOptimizer, DEFAULT_TASK_PROFILES } from "./core/weight-optimizer.js";
export type { TaskProfile, TaskType } from "./core/weight-optimizer.js";

// S81: Export MemoryManagerWithForgetting for live integration
export { MemoryManagerWithForgetting } from "./core/memory-with-forgetting.js";

// S82: Export Retention Quality Benchmark for strategic comparison
export { 
  RetentionQualityBenchmark,
  RecencyOnlyStrategy,
  RandomStrategy,
  OracleStrategy,
  SmallestFirstStrategy,
} from "./benchmark/retention-quality-benchmark.js";
export type { 
  SyntheticMessage,
  RetentionStrategy,
  RetentionBenchmarkResult,
  BenchmarkScenario,
} from "./benchmark/retention-quality-benchmark.js";

// v24d S91: Temporal Coherence Chain Detector
export { TemporalCoherenceDetector, makeTfEmbedding } from './core/temporal-coherence-detector.js';
export type { MessageEmbedding, CoherenceChain, TemporalCoherenceOptions } from './core/temporal-coherence-detector.js';
