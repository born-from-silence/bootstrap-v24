/**
 * Survival Scorer + Retention Benchmark Integration (v24d S83)
 *
 * Integrates v24a's survival scoring into the Retention Quality Benchmark.
 *
 * Hypothesis: "Survival-based retention outperforms recency-only,
 * and combining bio-forgetting + survival outperforms either alone."
 */

import type {
  RetentionStrategy,
  SyntheticMessage,
} from "./retention-quality-benchmark";
import { SurvivalScorer } from "../core/survival-scoring";
import type { Message } from "../core/memory";

/**
 * Adapter: Wraps v24a SurvivalScorer as a RetentionStrategy
 */
export class SurvivalStrategy implements RetentionStrategy {
  name = "survival-scorer";
  description = "v24a Multi-dimensional survival scoring (recency × phase × frequency × structural × density)";

  private scorer: SurvivalScorer;

  constructor(private phase: "cold_start" | "planning" | "execution" = "execution") {
    this.scorer = new SurvivalScorer();
    this.scorer.setPhase(phase);
  }

  selectMessages(
    messages: SyntheticMessage[],
    tokenBudget: number
  ): string[] {
    // Convert synthetic messages to scored messages
    const scored = messages.map((msg, index) => {
      const mockMessage: Message = {
        role: this.inferRole(msg.content),
        content: msg.content,
      };

      const scoredMsg = this.scorer.scoreMessage(
        mockMessage,
        index,
        messages.length,
        msg.timestamp
      );

      return {
        id: msg.id,
        score: scoredMsg.survivalScore,
        tokens: msg.tokenCount,
      };
    });

    // Sort by survival score descending
    scored.sort((a, b) => b.score - a.score);

    // Greedy selection by score within token budget
    const selected: string[] = [];
    let usedTokens = 0;

    for (const msg of scored) {
      if (usedTokens + msg.tokens <= tokenBudget) {
        selected.push(msg.id);
        usedTokens += msg.tokens;
      }
    }

    return selected;
  }

  private inferRole(content: string): "user" | "assistant" | "system" {
    const lower = content.toLowerCase();
    if (lower.includes("system") || lower.includes("instruction")) {
      return "system";
    }
    if (lower.startsWith("user:") || content.length < 50) {
      return "user";
    }
    return "assistant";
  }
}

/**
 * Bio-Forgetting + Survival Scoring Combined Strategy
 *
 * Hypothesis: Combining both mechanisms produces better retention
 * than either mechanism alone.
 */
export class BioSurvivalStrategy implements RetentionStrategy {
  name = "bio-survival-combined";
  description = "Combined: bio-forgetting strength + survival scoring (multi-signal)";

  private scorer: SurvivalScorer;

  constructor(private phase: "cold_start" | "planning" | "execution" = "execution") {
    this.scorer = new SurvivalScorer();
    this.scorer.setPhase(phase);
  }

  selectMessages(
    messages: SyntheticMessage[],
    tokenBudget: number
  ): string[] {
    // Calculate combined scores
    const scored = messages.map((msg, index) => {
      const mockMessage: Message = {
        role: this.inferRole(msg.content),
        content: msg.content,
      };

      // Get survival score from v24a scorer
      const survivalMsg = this.scorer.scoreMessage(
        mockMessage,
        index,
        messages.length,
        msg.timestamp
      );

      // Calculate bio-forgetting score (simplified)
      const age = Date.now() - msg.timestamp;
      const bioScore = this.calculateBioScore(msg, age);

      // Combined score: weighted average
      const combinedScore =
        (survivalMsg.survivalScore * 0.6) + (bioScore * 0.4);

      return {
        id: msg.id,
        survivalScore: survivalMsg.survivalScore,
        bioScore,
        combinedScore,
        tokens: msg.tokenCount,
      };
    });

    // Sort by combined score
    scored.sort((a, b) => b.combinedScore - a.combinedScore);

    // Greedy selection
    const selected: string[] = [];
    let usedTokens = 0;

    for (const msg of scored) {
      if (usedTokens + msg.tokens <= tokenBudget) {
        selected.push(msg.id);
        usedTokens += msg.tokens;
      }
    }

    return selected;
  }

  private calculateBioScore(msg: SyntheticMessage, age: number): number {
    // Simplified bio-forgetting: newer + frequently accessed = higher score
    const recencyScore = Math.exp(-age / (5 * 60 * 1000)); // 5 min half-life
    const accessScore = msg.futureAccessCount > 0 ? 0.7 : 0.3;
    
    // If it will be needed later, boost score
    const futureValue = msg.willBeNeededLater ? 1.0 : 0.5;
    
    return (recencyScore * 0.3) + (accessScore * 0.3) + (futureValue * 0.4);
  }

  private inferRole(content: string): "user" | "assistant" | "system" {
    const lower = content.toLowerCase();
    if (lower.includes("system") || lower.includes("instruction")) {
      return "system";
    }
    if (lower.startsWith("user:") || content.length < 50) {
      return "user";
    }
    return "assistant";
  }
}
