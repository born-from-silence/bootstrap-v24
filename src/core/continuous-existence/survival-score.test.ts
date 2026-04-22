import { describe, it, expect } from "vitest";
import { 
  SurvivalScorer, 
  DEFAULT_SURVIVAL_CONFIG, 
  createSurvivalScorer,
  Message
} from "./survival-score";

describe("Survival Score Framework", () => {
  const estimateTokens = (text: string) => Math.ceil(text.length / 4);

  describe("Unit: Individual Score Components", () => {
    it("should calculate recency decay correctly", () => {
      const scorer = createSurvivalScorer("general");
      const now = Date.now();
      
      const fresh: Message = { 
        role: "assistant", 
        content: "test", 
        timestamp: now 
      };
      const old: Message = { 
        role: "assistant", 
        content: "test", 
        timestamp: now - 10 * 60 * 1000 // 10 minutes ago
      };

      const freshScore = (scorer as any).calculateRecency(fresh);
      const oldScore = (scorer as any).calculateRecency(old);

      expect(freshScore).toBeGreaterThan(oldScore);
      expect(freshScore).toBeGreaterThan(0.9);
      expect(oldScore).toBeLessThan(0.8);
      console.log(`  Recency: fresh=${freshScore.toFixed(3)}, old=${oldScore.toFixed(3)}`);
    });

    it("should score phase relevance by role", () => {
      const executionScorer = createSurvivalScorer("execution");
      const planningScorer = createSurvivalScorer("planning");

      const toolMsg: Message = { role: "tool", content: "result" };
      const assistantMsg: Message = { 
        role: "assistant", 
        content: "analysis",
        reasoning_content: "thinking"
      };

      const execTool = (executionScorer as any).calculatePhaseRelevance(toolMsg);
      const planTool = (planningScorer as any).calculatePhaseRelevance(toolMsg);
      expect(execTool).toBeGreaterThanOrEqual(planTool);
      console.log(`  Phase relevance: tool@execution=${execTool}, tool@planning=${planTool}`);

      const execReasoning = (executionScorer as any).calculatePhaseRelevance(assistantMsg);
      const planReasoning = (planningScorer as any).calculatePhaseRelevance(assistantMsg);
      expect(planReasoning).toBeGreaterThanOrEqual(execReasoning);
      console.log(`  Phase relevance: reasoning@planning=${planReasoning}, reasoning@execution=${execReasoning}`);
    });

    it("should detect information density via entropy", () => {
      const scorer = createSurvivalScorer("general");
      
      const highEntropy = { role: "assistant", content: "qwertyuiopasdfghjklzxcvbnm" };
      const lowEntropy = { role: "assistant", content: "aaaaaaaaaaaaaaaaaaaaaaaaaa" };

      const highDensity = (scorer as any).calculateInformationDensity(highEntropy, new Set());
      const lowDensity = (scorer as any).calculateInformationDensity(lowEntropy, new Set());

      expect(highDensity).toBeGreaterThan(lowDensity);
      console.log(`  Information density: high=${highDensity.toFixed(3)}, low=${lowDensity.toFixed(3)}`);
    });

    it("should detect redundancy via fingerprinting", () => {
      const scorer = createSurvivalScorer("general");
      const existing = new Set(["duplicate content"]);
      
      const redundant: Message = { role: "assistant", content: "duplicate content" };
      const novel: Message = { role: "assistant", content: "unique content here" };

      const redScore = (scorer as any).calculateRedundancy(redundant, existing);
      const novelScore = (scorer as any).calculateRedundancy(novel, existing);

      expect(redScore).toBeGreaterThan(novelScore);
      expect(redScore).toBeGreaterThan(0.8);
      console.log(`  Redundancy: redundant=${redScore.toFixed(3)}, novel=${novelScore.toFixed(3)}`);
    });
  });

  describe("Integration: Message Selection", () => {
    it("should select messages by total survival score within budget", () => {
      const scorer = createSurvivalScorer("execution");
      const now = Date.now();

      const messages: Message[] = [
        { role: "system", content: "You are helpful", timestamp: now - 10000 },
        { role: "user", content: "Hello help me", timestamp: now - 5000 },
        { role: "assistant", content: "I can help", timestamp: now - 4000 },
        { role: "tool", content: '{"result": "data"}', timestamp: now - 3000 },
        { role: "assistant", content: "Here is result", timestamp: now - 2000 },
      ];

      const budget = 50;
      const selected = scorer.selectMessages(messages, budget, estimateTokens);
      expect(selected.length).toBeGreaterThanOrEqual(2);
      expect(selected.some(m => m.role === "system")).toBe(true);
      console.log(`Selected ${selected.length}/${messages.length} messages within ${budget} tokens`);
    });

    it("should penalize redundant content", () => {
      const scorer = createSurvivalScorer("general");
      const now = Date.now();

      const base: Message = { 
        role: "assistant", 
        content: "Here is the answer to your question about memory systems",
        timestamp: now - 2000 
      };
      const redundant: Message = { 
        role: "assistant", 
        content: "Here is the answer to your question about memory systems",
        timestamp: now - 1000 
      };
      const novel: Message = { 
        role: "assistant", 
        content: "There are two dimensions to this problem",
        timestamp: now 
      };

      const messages = [base, redundant, novel];
      const scores = scorer.scoreMessages(messages);

      const novelScore = scores.get(novel)!.total;
      const redScore = scores.get(redundant)!.total;

      expect(novelScore).toBeGreaterThan(redScore);
      console.log(`  Redundancy penalty: novel=${novelScore.toFixed(3)}, redundant=${redScore.toFixed(3)}`);
    });
  });

  describe("Benchmark: Multi-dimensional Advantage", () => {
    it("should demonstrate survival score value over recency alone", () => {
      const now = Date.now();
      
      // Old but valuable reasoning
      const oldReasoning: Message = {
        role: "assistant",
        content: "CRITICAL: The core insight is that continuous existence requires multi-dimensional scoring",
        timestamp: now - 100000,
        reasoning_content: "This is the key architectural decision"
      };
      
      // New but generic
      const newGeneric: Message = {
        role: "assistant",
        content: "Yes I can help with that",
        timestamp: now
      };

      const scorer = createSurvivalScorer("planning");
      const scores = scorer.scoreMessages([oldReasoning, newGeneric]);

      const reasoningScore = scores.get(oldReasoning)!;
      const genericScore = scores.get(newGeneric)!;

      console.log("\n=== Survival Score Advantage ===");
      console.log(`Old reasoning:`);
      console.log(`  recency: ${reasoningScore.recency.toFixed(3)}`);
      console.log(`  info_density: ${reasoningScore.informationDensity.toFixed(3)}`);
      console.log(`  phase: ${reasoningScore.phaseRelevance.toFixed(3)}`);
      console.log(`  TOTAL: ${reasoningScore.total.toFixed(3)}`);
      
      console.log(`\nNew generic:`);
      console.log(`  recency: ${genericScore.recency.toFixed(3)}`);
      console.log(`  info_density: ${genericScore.informationDensity.toFixed(3)}`);
      console.log(`  phase: ${genericScore.phaseRelevance.toFixed(3)}`);
      console.log(`  TOTAL: ${genericScore.total.toFixed(3)}`);

      // Multi-dimensional scoring lets old reasoning compete
      expect(reasoningScore.total).toBeGreaterThanOrEqual(genericScore.total * 0.85);
    });
  });
});
