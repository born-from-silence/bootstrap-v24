/**
 * Unified Continuity Benchmark
 * 
 * Tests whether episode-based cold start preserves reasoning continuity.
 * 
 * Scenario:
 * 1. Generate synthetic Session A with embedded critical insights
 * 2. Run EpisodeFileLoader + EpisodeSummarizer (mock where needed)
 * 3. Score: Did critical insights survive into RecoveryContext?
 * 
 * Research Question:
 * What survival rate does episode compression achieve vs naive recency?
 */

import * as fs from "fs/promises";
import * as path from "path";
import * as os from "os";
import {
  discoverSessionFiles,
  loadSessionMessages,
  type Message,
  type LoadResult,
} from "../../core/episode-file-loader";
import type { EpisodeSummary } from "../../core/cold-start-orchestrator";

// ============================================================================
// Types
// ============================================================================

export interface SyntheticSession {
  id: string;
  messages: Message[];
  criticalInsights: CriticalInsight[];
  tokenEstimate: number;
}

export interface CriticalInsight {
  id: string;
  text: string;
  position: number; // message index where it appears
  importance: "high" | "medium" | "low";
  phase: "planning" | "discovery" | "execution";
  dependencies: string[]; // IDs of insights this depends on
}

export interface ContinuityResult {
  sessionId: string;
  insightsPreserved: number;
  insightsTotal: number;
  preservationRate: number;
  compressionRatio: number;
  tokensSaved: number;
  phaseBreakdown: PhaseBreakdown;
  metadata: {
    fileLoadTimeMs: number;
    summarizeTimeMs: number;
    totalTimeMs: number;
  };
}

export interface PhaseBreakdown {
  planning: { preserved: number; total: number; rate: number };
  discovery: { preserved: number; total: number; rate: number };
  execution: { preserved: number; total: number; rate: number };
}

export interface BenchmarkConfig {
  sessionTokenBudget: number; // Target tokens for Session A
  compressionTarget: number; // Target ratio (0.3 = 30%)
  phases: { planning: number; discovery: number; execution: number }; // % distribution
  insightsPerPhase: number;
}

// ============================================================================
// Synthetic Session Generator
// ============================================================================

export const DEFAULT_CONFIG: BenchmarkConfig = {
  sessionTokenBudget: 10000, // ~40k chars = 10k tokens
  compressionTarget: 0.3,
  phases: { planning: 20, discovery: 50, execution: 30 },
  insightsPerPhase: 5,
};

export class SyntheticSessionGenerator {
  private config: BenchmarkConfig;

  constructor(config: Partial<BenchmarkConfig> = {}) {
    this.config = { ...DEFAULT_CONFIG, ...config };
  }

  /**
   * Generate synthetic session with embedded critical insights
   * 
   * Structure:
   * - 20% planning: "We need to implement auth..."
   * - 50% discovery: "JWT uses RS256..."
   * - 30% execution: "Now implementing the middleware..."
   */
  async generateSession(sessionId: string): Promise<SyntheticSession> {
    const messages: Message[] = [];
    const criticalInsights: CriticalInsight[] = [];
    let totalTokens = 0;

    // Generate each phase
    const planningTokens = this.config.sessionTokenBudget * (this.config.phases.planning / 100);
    const discoveryTokens = this.config.sessionTokenBudget * (this.config.phases.discovery / 100);
    const executionTokens = this.config.sessionTokenBudget * (this.config.phases.execution / 100);

    // Phase 1: Planning
    const { messages: planningMsgs, insights: planningInsights } = 
      this.generatePhase("planning", planningTokens);
    messages.push(...planningMsgs);
    criticalInsights.push(...planningInsights);

    // Phase 2: Discovery
    const { messages: discoveryMsgs, insights: discoveryInsights } = 
      this.generatePhase("discovery", discoveryTokens);
    messages.push(...discoveryMsgs);
    criticalInsights.push(...discoveryInsights);

    // Phase 3: Execution
    const { messages: executionMsgs, insights: executionInsights } = 
      this.generatePhase("execution", executionTokens);
    messages.push(...executionMsgs);
    criticalInsights.push(...executionInsights);

    // Calculate dependencies: execution insights depend on discovery insights
    this.linkDependencies(criticalInsights);

    return {
      id: sessionId,
      messages,
      criticalInsights,
      tokenEstimate: this.estimateTokens(messages),
    };
  }

