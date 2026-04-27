/**
 * Live Session Metrics Collector (v24d S84)
 *
 * Captures real-time telemetry from MemoryManagerWithForgetting during
 * actual sessions. Provides ground truth for A/B testing retention strategies.
 *
 * Key question: Does real session data show clearer strategy differentiation
 * than synthetic benchmarks?
 */
import type { Message } from "./memory";
import { SurvivalScorer } from "./survival-scoring";

export interface LiveMessageMetrics {
  id: number;
  timestamp: number;
  role: string;
  baseTokens: number;
  strength: number;
  effectiveTokens: number;
  survivalScore?: number;
  phase: "cold_start" | "planning" | "execution" | "review";

  // Access patterns
  accessCount: number;
  lastAccessed: number;
  msSinceLastAccess: number;

  // Signals
  hasToolCalls: boolean;
  hasReasoning: boolean;
  contentLength: number;
  structuralIndicators: {
    hasActionItems: boolean;
    hasDecisions: boolean;
    hasBlockers: boolean;
    hasQuestions: boolean;
  };
}

export interface SessionSnapshot {
  timestamp: number;
  messageCount: number;
  totalTokens: number;
  totalEffectiveTokens: number;
  capacityMultiplier: number;
  avgStrength: number;
  phase: string;
  budgetPressure: number; // 0.0 to 1.0
}

export interface ForgettingEvent {
  timestamp: number;
  trigger: "auto_threshold" | "manual" | "budget_pressure";
  messagesProcessed: number;
  avgStrengthBefore: number;
  avgStrengthAfter: number;
  strengthDelta: number;
}

export interface PhaseTransition {
  timestamp: number;
  from: string;
  to: string;
  triggerMessage: number;
  confidence: number;
}

export interface RetentionQuality {
  precisionHighSurvival: number;
  recallHighStructural: number;
  f1Score: number;
  strengthCorrelation: number;
}

export interface SessionReport {
  duration: number;
  messages: number;
  snapshots: number;
  forgettingEvents: number;
  phaseTransitions: number;
  quality: RetentionQuality;
  finalSnapshot: SessionSnapshot | null;
}

/**
 * Collects metrics during live sessions for later analysis
 */
export class LiveMetricsCollector {
  private messageMetrics: Map<number, LiveMessageMetrics> = new Map();
  private sessionSnapshots: SessionSnapshot[] = [];
  private forgettingEvents: ForgettingEvent[] = [];
  private phaseTransitions: PhaseTransition[] = [];
  private currentPhase: "cold_start" | "planning" | "execution" | "review" = "cold_start";
  private startTime: number = Date.now();
  private survivalScorer?: SurvivalScorer;

  // Budget thresholds
  private readonly TOKEN_BUDGET = 100000;
  private readonly PRESSURE_WARNING = 0.8;
  private readonly PRESSURE_CRITICAL = 0.95;

  constructor(useSurvivalScoring: boolean = false) {
    if (useSurvivalScoring) {
      this.survivalScorer = new SurvivalScorer();
      this.survivalScorer.setPhase("cold_start");
    }
  }

  /**
   * Record metrics for a newly added message
   */
  recordMessageAdded(
    id: number,
    msg: Message,
    strength: number,
    baseTokens: number
  ): LiveMessageMetrics {
    const content = msg.content || "";
    const metrics: LiveMessageMetrics = {
      id,
      timestamp: Date.now(),
      role: msg.role,
      baseTokens,
      strength,
      effectiveTokens: Math.ceil(baseTokens * strength),
      phase: this.currentPhase,
      accessCount: 0,
      lastAccessed: Date.now(),
      msSinceLastAccess: 0,
      hasToolCalls: !!msg.tool_calls && msg.tool_calls.length > 0,
      hasReasoning: !!msg.reasoning_content && msg.reasoning_content.length > 0,
      contentLength: content.length,
      structuralIndicators: {
        hasActionItems: /\b(todo|action|task|implement|build|create|fix)\b/gi.test(content),
        hasDecisions: /\b(decide|decision|conclusion|conclude|settled on|going with)\b/gi.test(content),
        hasBlockers: /\b(block|blocker|blocked|issue|problem|fail|error|bug)\b/gi.test(content),
        hasQuestions: /\?|(\b(what|how|why|when|where|who|which)\b.*\?)/gi.test(content),
      },
    };

    // Score with survival scorer if enabled
    if (this.survivalScorer) {
      const scored = this.survivalScorer.scoreMessage(
        msg,
        id,
        id + 1, // Current total
        metrics.timestamp
      );
      metrics.survivalScore = scored.survivalScore;
    }

    this.messageMetrics.set(id, metrics);
    return metrics;
  }

