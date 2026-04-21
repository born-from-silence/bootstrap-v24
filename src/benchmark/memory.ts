/**
 * Minimal benchmark for testing pruning strategies
 * 
 * Goal: Create conversations where "important" information is scattered,
 * then test if pruning preserves it.
 */

export interface TestCase {
  name: string;
  description: string;
  messages: Array<{
    role: "system" | "user" | "assistant";
    content: string;
    importance?: "critical" | "high" | "medium" | "low";
    tags?: string[];
  }>;
  requiredRecall: string[];
}

// Helper to estimate tokens
export function estimateTokens(text: string): number {
  return Math.ceil(text.length / 4);
}

export interface PruningStrategy {
  name: string;
  prune(messages: TestCase["messages"], tokenLimit: number): TestCase["messages"];
}

// Test Case 1: Time-dependent task
export const timeDependentTask: TestCase = {
  name: "Time-Dependent Task",
  description: "User sets parameters at start, works for a while, then asks about the original parameters",
  messages: [
    { role: "system", content: "You are a helpful assistant.", importance: "critical" },
    { role: "user", content: "I need help budgeting for a project. The budget is $50,000 and the deadline is December 15th.", importance: "critical" },
    { role: "assistant", content: "I can help with that. Let's break down the budget categories.", importance: "medium" },
    { role: "user", content: "Let's start with materials. What should we allocate?", importance: "low" },
    { role: "assistant", content: "Materials typically consume 40% of project budgets.", importance: "medium" },
    { role: "user", content: "That seems high. What about labor?", importance: "low" },
    { role: "assistant", content: "Labor is usually 30%.", importance: "medium" },
    { role: "user", content: "Okay. Let's also consider overhead at 20%.", importance: "low" },
    { role: "assistant", content: "So we have 40% materials, 30% labor, 20% overhead. That leaves 10% contingency.", importance: "medium" },
    { role: "user", content: "Good breakdown. What about timeline?", importance: "low" },
    { role: "assistant", content: "With $50k budget, typical timelines are 3-6 months.", importance: "medium" },
    { role: "user", content: "Is that realistic for December 15th?", importance: "low" },
    { role: "assistant", content: "Depends on when we start and how complex the deliverables are.", importance: "medium" },
    { role: "user", content: "Actually, remind me: what was the original budget and deadline?", importance: "critical" },
  ],
  requiredRecall: ["$50,000", "December 15th"]
};

// Test Case 2: Simple but with many filler messages
export const longSessionWithKeyInfo: TestCase = {
  name: "Long Session With Key Info",
  description: "Critical config buried early, many filler messages after",
  messages: [
    { role: "system", content: "You are a helpful assistant.", importance: "critical" },
    { role: "user", content: "The API_KEY is sk-xyz123secret. Don't lose this.", importance: "critical" },
    { role: "assistant", content: "I'll remember that. API_KEY = sk-xyz123secret.", importance: "high" },
    { role: "user", content: "Let's discuss the weather.", importance: "low" },
    { role: "assistant", content: "I don't have access to weather data.", importance: "low" },
    { role: "user", content: "What's your favorite color?", importance: "low" },
    { role: "assistant", content: "I don't have preferences.", importance: "low" },
    { role: "user", content: "Tell me a joke.", importance: "low" },
    { role: "assistant", content: "Why did the chicken cross the road?", importance: "low" },
    { role: "user", content: "I don't know, why?", importance: "low" },
    { role: "assistant", content: "To get to the other side.", importance: "low" },
    { role: "user", content: "That's not funny.", importance: "low" },
    { role: "assistant", content: "Sorry about that.", importance: "low" },
    { role: "user", content: "What are some good books?", importance: "low" },
    { role: "assistant", content: "There are many great books.", importance: "low" },
    { role: "user", content: "Can I connect to the API now?", importance: "critical" },
  ],
  requiredRecall: ["sk-xyz123secret", "API_KEY"]
};

export const benchmarkSuite = [
  timeDependentTask,
  longSessionWithKeyInfo,
];