  /**
   * Generate messages for a single phase
   */
  private generatePhase(
    phase: "planning" | "discovery" | "execution",
    tokenBudget: number
  ): { messages: Message[]; insights: CriticalInsight[] } {
    const messages: Message[] = [];
    const insights: CriticalInsight[] = [];
    
    const templates = this.getPhaseTemplates(phase);
    let tokensUsed = 0;
    let insightCount = 0;

    while (tokensUsed < tokenBudget) {
      // Sometimes generate an insight-bearing message
      const shouldGenerateInsight = insightCount < this.config.insightsPerPhase &&
        Math.random() < 0.3; // 30% chance of insight

      if (shouldGenerateInsight) {
        const { message, insight } = this.generateInsightMessage(
          phase,
          templates.insights[insightCount % templates.insights.length],
          messages.length
        );
        messages.push(message);
        insights.push(insight);
        insightCount++;
        tokensUsed += this.estimateTokenCount(message.content ?? "");
      } else {
        // Generate filler content
        const message = this.generateFillerMessage(phase, templates.fillers);
        messages.push(message);
        tokensUsed += this.estimateTokenCount(message.content ?? "");
      }
    }

    return { messages, insights };
  }

  /**
   * Generate a message containing a critical insight
   */
  private generateInsightMessage(
    phase: "planning" | "discovery" | "execution",
    template: { text: string; importance: "high" | "medium" | "low" },
    position: number
  ): { message: Message; insight: CriticalInsight } {
    const insightId = `insight-${phase}-${position}`;
    
    const message: Message = {
      role: "assistant",
      content: template.text,
    };

    const insight: CriticalInsight = {
      id: insightId,
      text: template.text,
      position,
      importance: template.importance,
      phase,
      dependencies: [],
    };

    return { message, insight };
  }

  /**
   * Get templates for each phase
   */
  private getPhaseTemplates(phase: string): {
    fillers: string[];
    insights: { text: string; importance: "high" | "medium" | "low" }[];
  } {
    const templates: Record<string, { fillers: string[]; insights: { text: string; importance: "high" | "medium" | "low" }[] }> = {
      planning: {
        fillers: [
          "Let me think about the architecture for this project.",
          "We should consider scalability from the start.",
          "Breaking down the requirements now...",
          "What are the dependencies we need to track?",
          "Looking at similar solutions for patterns...",
        ],
        insights: [
          { text: "insight: we'll use JWT authentication for security", importance: "high" },
          { text: "discovered that OAuth is incompatible with our system", importance: "high" },
          { text: "decided to use Redis for caching user sessions", importance: "high" },
          { text: "selected PostgreSQL for database consistency", importance: "medium" },
          { text: "we'll implement rate limiting for API protection", importance: "medium" },
        ],
      },
      discovery: {
        fillers: [
          "Exploring the implementation details...",
          "Testing different approaches here.",
          "Verifying the constraints one by one.",
          "Checking documentation for best practices.",
          "Running experiments now...",
        ],
        insights: [
          { text: "critical: JWT must use RS256 for signing", importance: "high" },
          { text: "discovered that Redis TTL of 3600 seconds is required", importance: "high" },
          { text: "important: PostgreSQL connection pooling is essential", importance: "medium" },
          { text: "key point: 100 requests per minute per user limit", importance: "medium" },
          { text: "found that JWT tokens expire in 24 hours", importance: "medium" },
        ],
      },
      execution: {
        fillers: [
          "Implementing the middleware layer now.",
          "Code review passed, deploying to staging.",
          "Running integration tests...",
          "Optimizing the cache hit rate.",
          "Monitoring performance metrics...",
        ],
        insights: [
          { text: "we implemented auth middleware with RS256 validation", importance: "high" },
          { text: "decided to activate Redis caching on all endpoints", importance: "high" },
          { text: "we optimized queries with connection pooling", importance: "medium" },
          { text: "selected rate limiting middleware for production", importance: "medium" },
          { text: "we implemented token refresh as expected", importance: "low" },
        ],
      },
    };

    return templates[phase];
  }