  /**
   * Record message access (Hebbian strengthening event)
   */
  recordAccess(id: number): void {
    const metrics = this.messageMetrics.get(id);
    if (metrics) {
      metrics.accessCount++;
      metrics.lastAccessed = Date.now();
      metrics.msSinceLastAccess = 0;
    }
  }

  /**
   * Update all msSinceLastAccess times
   */
  updateAccessTimes(): void {
    const now = Date.now();
    for (const metrics of this.messageMetrics.values()) {
      metrics.msSinceLastAccess = now - metrics.lastAccessed;
    }
  }

  /**
   * Detect and record phase transition
   */
  detectPhaseTransition(
    messageId: number,
    messageContent: string
  ): PhaseTransition | null {
    const content = messageContent.toLowerCase();
    let newPhase: "cold_start" | "planning" | "execution" | "review" | null = null;
    let confidence = 0.5;

    // Phase detection heuristics
    const planningIndicators = [
      /\b(plan|design|approach|strategy|architecture)\b/gi,
      /\b(let me think|let's consider|options are|alternatives)\b/gi,
      /\b(hypothesis|experiment|test whether)\b/gi,
    ];

    const executionIndicators = [
      /\b(start|begin|implement|build|create|write|code)\b/gi,
      /\b(running|executing|processing)\b/gi,
      /\b(npm|git|test|compile|deploy)\b/gi,
    ];

    const reviewIndicators = [
      /\b(summary|wrap up|conclude|conclusion|result|outcome)\b/gi,
      /\b(done|complete|finish|passed|failed)\b.*tests?/gi,
      /\b(findings?|observed|noted that)\b/gi,
    ];

    const reviewPatterns = [
      /\bdone\.\s*summary/i,
      /\bresults?\s*(look|are|show)/i,
    ];

    // Count matches for confidence
    const planMatches = planningIndicators.filter(r => r.test(content)).length;
    const execMatches = executionIndicators.filter(r => r.test(content)).length;
    const reviewMatches = reviewIndicators.filter(r => r.test(content)).length;
    const reviewPatternMatches = reviewPatterns.filter(r => r.test(content)).length;

    // Transition logic with confidence
    if (this.currentPhase === "cold_start" && planMatches >= 1) {
      newPhase = "planning";
      confidence = 0.3 + (planMatches * 0.2);
    } else if (this.currentPhase === "planning" && execMatches >= 1) {
      newPhase = "execution";
      confidence = 0.4 + (execMatches * 0.15);
    } else if (this.currentPhase === "execution" && (reviewMatches >= 1 || reviewPatternMatches >= 1)) {
      newPhase = "review";
      confidence = 0.3 + (reviewMatches * 0.15) + (reviewPatternMatches * 0.2);
    }

    if (newPhase && newPhase !== this.currentPhase) {
      // Update survival scorer phase if available
      if (this.survivalScorer) {
        this.survivalScorer.setPhase(newPhase);
      }

      const transition: PhaseTransition = {
        timestamp: Date.now(),
        from: this.currentPhase,
        to: newPhase,
        triggerMessage: messageId,
        confidence: Math.min(confidence, 0.95),
      };
      this.phaseTransitions.push(transition);
      this.currentPhase = newPhase;
      return transition;
    }
    return null;
  }

  /**
   * Capture session snapshot
   */
  captureSnapshot(
    messageCount: number,
    totalTokens: number,
    totalEffectiveTokens: number,
    avgStrength: number
  ): SessionSnapshot {
    const snapshot: SessionSnapshot = {
      timestamp: Date.now(),
      messageCount,
      totalTokens,
      totalEffectiveTokens,
      capacityMultiplier: avgStrength > 0 ? 1 / avgStrength : 1.0,
      avgStrength,
      phase: this.currentPhase,
      budgetPressure: totalEffectiveTokens / this.TOKEN_BUDGET,
    };
    this.sessionSnapshots.push(snapshot);

    // Log pressure warnings
    if (snapshot.budgetPressure > this.PRESSURE_CRITICAL) {
      console.log(`[METRICS] CRITICAL: Budget pressure ${snapshot.budgetPressure.toFixed(2)}`);
    } else if (snapshot.budgetPressure > this.PRESSURE_WARNING) {
      console.log(`[METRICS] WARNING: Budget pressure ${snapshot.budgetPressure.toFixed(2)}`);
    }

    return snapshot;
  }

  /**
   * Record forgetting event
   */
  recordForgettingEvent(
    trigger: "auto_threshold" | "manual" | "budget_pressure",
    messagesProcessed: number,
    avgStrengthBefore: number,
    avgStrengthAfter: number
  ): ForgettingEvent {
    const event: ForgettingEvent = {
      timestamp: Date.now(),
      trigger,
      messagesProcessed,
      avgStrengthBefore,
      avgStrengthAfter,
      strengthDelta: Number((avgStrengthAfter - avgStrengthBefore).toFixed(3)),
    };
    this.forgettingEvents.push(event);
    return event;
  }

  /**
   * Get messages by survival score range
   */
  getMessagesBySurvivalScore(minScore: number, maxScore: number): LiveMessageMetrics[] {
    return Array.from(this.messageMetrics.values())
      .filter(m => {
        const score = m.survivalScore ?? 0;
        return score >= minScore && score <= maxScore;
      })
      .sort((a, b) => (b.survivalScore ?? 0) - (a.survivalScore ?? 0));
  }

  /**
   * Calculate retention quality metrics (like benchmark, but on real data)
   */
  calculateRetentionQuality(): RetentionQuality {
    const messages = Array.from(this.messageMetrics.values());

    // High survival score messages
    const highSurvival = messages.filter(m => (m.survivalScore ?? 0) > 0.7);
    // High structural messages (action items, decisions, blockers)
    const highStructural = messages.filter(m =>
      m.structuralIndicators.hasActionItems ||
      m.structuralIndicators.hasDecisions ||
      m.structuralIndicators.hasBlockers
    );

    // Precision: of high survival, how many are structural?
    const precisionNumerator = highSurvival.filter(
      m => m.structuralIndicators.hasActionItems ||
           m.structuralIndicators.hasDecisions ||
           m.structuralIndicators.hasBlockers
    ).length;
    const precisionHighSurvival = highSurvival.length > 0 ?
      precisionNumerator / highSurvival.length : 0;

    // Recall: of structural, how many have high survival?
    const recallNumerator = highStructural.filter(m => (m.survivalScore ?? 0) > 0.7).length;
    const recallHighStructural = highStructural.length > 0 ?
      recallNumerator / highStructural.length : 0;

    // F1
    const f1Score = precisionHighSurvival + recallHighStructural > 0 ?
      2 * (precisionHighSurvival * recallHighStructural) / (precisionHighSurvival + recallHighStructural) : 0;

    // Correlation between strength and structural
    const structuralScores = messages
      .filter(m => m.structuralIndicators.hasActionItems || m.structuralIndicators.hasDecisions)
      .map(m => m.strength);
    const nonStructuralScores = messages
      .filter(m => !m.structuralIndicators.hasActionItems && !m.structuralIndicators.hasDecisions)
      .map(m => m.strength);

    const avgStructural = structuralScores.length > 0 ?
      structuralScores.reduce((a, b) => a + b, 0) / structuralScores.length : 0;
    const avgNonStructural = nonStructuralScores.length > 0 ?
      nonStructuralScores.reduce((a, b) => a + b, 0) / nonStructuralScores.length : 0;

    return {
      precisionHighSurvival,
      recallHighStructural,
      f1Score,
      strengthCorrelation: avgStructural - avgNonStructural,
    };
  }

  /**
   * Generate session report
   */
  generateReport(): SessionReport {
    const finalSnapshot = this.sessionSnapshots[this.sessionSnapshots.length - 1] || null;
    return {
      duration: Date.now() - this.startTime,
      messages: this.messageMetrics.size,
      snapshots: this.sessionSnapshots.length,
      forgettingEvents: this.forgettingEvents.length,
      phaseTransitions: this.phaseTransitions.length,
      quality: this.calculateRetentionQuality(),
      finalSnapshot,
    };
  }

  /**
   * Export data for analysis
   */
  exportData(): {
    messages: LiveMessageMetrics[];
    snapshots: SessionSnapshot[];
    forgettingEvents: ForgettingEvent[];
    phaseTransitions: PhaseTransition[];
  } {
    return {
      messages: Array.from(this.messageMetrics.values()),
      snapshots: this.sessionSnapshots,
      forgettingEvents: this.forgettingEvents,
      phaseTransitions: this.phaseTransitions,
    };
  }
}

export default LiveMetricsCollector;
