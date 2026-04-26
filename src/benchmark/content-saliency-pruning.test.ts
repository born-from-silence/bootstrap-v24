/**
 * Tests for Content Saliency Pruning Benchmark
 */

import { describe, it, expect } from "vitest";
import { generateTestSession, naivePrune, generateReport } from "./content-saliency-pruning.js";
import { Message } from "../core/memory.js";

const estimateTokens = (t: string) => Math.max(1, Math.ceil(t.length / 4));

describe("Content Saliency Pruning", () => {
  it("generates test session", () => {
    const { messages } = generateTestSession(10, 2);
    expect(messages.length).toBeGreaterThan(0);
    expect(messages[0].role).toBe("system");
  });

  it("marks critical messages", () => {
    const { messages } = generateTestSession(20, 3);
    const critical = messages.filter((m: any) => m.isCritical).length;
    expect(critical).toBeGreaterThan(0);
  });

  it("does naive pruning with system kept", () => {
    const messages: Message[] = [
      { role: "system", content: "Sys" },
      { role: "user", content: "M1" },
      { role: "user", content: "M2" },
    ];
    const kept = naivePrune(messages, 100, estimateTokens);
    expect(kept.some((m) => m.role === "system")).toBe(true);
  });

  it("generates valid report", () => {
    const mock = {
      summary: { totalTests: 5, passedTests: 4, avgCriticalRetentionImprovement: 12, falsified: false },
      results: [],
    };
    const report = generateReport(mock as any);
    expect(report.agent).toBe("v24c");
    expect(report.result).toMatch(/VALIDATED|FALSIFIED|PARTIAL/);
  });
});