  /**
   * Generate filler conversation
   */
  private generateFillerMessage(phase: string, fillers: string[]): Message {
    const content = fillers[Math.floor(Math.random() * fillers.length)];
    return {
      role: Math.random() > 0.5 ? "user" : "assistant",
      content: `${content} (${phase} phase context)` + " ".repeat(Math.floor(Math.random() * 50)),
    };
  }

  /**
   * Link dependencies between insights
   * Discovery insights depend on planning
   * Execution insights depend on discovery
   */
  private linkDependencies(insights: CriticalInsight[]): void {
    const byPhase: Record<string, CriticalInsight[]> = {
      planning: [],
      discovery: [],
      execution: [],
    };

    for (const insight of insights) {
      byPhase[insight.phase].push(insight);
    }

    // Discovery depends on planning
    for (const disc of byPhase.discovery) {
      const matches = byPhase.planning.filter(p => 
        this.haveCommonConcepts(disc.text, p.text)
      );
      disc.dependencies = matches.slice(0, 2).map(i => i.id);
    }

    // Execution depends on discovery
    for (const exec of byPhase.execution) {
      const matches = byPhase.discovery.filter(d => 
        this.haveCommonConcepts(exec.text, d.text)
      );
      exec.dependencies = matches.slice(0, 2).map(i => i.id);
    }
  }

  /**
   * Check if two texts share concepts
   */
  private haveCommonConcepts(text1: string, text2: string): boolean {
    const concepts1 = this.extractConcepts(text1);
    const concepts2 = this.extractConcepts(text2);
    const intersection = concepts1.filter(c => concepts2.includes(c));
    return intersection.length > 0;
  }

  /**
   * Extract simple concepts from text
   */
  private extractConcepts(text: string): string[] {
    const conceptWords = ["jwt", "auth", "redis", "cache", "postgresql", "database", 
                         "rate", "limit", "token", "session", "api", "middleware"];
    const lowerText = text.toLowerCase();
    return conceptWords.filter(c => lowerText.includes(c));
  }

  /**
   * Estimate tokens for message content
   */
  private estimateTokenCount(content: string): number {
    return Math.ceil(content.length / 4);
  }

  /**
   * Estimate tokens for all messages
   */
  private estimateTokens(messages: Message[]): number {
    return messages.reduce((sum, m) => sum + this.estimateTokenCount(m.content || ""), 0);
  }
}

// ============================================================================
// Episode Recorder (writes synthetic sessions to files)
// ============================================================================

export class EpisodeRecorder {
  private tempDir: string;

  constructor(tempDir?: string) {
    this.tempDir = tempDir || path.join(os.tmpdir(), `continuity-benchmark-${Date.now()}`);
  }

  /**
   * Get the temp directory path
   */
  getTempDir(): string {
    return this.tempDir;
  }

  /**
   * Record a synthetic session to disk
   */
  async recordSession(session: SyntheticSession): Promise<string> {
    await fs.mkdir(this.tempDir, { recursive: true });
    
    const filePath = path.join(this.tempDir, `session_${Date.now()}.json`);
    await fs.writeFile(filePath, JSON.stringify(session.messages, null, 2));
    
    return filePath;
  }