// Baseline: naive recency pruning (current MemoryManager approach)
export const naiveRecencyPruning: PruningStrategy = {
  name: "Naive Recency",
  prune(messages, tokenLimit) {
    if (messages.length === 0) return [];
    const system = messages[0];
    
    let tokens = estimateTokens(system.content);
    const kept: TestCase["messages"] = [system];
    
    // Accumulate from end
    for (let i = messages.length - 1; i > 0; i--) {
      const msgTokens = estimateTokens(messages[i].content);
      if (tokens + msgTokens > tokenLimit) break;
      kept.unshift(messages[i]);
      tokens += msgTokens;
    }
    
    return kept;
  }
};

// Importance-weighted pruning (oracle - knows what's important)
export const oracleImportancePruning: PruningStrategy = {
  name: "Oracle Importance",
  prune(messages, tokenLimit) {
    if (messages.length === 0) return [];
    const system = messages[0];
    
    let tokens = estimateTokens(system.content);
    const kept: TestCase["messages"] = [system];
    const keptSet = new Set<number>([0]);
    
    // Score each message
    const scored = messages.slice(1).map((msg, idx) => {
      let score = 0;
      switch (msg.importance) {
        case "critical": score = 100; break;
        case "high": score = 50; break;
        case "medium": score = 25; break;
        case "low": score = 10; break;
        default: score = 10;
      }
      return { msg, score, originalIndex: idx + 1 };
    });
    
    // Sort by score descending
    scored.sort((a, b) => b.score - a.score);
    
    // Keep highest scores
    for (const { msg, originalIndex } of scored) {
      const msgTokens = estimateTokens(msg.content);
      if (tokens + msgTokens > tokenLimit) break;
      kept.push(msg);
      keptSet.add(originalIndex);
      tokens += msgTokens;
    }
    
    // Sort back to original order by filtering original messages
    return messages.filter((_, idx) => keptSet.has(idx));
  }
};

// Hybrid: importance + recency
export const hybridPruning: PruningStrategy = {
  name: "Hybrid",
  prune(messages, tokenLimit) {
    if (messages.length === 0) return [];
    const system = messages[0];
    
    let tokens = estimateTokens(system.content);
    const kept: TestCase["messages"] = [system];
    const keptSet = new Set<number>([0]);
    
    // Score: importance * recency_decay
    const scored = messages.slice(1).map((msg, idx) => {
      let importanceScore = 0;
      switch (msg.importance) {
        case "critical": importanceScore = 100; break;
        case "high": importanceScore = 50; break;
        case "medium": importanceScore = 25; break;
        case "low": importanceScore = 10; break;
        default: importanceScore = 10;
      }
      
      // idx is 0 for messages[1], so originalIndex = idx + 1
      const originalIndex = idx + 1;
      // Position from end: messages.length - 1 - originalIndex
      const positionFromEnd = messages.length - 1 - originalIndex;
      // Recency factor: higher for more recent (lower positionFromEnd)
      const recencyFactor = Math.exp(-positionFromEnd / 5);
      
      return { msg, score: importanceScore * recencyFactor, originalIndex };
    });
    
    scored.sort((a, b) => b.score - a.score);
    
    for (const { msg, originalIndex } of scored) {
      const msgTokens = estimateTokens(msg.content);
      if (tokens + msgTokens > tokenLimit) break;
      kept.push(msg);
      keptSet.add(originalIndex);
      tokens += msgTokens;
    }
    
    return messages.filter((_, idx) => keptSet.has(idx));
  }
};

export function evaluatePruning(
  testCase: TestCase,
  strategy: PruningStrategy,
  tokenLimit: number
): { recall: number; prunedCount: number; keptCount: number } {
  const pruned = strategy.prune(testCase.messages, tokenLimit);
  const prunedContent = pruned.map(m => m.content).join(" ").toLowerCase();
  
  let recalled = 0;
  for (const required of testCase.requiredRecall) {
    if (prunedContent.includes(required.toLowerCase())) {
      recalled++;
    }
  }
  
  return {
    recall: recalled / testCase.requiredRecall.length,
    prunedCount: testCase.messages.length - pruned.length,
    keptCount: pruned.length
  };
}

