import { describe, it, expect, beforeEach } from "vitest";
import {
  RetrievalTimingCalculator,
  calculateMemoryStrength,
  calculateConsolidationStatus,
  calculateNextOptimalAccess,
  EXPANDING_INTERVALS,
  DEFAULT_TIMING_CONFIG,
  type RehearsalEvent,
} from "./retrieval-timing";

describe("RetrievalTiming", () => {
  let calculator: RetrievalTimingCalculator;

  beforeEach(() => {
    calculator = new RetrievalTimingCalculator();
  });

  describe("Basic Construction", () => {
    it("should initialize with default config", () => {
      expect(new RetrievalTimingCalculator()).toBeDefined();
    });

    it("should accept custom config", () => {
      expect(new RetrievalTimingCalculator({ windowTolerance: 0.3 })).toBeDefined();
    });
  });

  describe("Message Initialization", () => {
    it("should initialize message timing", () => {
      const now = Date.now();
      const timing = calculator.initMessage("msg1", now);
      
      expect(timing.messageId).toBe("msg1");
      expect(timing.totalRehearsals).toBe(0);
      expect(timing.consolidationStatus).toBe("fresh");
    });

    it("should auto-generate timestamp", () => {
      const timing = calculator.initMessage("msg2");
      expect(timing.lastAccessed).toBeGreaterThan(0);
    });
  });

  describe("Rehearsal Recording", () => {
    it("should record active retrieval", () => {
      const timing = calculator.recordRehearsal("msg", { type: "active_retrieval" });
      
      expect(timing.totalRehearsals).toBe(1);
      expect(timing.rehearsalHistory[0]?.type).toBe("active_retrieval");
    });

    it("should increment interval index on each rehearsal", () => {
      calculator.initMessage("msg", 0);
      expect(calculator.getTiming("msg")?.optimalIntervalIdx).toBe(0);
      
      calculator.recordRehearsal("msg", { type: "active_retrieval" }, 1000);
      expect(calculator.getTiming("msg")?.optimalIntervalIdx).toBe(1);
      
      calculator.recordRehearsal("msg", { type: "active_retrieval" }, 2000);
      expect(calculator.getTiming("msg")?.optimalIntervalIdx).toBe(2);
    });

    it("should have initial nextOptimalAccess after init", () => {
      const now = 1000000;
      calculator.initMessage("msg", now);
      expect(calculator.getTiming("msg")?.nextOptimalAccess).toBe(now);
    });

    it("should update nextOptimalAccess after rehearsal", () => {
      const rehearsalTime = 1000000;
      
      calculator.initMessage("msg", rehearsalTime - 1000);
      calculator.recordRehearsal("msg", { type: "active_retrieval" }, rehearsalTime);
      
      const timing = calculator.getTiming("msg");
      expect(timing?.nextOptimalAccess).toBe(rehearsalTime + EXPANDING_INTERVALS[1]);
    });
  });

  describe("Memory Strength", () => {
    it("should weight active > passive", () => {
      const active = [{ timestamp: 0, type: "active_retrieval" as const }];
      const passive = [{ timestamp: 0, type: "passive_view" as const }];
      
      expect(calculateMemoryStrength(active)).toBeGreaterThan(calculateMemoryStrength(passive));
    });

    it("should plateau", () => {
      const many = Array(10).fill(null).map((_, i) => ({
        timestamp: i * 1000,
        type: "active_retrieval" as const,
      }));
      expect(calculateMemoryStrength(many)).toBeLessThan(1);
    });

    it("should return 0 for empty", () => {
      expect(calculateMemoryStrength([])).toBe(0);
    });
  });

  describe("Consolidation Status", () => {
    it("should mark fresh if recent", () => {
      const now = Date.now();
      expect(calculateConsolidationStatus(1, now - 1000, now)).toBe("fresh");
    });

    it("should mark stabilizing in middle", () => {
      const now = Date.now();
      expect(calculateConsolidationStatus(2, now - DEFAULT_TIMING_CONFIG.freshThreshold - 1000, now)).toBe("stabilizing");
    });

    it("should mark stable after threshold", () => {
      const now = Date.now();
      expect(calculateConsolidationStatus(3, now - DEFAULT_TIMING_CONFIG.freshThreshold - 1, now)).toBe("stable");
    });

    it("should mark overlearned after many rehearsals", () => {
      const now = Date.now();
      expect(calculateConsolidationStatus(8, now - 100000000, now)).toBe("overlearned");
    });
  });

  describe("Next Optimal Access", () => {
    it("should use expanding intervals", () => {
      const ref = 1000;
      for (let i = 0; i < 4; i++) {
        expect(calculateNextOptimalAccess(i, ref)).toBe(ref + EXPANDING_INTERVALS[i]);
      }
    });
  });

  describe("Retention Priority", () => {
    it("should prioritize fresh", () => {
      calculator.initMessage("fresh", Date.now());
      const p = calculator.calculateRetentionPriority("fresh");
      expect(p.priority).toBe("high");
      expect(p.reason).toBe("fresh_volatile");
    });

    it("should give high within optimal window", () => {
      const now = 1000000;
      calculator.initMessage("msg", now - 100000);
      calculator.recordRehearsal("msg", { type: "active_retrieval" }, now - 72000);
      
      const timing = calculator.getTiming("msg")!;
      const window = EXPANDING_INTERVALS[timing.optimalIntervalIdx] * DEFAULT_TIMING_CONFIG.windowTolerance;
      const adjustedNow = timing.nextOptimalAccess - (window / 2);
      
      const p = calculator.calculateRetentionPriority("msg", adjustedNow);
      expect(["critical", "high"]).toContain(p.priority);
    });

    it("should deprioritize overlearned", () => {
      const now = Date.now();
      calculator.initMessage("over", now - 100000000);
      for (let i = 0; i < 8; i++) {
        calculator.recordRehearsal("over", { type: "active_retrieval" }, now - i * 10000);
      }
      const p = calculator.calculateRetentionPriority("over", now);
      expect(p.priority).toBe("low");
    });
  });

  describe("Ranking", () => {
    it("should track all messages", () => {
      calculator.initMessage("a", Date.now());
      calculator.initMessage("b", Date.now());
      expect(calculator.rankByRetentionPriority().length).toBe(2);
    });
  });

  describe("Core Hypothesis - TIMING MATTERS", () => {
    it("timing model predicts OPTIMAL ACCESS using expanding intervals", () => {
      const now = Date.now();
      
      // Key: intervals expand 0 -> 1min -> 5min -> 25min -> ...
      calculator.initMessage("msg", now);
      
      // After 1st rehearsal: idx=1, next uses interval[1]=1min
      calculator.recordRehearsal("msg", { type: "active_retrieval" }, now);
      const t1 = calculator.getTiming("msg")!;
      expect(t1.optimalIntervalIdx).toBe(1);
      expect(t1.nextOptimalAccess).toBe(now + EXPANDING_INTERVALS[1]);
      
      // After 2nd: idx=2, next uses interval[2]=5min
      calculator.recordRehearsal("msg", { type: "active_retrieval" }, now + 1);
      const t2 = calculator.getTiming("msg")!;
      expect(t2.optimalIntervalIdx).toBe(2);
      expect(t2.nextOptimalAccess).toBe(now + 1 + EXPANDING_INTERVALS[2]);
      
      // EXPANDING nature verified
      expect(EXPANDING_INTERVALS[1]).toBe(1 * 60 * 1000);  // 1min
      expect(EXPANDING_INTERVALS[2]).toBe(5 * 60 * 1000);  // 5min
      expect(EXPANDING_INTERVALS[3]).toBe(25 * 60 * 1000); // 25min
    });
  });
});