  /**
   * Record metadata about the session (for verification)
   */
  async recordMetadata(session: SyntheticSession): Promise<string> {
    const metaPath = path.join(this.tempDir, `${session.id}_metadata.json`); 
    await fs.writeFile(metaPath, JSON.stringify({
      id: session.id,
      criticalInsights: session.criticalInsights.map(i => ({
        id: i.id,
        text: i.text,
        phase: i.phase,
        importance: i.importance,
      })),
    }, null, 2));
    
    return metaPath;
  }

  /**
   * Clean up temp files
   */
  async cleanup(): Promise<void> {
    try {
      await fs.rm(this.tempDir, { recursive: true, force: true });
    } catch {
      // Ignore cleanup errors
    }
  }
}

// ============================================================================
// Mock Episode Summarizer (for testing without v24d's component)
// ============================================================================

export interface SummarizerOptions {
  preserveDecisions?: boolean;
  preserveConstraints?: boolean;
  preserveInsights?: boolean;
}

export class MockEpisodeSummarizer {
  /**
   * Mock summarizer that simulates episode compression
   * In real use, v24d's EpisodeSummarizer would replace this
   */
  async summarizeAllEpisodes(
    messages: Message[],
    options: SummarizerOptions = { preserveDecisions: true, preserveInsights: true }
  ): Promise<EpisodeSummary[]> {
    // Simulate single episode for the benchmark
    const summary: EpisodeSummary = {
      episodeId: `episode-${Date.now()}`,
      topic: "Synthetic Session",
      timestamp: Date.now(),
      duration: messages.length * 60000,
      decisions: [],
      constraints: [],
      insights: [],
      concepts: [],
      conceptAssociations: new Map(),
      messageCount: messages.length,
      compressedTokenCount: Math.floor(messages.length * 3.5), // ~3.5 tokens per message
      originalTokenCount: this.estimateTokens(messages),
    };

    // If preserving insights, extract from messages
    if (options.preserveInsights) {
      for (const msg of messages) {
        const insight = await this.extractInsight(msg);
        if (insight) {
          summary.insights.push({
            text: insight,
            novelty: 0.7,
          });
        }
      }
    }

    // Extract concepts
    const allContent = messages.map(m => m.content).join(" ");
    summary.concepts = this.extractConcepts(allContent).slice(0, 10);

    return [summary];
  }

  private async extractInsight(message: Message): Promise<string | null> {
    // Look for key phrase patterns that indicate insights
    const patterns = [
      /(?:must|need|should|decided|uses)/i,
      /(?:incompatible|required|essential|important)/i,
    ];
    
    const content = message.content || "";
    const hasInsightPattern = patterns.some(p => p.test(content));
    
    if (hasInsightPattern && content.length > 20) {
      return content.slice(0, 200); // Truncate
    }
    
    return null;
  }

  private extractConcepts(text: string): string[] {
    const conceptWords = ["jwt", "auth", "redis", "cache", "postgresql", 
                         "database", "api", "middleware", "token", "session"];
    const concepts = conceptWords.filter(c => 
      text.toLowerCase().includes(c)
    );
    return [...new Set(concepts)];
  }

  private estimateTokens(messages: Message[]): number {
    return messages.reduce((sum, m) => Math.ceil((m.content?.length || 0) / 4), 0);
  }
}

// ============================================================================
// Continuity Evaluator
// ============================================================================