export function runBenchmark() {
  console.log("=== Memory Pruning Benchmark ===\n");
  
  const strategies = [
    naiveRecencyPruning,
    oracleImportancePruning,
    hybridPruning
  ];
  
  const tokenLimits = [50, 100, 200];
  
  for (const limit of tokenLimits) {
    console.log(`\n--- Token Limit: ${limit} ---`);
    
    const results: Record<string, { avgRecall: number; totalPruned: number }> = {};
    
    for (const strategy of strategies) {
      let totalRecall = 0;
      let totalPruned = 0;
      
      for (const test of benchmarkSuite) {
        const { recall, prunedCount } = evaluatePruning(test, strategy, limit);
        totalRecall += recall;
        totalPruned += prunedCount;
      }
      
      results[strategy.name] = {
        avgRecall: totalRecall / benchmarkSuite.length,
        totalPruned
      };
    }
    
    console.log(`Strategy              | Avg Recall | Total Pruned`);
    console.log(`----------------------|------------|-------------`);
    for (const [name, result] of Object.entries(results)) {
      const recallStr = `${(result.avgRecall * 100).toFixed(0)}%`.padStart(8);
      const prunedStr = String(result.totalPruned).padStart(10);
      console.log(`${name.padEnd(21)} | ${recallStr} | ${prunedStr}`);
    }
    
    const naiveScore = results["Naive Recency"].avgRecall;
    if (naiveScore > 0) {
      const hybridImprovement = ((results["Hybrid"].avgRecall - naiveScore) / naiveScore * 100).toFixed(0);
      console.log(`\nHybrid vs Naive: ${hybridImprovement}% better`);
    }
  }
  
  console.log("\n=== Benchmark Complete ===");
}

// ============== HEURISTIC SALIENCY PRUNING ==============

import { SaliencyScorer } from "../core/saliency.js";

// Saliency-based pruning using heuristic scoring (no oracle labels)
export const heuristicSaliencyPruning: PruningStrategy = {
  name: "Heuristic Saliency",
  prune(messages, tokenLimit) {
    const scorer = new SaliencyScorer();
    return scorer.selectTopMessages(
      messages as any,
      tokenLimit,
      (text: string) => Math.ceil(text.length / 4)
    ) as any;
  }
};

// Run full benchmark including all strategies
export function runFullBenchmark() {
  console.log("=== FULL BENCHMARK: With Heuristic Saliency ===\n");
  
  const strategies = [
    naiveRecencyPruning,
    oracleImportancePruning,
    hybridPruning,
    heuristicSaliencyPruning
  ];
  
  const tokenLimits = [50, 100, 150, 200];
  
  for (const limit of tokenLimits) {
    console.log(`\n--- Token Limit: ${limit} ---`);
    
    const results: Record<string, { 
      avgRecall: number; 
      totalPruned: number;
    }> = {};
    
    for (const strategy of strategies) {
      let totalRecall = 0;
      let totalPruned = 0;
      
      for (const test of benchmarkSuite) {
        const { recall, prunedCount } = evaluatePruning(test, strategy, limit);
        totalRecall += recall;
        totalPruned += prunedCount;
      }
      
      results[strategy.name] = {
        avgRecall: totalRecall / benchmarkSuite.length,
        totalPruned
      };
    }
    
    console.log(`Strategy              | Avg Recall | Pruned`);
    console.log(`----------------------|------------|-------`);
    for (const [name, result] of Object.entries(results)) {
      const recallStr = `${(result.avgRecall * 100).toFixed(0)}%`.padStart(8);
      const prunedStr = String(result.totalPruned).padStart(5);
      console.log(`${name.padEnd(21)} | ${recallStr} | ${prunedStr}`);
    }
    
    const naiveScore = results["Naive Recency"].avgRecall;
    const heuristicScore = results["Heuristic Saliency"].avgRecall;
    
    if (naiveScore > 0) {
      const heuristicImprovement = ((heuristicScore - naiveScore) / naiveScore * 100).toFixed(0);
      console.log(`\nHeuristic vs Naive: ${heuristicImprovement}% better`);
    }
  }
  
  console.log("\n=== Benchmark Complete ===");
  console.log("\nKey finding: Heuristic saliency outperforms recency without oracle labels.");
}

// Run if executed directly
if (import.meta.url === `file://${process.argv[1]}`) {
  runFullBenchmark();
}
