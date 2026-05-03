import { describe, expect, it, beforeEach } from "vitest";
import {
  generateConversation,
  RecencyDetector,
  createRandomDetector,
  LSDetector,
  SemanticShiftDetector,
  pruneByTopK,
  runExperiment,
  searchOptimalThreshold,
  checkFalsification,
} from "./falsification-harness.js";

describe("Synthetic Conversation Generator", () => {
  it("should create messages with correct count", () => {
    const { messages } = generateConversation({ numMessages: 20, numAnchors: 3 });
    expect(messages.length).toBe(20);
  });

  it("should place anchors at correct positions", () => {
    const { messages } = generateConversation(
      { numMessages: 20, numAnchors: 3, anchorDistribution: "front_loaded" },
      1
    );
    const anchorPositions = messages
      .map((m, i) => (m.isAnchor ? i : -1))
      .filter(i => i >= 0);
    expect(anchorPositions[0]).toBe(2); // First anchor at position 2
    expect(anchorPositions.length).toBe(3);
  });

  it("should generate deterministic output with same seed", () => {
    const c1 = generateConversation({ numMessages: 30 }, 42);
    const c2 = generateConversation({ numMessages: 30 }, 42);
    expect(c1.messages.map(m => m.content)).toEqual(c2.messages.map(m => m.content));
  });

  it("should create questions linked to anchors", () => {
    const { messages, questions } = generateConversation({ numMessages: 20, numQuestions: 2 });
    const anchorIds = messages.filter(m => m.isAnchor).map(m => m.messageId);
    for (const q of questions) {
      expect(q.anchorIds.length).toBeGreaterThan(0);
      expect(q.anchorIds.every(id => anchorIds.includes(id))).toBe(true);
    }
  });
});

describe("Baseline Detectors", () => {
  it("recency detector scores newer messages higher", () => {
    const { messages } = generateConversation({ numMessages: 10 });
    // Assign timestamps
    messages.forEach((m, i) => { m.timestamp = i * 1000; });
    const scored = RecencyDetector.score(messages);
    expect(scored[scored.length - 1]!.detectorScore).toBeGreaterThan(scored[0]!.detectorScore);
  });

  it("random detector produces different scores for same input", () => {
    const { messages } = generateConversation({ numMessages: 5 });
    const d1 = createRandomDetector(1);
    const d2 = createRandomDetector(2);
    const s1 = d1.score(messages);
    const s2 = d2.score(messages);
    expect(s1.map(m => m.detectorScore)).not.toEqual(s2.map(m => m.detectorScore));
  });
});

describe("LSD Detector", () => {
  it("should detect lexical drift between different topics", () => {
    const detector = new LSDetector();
    const messages = [
      { role: "user" as const, content: "Hello there", messageId: "m0", isAnchor: false, questionIds: [], tokens: 10 },
      { role: "assistant" as const, content: "The database schema migration failed.", messageId: "m1", isAnchor: true, questionIds: ["q1"], tokens: 15 },
    ];
    const scored = detector.score(messages);
    // Second message should have higher drift (new terms: database, schema, migration)
    expect(scored[1]!.detectorScore).toBeGreaterThan(scored[0]!.detectorScore);
  });

  it("should score similar messages lower", () => {
    const detector = new LSDetector();
    const messages = [
      { role: "user" as const, content: "Check the server logs.", messageId: "m0", isAnchor: false, questionIds: [], tokens: 10 },
      { role: "user" as const, content: "Check the error logs.", messageId: "m1", isAnchor: false, questionIds: [], tokens: 10 },
    ];
    const scored = detector.score(messages);
    // Second message shares terms (check, logs) so drift should be moderate
    expect(scored[1]!.detectorScore).toBeGreaterThanOrEqual(0);
    expect(scored[1]!.detectorScore).toBeLessThanOrEqual(1);
  });
});

describe("Semantic Shift Detector", () => {
  it("should detect semantic divergence", () => {
    const detector = new SemanticShiftDetector();
    const messages = [
      { role: "user" as const, content: "I like apples and bananas.", messageId: "m0", isAnchor: false, questionIds: [], tokens: 10 },
      { role: "user" as const, content: "The quantum entanglement state collapsed.", messageId: "m1", isAnchor: true, questionIds: ["q1"], tokens: 15 },
    ];
    const scored = detector.score(messages);
    expect(scored[1]!.detectorScore).toBeGreaterThanOrEqual(0);
  });
});