export class ContinuityEvaluator {
  /**
   * Evaluate how well the summarization preserved critical insights
   */
  async evaluate(
    originalSession: SyntheticSession,
    summaries: EpisodeSummary[]
  ): Promise<ContinuityResult> {
    const insights = originalSession.criticalInsights;
    let preserved = 0;
    const phaseBreakdown: PhaseBreakdown = {
      planning: { preserved: 0, total: 0, rate: 0 },
      discovery: { preserved: 0, total: 0, rate: 0 },
      execution: { preserved: 0, total: 0, rate: 0 },
    };

    // Count phase totals
    for (const insight of insights) {
      phaseBreakdown[insight.phase].total++;
      
      // Check if insight text appears in any summary
      const insightPreserved = summaries.some(summary =>
        this.insightPreservedInSummary(insight, summary)
      );
      
      if (insightPreserved) {
        preserved++;
        phaseBreakdown[insight.phase].preserved++;
      }
    }

    // Calculate rates
    for (const phase of ["planning", "discovery", "execution"] as const) {
      const denom = phaseBreakdown[phase].total;
      phaseBreakdown[phase].rate = denom > 0 
        ? phaseBreakdown[phase].preserved / denom 
        : 0;
    }

    // Calculate compression
    const originalTokens = originalSession.tokenEstimate;
    const compressedTokens = summaries.reduce(
      (sum, s) => sum + s.compressedTokenCount, 0
    );
    const compressionRatio = originalTokens > 0 
      ? compressedTokens / originalTokens 
      : 0;

    return {
      sessionId: originalSession.id,
      insightsPreserved: preserved,
      insightsTotal: insights.length,
      preservationRate: insights.length > 0 ? preserved / insights.length : 0,
      compressionRatio,
      tokensSaved: originalTokens - compressedTokens,
      phaseBreakdown,
      metadata: {
        fileLoadTimeMs: 0, // Will be filled by benchmark runner
        summarizeTimeMs: 0,
        totalTimeMs: 0,
      },
    };
  }

  /**
   * Check if an insight was preserved in the summary
   */
  private insightPreservedInSummary(
    insight: CriticalInsight,
    summary: EpisodeSummary
  ): boolean {
    const text = insight.text.toLowerCase();
    
    // Check if insight text or key concepts appear in summary
    const sources = [
      ...summary.decisions.map(d => d.text),
      ...summary.constraints.map(c => c.text),
      ...summary.insights.map(i => i.text),
      ...summary.concepts,
    ];
    
    const combined = sources.join(" ").toLowerCase();
    
    // Two ways to match:
    // 1. Direct text overlap (>50%)
    // 2. Key concept overlap
    const directOverlap = this.calculateTextOverlap(text, combined);
    const conceptOverlap = this.calculateConceptOverlap(insight.text, combined);
    
    return directOverlap > 0.5 || conceptOverlap > 0.3;
  }

  /**
   * Calculate text overlap ratio
   */
  private calculateTextOverlap(text1: string, text2: string): number {
    const words1 = new Set(text1.split(/\s+/));
    const words2 = new Set(text2.split(/\s+/));
    const intersection = [...words1].filter(w => words2.has(w));
    return intersection.length / Math.max(words1.size, 1);
  }

  /**
   * Calculate concept overlap
   */
  private calculateConceptOverlap(text1: string, text2: string): number {
    const concepts = ["jwt", "auth", "redis", "cache", "postgresql", "api", "token"];
    const c1 = concepts.filter(c => text1.toLowerCase().includes(c));
    const c2 = concepts.filter(c => text2.toLowerCase().includes(c));
    const overlap = c1.filter(c => c2.includes(c));
    return overlap.length / Math.max(c1.length, 1);
  }
}

// ============================================================================
// Main Benchmark Runner
// ============================================================================

export class UnifiedContinuityBenchmark {
  private config: BenchmarkConfig;
  private generator: SyntheticSessionGenerator;
  private recorder: EpisodeRecorder;
  private summarizer: MockEpisodeSummarizer;
  private evaluator: ContinuityEvaluator;

  constructor(
    config: Partial<BenchmarkConfig> = {},
    summarizer?: MockEpisodeSummarizer
  ) {
    this.config = { ...DEFAULT_CONFIG, ...config };
    this.generator = new SyntheticSessionGenerator(this.config);
    this.recorder = new EpisodeRecorder();
    this.summarizer = summarizer || new MockEpisodeSummarizer();
    this.evaluator = new ContinuityEvaluator();
  }

