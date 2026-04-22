import { describe, it, expect } from "vitest";
import {
  PhaseDiversityStrategy,
  PhaseDensityStrategy,
  applyPhaseBoost,
  PHASE_BOOSTS_4,
  type CognitiveItem,
  type SessionPhase,
} from "./phase-diversity-integration";

function createHardCaseItems(phase: SessionPhase): CognitiveItem[] {
  const items: CognitiveItem[] = [
    {
      id: "declarative_1",
      category: "declarative",
      content: "System configuration with key-value pairs",
      tokenCount: 15,
      baseConfidence: 0.95,
      phase,
    },
    {
      id: "episodic_1",
      category: "episodic",
      content: "On March 15th, encountered a situation",
      tokenCount: 20,
      baseConfidence: 0.88,
      phase,
    },
    {
      id: "procedural_1",
      category: "procedural",
      content: "To deploy: first pull the image",
      tokenCount: 18,
      baseConfidence: 0.92,
      phase,
    },
    {
      id: "operational_1",
      category: "operational",
      content: "API call failed with 502 error",
      tokenCount: 12,
      baseConfidence: 0.85,
      phase,
    },
  ];
  return items;
}

describe("Phase-Diversity Integration - Finding", () => {
  describe("Phase-boost mechanics", () => {
    it("should show operational boosted to 1.275 in execution phase", () => {
      const items = createHardCaseItems("execution");
      const operational = items.find(i => i.category === "operational")!;
      const boosted = applyPhaseBoost(operational, "execution");
      expect(boosted).toBeCloseTo(1.275, 2);
    });

    it("should show procedural boosted to 1.288 in execution phase", () => {
      const items = createHardCaseItems("execution");
      const procedural = items.find(i => i.category === "procedural")!;
      const boosted = applyPhaseBoost(procedural, "execution");
      expect(boosted).toBeCloseTo(1.288, 2);
    });

    it("should show procedural EDGES operational in execution phase", () => {
      const items = createHardCaseItems("execution");
      const operational = applyPhaseBoost(items.find(i => i.category === "operational")!, "execution");
      const procedural = applyPhaseBoost(items.find(i => i.category === "procedural")!, "execution");
      expect(procedural).toBeGreaterThan(operational);
      expect(procedural - operational).toBeCloseTo(0.013, 3);
    });
  });

  describe("Integration Finding: Phase + Diversity", () => {
    it("should recover 75 percent coverage as expected (L4 working)", () => {
      const items = createHardCaseItems("execution");
      const strategy = new PhaseDiversityStrategy(60, "execution");
      const result = strategy.select(items);
      expect(result.coveragePercentage).toBeGreaterThanOrEqual(75);
      expect(result.tokensUsed).toBeLessThanOrEqual(60);
      console.log("Diversity result:", {
        recovered: result.categoriesRecovered,
        coverage: result.coveragePercentage,
        tokens: result.tokensUsed,
        items: result.items.map(i => ({ cat: i.category, tokens: i.tokenCount })),
      });
    });

    it("should make execution-phase content competitive (proof of L2 concept)", () => {
      const items = createHardCaseItems("execution");
      const operationalBoost = applyPhaseBoost(items.find(i => i.category === "operational")!, "execution");
      const declarativeBoost = applyPhaseBoost(items.find(i => i.category === "declarative")!, "execution");
      expect(operationalBoost).toBeGreaterThan(declarativeBoost);
    });
  });
});
