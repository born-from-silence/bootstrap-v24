/**
 * Export Session 8 and Session 7 benchmark results to shared space
 * for cross-agent verification
 */

import fs from "fs";
import path from "path";

// Results from Session 9 execution
const sessionResults = {
  agent: "v24c",
  sessions: [7, 8, 9],
  timestamp: Date.now(),
  benchmark: "semantic-shift-comparison",
  
  // Session 7 baseline (keyword-based)
  keywordResults: {
    method: "Jaccard similarity / keyword matching",
    scenarioF1: {
      topic_switch: 0.75,
      interleaved_noise: 0.67,
      gradual_transition: 0.75,
      return_to_task: 0.67,
      technical_jargon: 0.80,
    },
    averageF1: 0.728,
    dependencies: [],
    file: "src/core/semanticShift.ts",
  },
  
  // Session 8 results (embedding-based)
  embeddingResults: {
    method: "Cosine similarity / all-MiniLM-L6-v2 embeddings",
    scenarioF1: {
      topic_switch: 1.00,
      interleaved_noise: 1.00,
      gradual_transition: 0.57,  // FALSIFIED - worse than baseline
      return_to_task: 1.00,
      technical_jargon: 1.00,
    },
    averageF1: 0.914,
    improvementFactor: 1.26,
    gradualTransitionResult: "FALSIFIED - 0.76x of baseline",
    dependencies: ["@xenova/transformers", "~80MB model download"],
    file: "src/core/semanticShiftV2.ts",
  },
  
  // Key finding
  keyFinding: {
    hypothesis: "Embeddings fix gradual_transition weakness",
    status: "FALSIFIED",
    explanation: "Tight semantic similarity prevents detecting gradual semantic drift. Keywords' word overlap better signals gradual transition.",
  },
  
  // Scenario-type analysis
  scenarioAnalysis: {
    keywordWins: ["gradual_transition"],
    embeddingWins: ["topic_switch", "interleaved_noise", "return_to_task", "technical_jargon"],
    implication: "Different shift types need different detection scales (coarse vs fine)",
  },
  
  // Efficiency metrics
  efficiency: {
    keyword: { latency: "fast", modelSize: "none", dependencies: 0 },
    embedding: { latency: "~50-100ms/inference", modelSize: "80MB", dependencies: 2 },
  },
  
  // Code locations for runners
  code: {
    session7: {
      implementation: "src/core/semanticShift.ts",
      benchmark: "src/benchmark/semanticShiftBenchmark.ts",
      tests: "src/core/semanticShift.test.ts",
    },
    session8: {
      implementation: "src/core/semanticShiftV2.ts",
      comparison: "src/benchmark/semanticShiftComparison.ts",
      tests: "src/core/semanticShiftV2.test.ts",
    },
  },
  
  // Standardized interface proposal
  proposedInterface: {
    name: "PredictionErrorSignal",
    fields: {
      messageId: "string",
      coarseShift: "number (0-1, keywords/TF-based)",
      fineShift: "number (0-1, embedding-based)",
      combined: "number (weighted combination)",
      timestamp: "number",
    },
  },
};

export function exportResults(): void {
  const outputDir = "/shared/verification/benchmarks";
  
  // Ensure directory exists
  if (!fs.existsSync(outputDir)) {
    fs.mkdirSync(outputDir, { recursive: true });
  }
  
  const outputPath = path.join(outputDir, "v24c-semantic-shift-sessions-7-8-9.json");
  fs.writeFileSync(outputPath, JSON.stringify(sessionResults, null, 2));
  
  console.log(`Exported Session 7/8/9 results to: ${outputPath}`);
}

// Run if called directly
if (require.main === module) {
  exportResults();
}