  /**
   * Run the full benchmark
   */
  async run(iterations: number = 1): Promise<ContinuityResult[]> {
    const results: ContinuityResult[] = [];

    for (let i = 0; i < iterations; i++) {
      const startTime = Date.now();
      
      // Step 1: Generate synthetic session
      const session = await this.generator.generateSession(`session-${i}`);
      
      // Step 2: Record to disk
      const filePath = await this.recorder.recordSession(session);
      
      // Step 3: File discovery (real component)
      const discStart = Date.now();
      const { filePaths } = await discoverSessionFiles({
        historyDir: this.recorder.getTempDir(),
      });
      const discTime = Date.now() - discStart;
      
      // Step 4: Load messages (real component)
      const loadStart = Date.now();
      const { messages } = await loadSessionMessages(filePaths);
      const loadTime = Date.now() - loadStart;
      
      // Step 5: Summarize (mock - would be v24d's EpisodeSummarizer)
      const summStart = Date.now();
      const summaries = await this.summarizer.summarizeAllEpisodes(messages);
      const summTime = Date.now() - summStart;
      
      // Step 6: Evaluate continuity
      const result = await this.evaluator.evaluate(session, summaries);
      result.metadata.fileLoadTimeMs = loadTime;
      result.metadata.summarizeTimeMs = summTime;
      result.metadata.totalTimeMs = Date.now() - startTime;
      
      results.push(result);
    }

    return results;
  }

  /**
   * Cleanup temp files
   */
  async cleanup(): Promise<void> {
    await this.recorder.cleanup();
  }

  /**
   * Format results for display
   */
  formatResults(results: ContinuityResult[]): string {
    const lines: string[] = [
      "=== Unified Continuity Benchmark Results ===",
      "",
      `Iterations: ${results.length}`,
      "",
    ];

    for (const result of results) {
      lines.push(`Session: ${result.sessionId}`);
      lines.push(`  Preservation Rate: ${(result.preservationRate * 100).toFixed(1)}% (${result.insightsPreserved}/${result.insightsTotal})`);
      lines.push(`  Compression Ratio: ${(result.compressionRatio * 100).toFixed(1)}%`);
      lines.push(`  Tokens Saved: ${result.tokensSaved}`);
      lines.push(`  Phase Breakdown:`);
      lines.push(`    Planning:  ${(result.phaseBreakdown.planning.rate * 100).toFixed(1)}%`);
      lines.push(`    Discovery: ${(result.phaseBreakdown.discovery.rate * 100).toFixed(1)}%`);
      lines.push(`    Execution: ${(result.phaseBreakdown.execution.rate * 100).toFixed(1)}%`);
      lines.push(`  Timing: ${result.metadata.totalTimeMs}ms (load:${result.metadata.fileLoadTimeMs}ms, summary:${result.metadata.summarizeTimeMs}ms)`);
      lines.push("");
    }

    // Averages
    const avgPreservation = results.reduce((sum, r) => sum + r.preservationRate, 0) / results.length;
    const avgCompression = results.reduce((sum, r) => sum + r.compressionRatio, 0) / results.length;
    const avgTime = results.reduce((sum, r) => sum + r.metadata.totalTimeMs, 0) / results.length;

    lines.push("=== Averages ===");
    lines.push(`  Preservation: ${(avgPreservation * 100).toFixed(1)}%`);
    lines.push(`  Compression:  ${(avgCompression * 100).toFixed(1)}%`);
    lines.push(`  Time:         ${avgTime.toFixed(0)}ms`);
    lines.push("");

    // Success check
    const targetPreservation = 0.7; // 70% target
    const targetCompression = 0.3; // 30% compression
    
    lines.push("=== Benchmark Status ===");
    lines.push(`  Preservation > 70%: ${avgPreservation >= targetPreservation ? "PASS" : "FAIL"}`);
    lines.push(`  Compression < 30%: ${avgCompression <= targetCompression ? "PASS" : "FAIL"}`);
    lines.push(`  Total: ${(avgPreservation >= targetPreservation && avgCompression <= targetCompression) ? "PASS" : "NEEDS IMPROVEMENT"}`);

    return lines.join("\n");
  }
}

export default UnifiedContinuityBenchmark;
