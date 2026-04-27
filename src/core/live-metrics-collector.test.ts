/**
 * Tests for LiveMetricsCollector (v24d S84)
 */
import { describe, it, expect, beforeEach } from "vitest";
import { LiveMetricsCollector } from "./live-metrics-collector";
import type { Message } from "./memory";

describe("LiveMetricsCollector", () => {
  let collector: LiveMetricsCollector;

  beforeEach(() => {
    collector = new LiveMetricsCollector(false); // No survival scoring for base tests
  });

  describe("Basic Metrics Collection", () => {
    it("should record message metrics on add", () => {
      const msg: Message = {
        role: "assistant",
        content: "Let me plan the implementation approach.",
      };

      const metrics = collector.recordMessageAdded(0, msg, 1.0, 100);

      expect(metrics.id).toBe(0);
      expect(metrics.role).toBe("assistant");
      expect(metrics.strength).toBe(1.0);
      expect(metrics.baseTokens).toBe(100);
      expect(metrics.effectiveTokens).toBe(100);
      expect(metrics.accessCount).toBe(0);
      expect(metrics.phase).toBe("cold_start");
    });

    it("should calculate effective tokens based on strength", () => {
      const msg: Message = {
        role: "user",
        content: "Short message",
      };

      const metrics = collector.recordMessageAdded(0, msg, 0.5, 100);

      expect(metrics.effectiveTokens).toBe(50); // 100 * 0.5
    });

    it("should track access patterns", () => {
      const msg: Message = { role: "assistant", content: "Test" };
      collector.recordMessageAdded(0, msg, 1.0, 50);

      collector.recordAccess(0);
      collector.recordAccess(0);

      const messages = collector.exportData().messages;
      expect(messages[0].accessCount).toBe(2);
    });

    it("should update access times", () => {
      const msg: Message = { role: "assistant", content: "Test" };
      collector.recordMessageAdded(0, msg, 1.0, 50);

      // Wait a tiny bit
      const start = Date.now();
      while (Date.now() - start < 10) {} // 10ms delay

      collector.updateAccessTimes();

      const messages = collector.exportData().messages;
      expect(messages[0].msSinceLastAccess).toBeGreaterThanOrEqual(10);
    });
  });

  describe("Phase Detection", () => {
    it("should detect planning phase transition", () => {
      const msg: Message = {
        role: "assistant",
        content: "Let me think about the approach. We have options: A or B.",
      };

      const transition = collector.detectPhaseTransition(1, msg.content!);

      expect(transition).not.toBeNull();
      expect(transition?.from).toBe("cold_start");
      expect(transition?.to).toBe("planning");
      expect(transition?.confidence).toBeGreaterThan(0.3);
    });

    it("should detect execution phase transition", () => {
      // First transition to planning
      const planMsg: Message = {
        role: "assistant",
        content: "Let me plan the approach.",
      };
      collector.detectPhaseTransition(0, planMsg.content!);

      // Then to execution
      const execMsg: Message = {
        role: "assistant",
        content: "Now I'll implement the code. Running npm test.",
      };
      const transition = collector.detectPhaseTransition(1, execMsg.content!);

      expect(transition).not.toBeNull();
      expect(transition?.from).toBe("planning");
      expect(transition?.to).toBe("execution");
    });

    it("should detect review phase transition", () => {
      // Plan -> Execute -> Review
      collector.detectPhaseTransition(0, "Let me plan");
      collector.detectPhaseTransition(1, "Now implementing code");

      const reviewMsg: Message = {
        role: "assistant",
        content: "Done. Summary: tests pass. Results look good.",
      };
      const transition = collector.detectPhaseTransition(2, reviewMsg.content!);

      expect(transition).not.toBeNull();
      expect(transition?.to).toBe("review");
    });

    it("should not transition to same phase", () => {
      const msg1: Message = {
        role: "assistant",
        content: "Let me plan the approach.",
      };
      collector.detectPhaseTransition(0, msg1.content!);

      const msg2: Message = {
        role: "assistant",
        content: "Another planning message.",
      };
      const transition = collector.detectPhaseTransition(1, msg2.content!);

      expect(transition).toBeNull();
    });
  });

  describe("Structural Indicators", () => {
    it("should detect action items", () => {
      const msg: Message = {
        role: "assistant",
        content: "TODO: implement the metrics collector. Task: write tests.",
      };

      const metrics = collector.recordMessageAdded(0, msg, 1.0, 100);

      expect(metrics.structuralIndicators.hasActionItems).toBe(true);
    });

    it("should detect decisions", () => {
      const msg: Message = {
        role: "assistant",
        content: "We decided to use SQLite. The conclusion is settled.",
      };

      const metrics = collector.recordMessageAdded(0, msg, 1.0, 100);

      expect(metrics.structuralIndicators.hasDecisions).toBe(true);
    });

    it("should detect blockers", () => {
      const msg: Message = {
        role: "assistant",
        content: "Blocked by error in compile. Issue needs fixing.",
      };

      const metrics = collector.recordMessageAdded(0, msg, 1.0, 100);

      expect(metrics.structuralIndicators.hasBlockers).toBe(true);
    });

    it("should detect questions", () => {
      const msg: Message = {
        role: "assistant",
        content: "What is the token budget? How should we proceed?",
      };

      const metrics = collector.recordMessageAdded(0, msg, 1.0, 100);

      expect(metrics.structuralIndicators.hasQuestions).toBe(true);
    });
  });

  describe("Session Snapshots", () => {
    it("should capture snapshot", () => {
      const snapshot = collector.captureSnapshot(
        10, // messageCount
        5000, // totalTokens
        4000, // totalEffectiveTokens
        0.8 // avgStrength
      );

      expect(snapshot.messageCount).toBe(10);
      expect(snapshot.totalTokens).toBe(5000);
      expect(snapshot.totalEffectiveTokens).toBe(4000);
      expect(snapshot.avgStrength).toBe(0.8);
      expect(snapshot.capacityMultiplier).toBeCloseTo(1.25, 1); // 1/0.8
      expect(snapshot.budgetPressure).toBeCloseTo(0.04, 2); // 4000/100000
    });

    it("should track phase in snapshots", () => {
      collector.detectPhaseTransition(0, "Let me plan the approach");
      
      const snapshot = collector.captureSnapshot(5, 2500, 2000, 0.85);
      
      expect(snapshot.phase).toBe("planning");
    });
  });

  describe("Forgetting Events", () => {
    it("should record forgetting events", () => {
      const event = collector.recordForgettingEvent(
        "auto_threshold",
        20, // messages processed
        0.85, // before
        0.75 // after
      );

      expect(event.trigger).toBe("auto_threshold");
      expect(event.messagesProcessed).toBe(20);
      expect(event.avgStrengthBefore).toBe(0.85);
      expect(event.avgStrengthAfter).toBe(0.75);
      expect(event.strengthDelta).toBeCloseTo(-0.1, 1);
    });

    it("should record manual trigger events", () => {
      collector.recordForgettingEvent("manual", 10, 0.9, 0.85);
      
      const events = collector.exportData().forgettingEvents;
      expect(events[0].trigger).toBe("manual");
    });
  });

  describe("Retention Quality Metrics", () => {
    beforeEach(() => {
      // Add messages with different characteristics
      const structuralMsg: Message = {
        role: "assistant",
        content: "Decision: use TypeScript. Action: implement.",
      };
      collector.recordMessageAdded(0, structuralMsg, 0.9, 100);

      const nonStructuralMsg: Message = {
        role: "assistant",
        content: "Let me think...",
      };
      collector.recordMessageAdded(1, nonStructuralMsg, 0.5, 50);

      const highStrengthStructural: Message = {
        role: "assistant",
        content: "Conclusion: tests pass. Build complete.",
      };
      collector.recordMessageAdded(2, highStrengthStructural, 0.95, 80);
    });

    it("should calculate precision and recall", () => {
      // Add survival scores manually
      const data = collector.exportData();
      data.messages[0].survivalScore = 0.8;
      data.messages[1].survivalScore = 0.3;
      data.messages[2].survivalScore = 0.9;

      const quality = collector.calculateRetentionQuality();

      // Precision: of high survival (>0.7), how many structural?
      // Msg 0: score 0.8, structural (action+decision) -> true positive
      // Msg 2: score 0.9, structural (decision+build) -> true positive
      // Precision = 2/2 = 1.0
      expect(quality.precisionHighSurvival).toBe(1.0);

      // Recall: of structural, how many high survival?
      // Msg 0: structural, score 0.8 -> true
      // Msg 2: structural, score 0.9 -> true
      // Recall = 2/2 = 1.0
      expect(quality.recallHighStructural).toBe(1.0);

      // F1
      expect(quality.f1Score).toBe(1.0);
    });

    it("should calculate strength correlation", () => {
      const quality = collector.calculateRetentionQuality();

      // Structural avg: (0.9 + 0.95) / 2 = 0.925
      // Non-structural avg: 0.5
      // Correlation: 0.925 - 0.5 = 0.425
      expect(quality.strengthCorrelation).toBeCloseTo(0.425, 2);
      expect(quality.strengthCorrelation).toBeGreaterThan(0);
    });
  });

  describe("Report Generation", () => {
    it("should generate session report", () => {
      // Add some data
      collector.recordMessageAdded(0, { role: "assistant", content: "Test" }, 1.0, 50);
      collector.recordAccess(0);
      collector.captureSnapshot(1, 50, 50, 1.0);
      collector.recordForgettingEvent("auto_threshold", 1, 1.0, 0.9);
      collector.detectPhaseTransition(0, "Let me plan");

      const report = collector.generateReport();

      expect(report.messages).toBe(1);
      expect(report.snapshots).toBe(1);
      expect(report.forgettingEvents).toBe(1);
      expect(report.phaseTransitions).toBe(1);
      expect(report.duration).toBeGreaterThanOrEqual(0);
      expect(report.finalSnapshot).not.toBeNull();
    });
  });

  describe("Data Export", () => {
    it("should export all data", () => {
      collector.recordMessageAdded(0, { role: "assistant", content: "Test" }, 1.0, 50);
      collector.captureSnapshot(1, 50, 50, 1.0);

      const exported = collector.exportData();

      expect(exported.messages).toHaveLength(1);
      expect(exported.snapshots).toHaveLength(1);
      expect(exported.forgettingEvents).toHaveLength(0);
      expect(exported.phaseTransitions).toHaveLength(0);
    });
  });
});