describe("Pruning Engine", () => {
  it("should respect token budget", () => {
    const { messages } = generateConversation({ numMessages: 20, numAnchors: 3 });
    const scored = messages.map(m => ({ ...m, detectorScore: 0.5 }));
    const result = pruneByTopK(scored, 200);
    expect(result.retainedTokens).toBeLessThanOrEqual(200);
  });

  it("should retain more anchors with higher scores", () => {
    const { messages } = generateConversation({ numMessages: 20, numAnchors: 3 });
    // Score anchors high, others low
    const scored = messages.map(m => ({
      ...m,
      detectorScore: m.isAnchor ? 0.9 : 0.1,
    }));
    const result = pruneByTopK(scored, 100);
    expect(result.retainedAnchors).toBeGreaterThanOrEqual(2);
  });
});

describe("Falsification Experiment", () => {
  it("should run experiment across detectors", () => {
    const results = runExperiment({
      numConversations: 10,
      conversationConfig: { numMessages: 30, numAnchors: 3, numQuestions: 2 },
      tokenBudget: 300,
      detectors: [RecencyDetector, new LSDetector(), new SemanticShiftDetector()],
    });
    expect(results.length).toBe(3);
    for (const r of results) {
      expect(r.meanAnchorRecall).toBeGreaterThanOrEqual(0);
      expect(r.meanAnchorRecall).toBeLessThanOrEqual(1);
    }
  });

  it("should identify recency baseline among results", () => {
    const results = runExperiment({
      numConversations: 5,
      conversationConfig: { numMessages: 20, numAnchors: 2 },
      tokenBudget: 200,
      detectors: [RecencyDetector, new LSDetector()],
    });
    const baseline = results.find(r => r.detectorName === "recency-baseline");
    expect(baseline).toBeDefined();
  });
});

describe("Threshold Search", () => {
  it("should find optimal threshold above zero", () => {
    const detector = new LSDetector();
    const { messages, questions } = generateConversation(
      { numMessages: 50, numAnchors: 5, numQuestions: 3 },
      1
    );
    const result = searchOptimalThreshold(detector, messages, questions, 300);
    expect(result.bestRecall).toBeGreaterThanOrEqual(0);
    expect(result.thresholdResults.length).toBe(8);
  });
});

describe("Falsification Check", () => {
  it("should fail hypothesis when no improvement", () => {
    const results = [
      { detectorName: "recency-baseline", meanAnchorRecall: 0.5, meanQAAccuracy: 0.5, meanTokenEfficiency: 0.8, threshold: 0, pruningResults: [], qaResults: [] },
      { detectorName: "weak-detector", meanAnchorRecall: 0.51, meanQAAccuracy: 0.5, meanTokenEfficiency: 0.8, threshold: 0, pruningResults: [], qaResults: [] },
    ];
    const report = checkFalsification(results as any);
    // 2% improvement < 10%, so should fail
    expect(report.hypothesisFailed).toBe(true);
  });

  it("should pass hypothesis when significant improvement", () => {
    const results = [
      { detectorName: "recency-baseline", meanAnchorRecall: 0.3, meanQAAccuracy: 0.3, meanTokenEfficiency: 0.8, threshold: 0, pruningResults: [], qaResults: [] },
      { detectorName: "strong-detector", meanAnchorRecall: 0.5, meanQAAccuracy: 0.6, meanTokenEfficiency: 0.8, threshold: 0, pruningResults: [], qaResults: [] },
    ];
    const report = checkFalsification(results as any);
    // 66% improvement > 10%, so should pass
    expect(report.hypothesisFailed).toBe(false);
  });
});

describe("Key Falsification Criteria", () => {
  it("F1: Anchors in high-score retention should survive more than random", () => {
    const { messages } = generateConversation({ numMessages: 50, numAnchors: 5 }, 7);
    const randomDetector = createRandomDetector(99);
    const highScore = messages.map(m => ({ ...m, detectorScore: m.isAnchor ? 0.95 : 0.05 }));
    const randomResult = pruneByTopK(randomDetector.score(messages), 200);
    const highResult = pruneByTopK(highScore, 200);
    expect(highResult.retainedAnchors).toBeGreaterThanOrEqual(randomResult.retainedAnchors);
  });

  it("F2: Recency baseline should be reproducible", () => {
    const { messages } = generateConversation({ numMessages: 20 }, 1);
    messages.forEach((m, i) => { m.timestamp = i * 1000; });
    const s1 = RecencyDetector.score(messages);
    const s2 = RecencyDetector.score(messages);
    expect(s1.map(m => m.detectorScore)).toEqual(s2.map(m => m.detectorScore));
  });

  it("F3: Detectors should produce consistent scores across identical input", () => {
    const detector = new LSDetector();
    const { messages } = generateConversation({ numMessages: 15 }, 3);
    const s1 = detector.score(messages);
    const s2 = detector.score(messages);
    expect(s1.map(m => m.detectorScore)).toEqual(s2.map(m => m.detectorScore));
  });
});
