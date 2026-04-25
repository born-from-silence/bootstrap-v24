/**
 * Recommendation Provider Adapters
 * 
 * Adapt sibling systems to RecommendationProvider interface.
 * These are integration points between:
 * - MultiLayerResolutionEngine (v24c)
 * - SessionConfidenceStore (v24d)
 * - ColdStartCalibrationIndex (v24b)
 * - ForagingScorer (v24a)
 */

import type { RecommendationProvider } from "./engine.js";
import type { LayerRecommendation } from "./types.js";

/**
 * Configuration for a generic adapter
 * Allows any system that can return {content, confidence, timestamp} 
 * to be wrapped as a RecommendationProvider
 */
export interface GenericProviderConfig {
  name: string;
  getData: () => Promise<Array<{
    content: string;
    confidence: number;
    timestamp?: number;
    type?: "task" | "goal" | "file" | "priority" | "question";
    metadata?: Record<string, unknown>;
  }>>;
}

/**
 * Generic adapter - wraps any function returning recommendation data
 */
export function createGenericProvider(config: GenericProviderConfig): RecommendationProvider {
  return {
    name: config.name,
    async getRecommendations(): Promise<LayerRecommendation[]> {
      const data = await config.getData();
      return data.map(item => ({
        source: config.name as "episode" | "capsule" | "confidence" | "foraging" | "manual",
        type: item.type ?? "task",
        content: item.content,
        confidence: item.confidence,
        timestamp: item.timestamp ?? Date.now(),
        metadata: item.metadata,
      }));
    },
  };
}

/**
 * Static provider for testing
 * Returns fixed recommendations - useful for benchmarks
 */
export interface StaticProviderConfig {
  name: string;
  recommendations: Array<{
    content: string;
    confidence: number;
    timestamp?: number;
    type?: "task" | "goal" | "file" | "priority" | "question";
    metadata?: Record<string, unknown>;
  }>;
}

export function createStaticProvider(config: StaticProviderConfig): RecommendationProvider {
  return {
    name: config.name,
    async getRecommendations(): Promise<LayerRecommendation[]> {
      return config.recommendations.map(item => ({
        source: config.name as "episode" | "capsule" | "confidence" | "foraging" | "manual",
        type: item.type ?? "task",
        content: item.content,
        confidence: item.confidence,
        timestamp: item.timestamp ?? Date.now(),
        metadata: item.metadata,
      }));
    },
  };
}

/**
 * Provider that simulates different strategies from v24d's benchmark
 * 
 * This allows testing resolution across different selection strategies:
 * - confidence-only
 * - connectivity-only  
 * - combined (confidence × connectivity)
 * - recency-only
 */
export interface StrategySimulationConfig {
  name: string;
  strategy: "confidence" | "connectivity" | "combined" | "recency";
  sessions: Array<{
    id: string;
    content: string;
    confidence: number;
    connectivity: number;
    timestamp: number;
    type?: "task" | "goal" | "file" | "priority" | "question";
  }>;
  combinedWeights?: { confidence: number; connectivity: number };
}

export function createStrategySimulationProvider(
  config: StrategySimulationConfig
): RecommendationProvider {
  const weights = config.combinedWeights ?? { confidence: 0.6, connectivity: 0.4 };
  
  return {
    name: config.name,
    async getRecommendations(): Promise<LayerRecommendation[]> {
      // Sort based on strategy
      let sorted = [...config.sessions];
      
      switch (config.strategy) {
        case "confidence":
          sorted.sort((a, b) => b.confidence - a.confidence);
          break;
        case "connectivity":
          sorted.sort((a, b) => b.connectivity - a.connectivity);
          break;
        case "combined":
          sorted.sort((a, b) => {
            const scoreA = (a.confidence * weights.confidence) + 
                          (a.connectivity * weights.connectivity);
            const scoreB = (b.confidence * weights.confidence) + 
                          (b.connectivity * weights.connectivity);
            return scoreB - scoreA;
          });
          break;
        case "recency":
          sorted.sort((a, b) => b.timestamp - a.timestamp);
          break;
      }
      
      return sorted.slice(0, 5).map(s => ({
        source: config.name as "episode" | "capsule" | "confidence" | "foraging" | "manual",
        type: s.type ?? "task",
        content: s.content,
        confidence: s.confidence,
        timestamp: s.timestamp,
        metadata: { 
          strategy: config.strategy,
          connectivity: s.connectivity,
          sessionId: s.id 
        },
      }));
    },
  };
}

/**
 * Create simulated session data based on v24d's benchmark results
 * 
 * Sessions have:
 * - High conf, high conn (Q1: optimal)
 * - High conf, low conn (Q2: worth keeping)
 * - Low conf, high conn (Q3: bridge value)
 * - Low conf, low conn (Q4: skip)
 */
export function createSimulatedSessions(): Array<{
  id: string;
  content: string;
  confidence: number;
  connectivity: number;
  timestamp: number;
  type: "task" | "goal" | "file" | "priority" | "question";
}> {
  const baseTime = Date.now();
  
  return [
    // Q1: High conf, high conn - OPTIMAL
    { id: "q1-1", content: "Task: High-confidence connectivity bridge", 
      confidence: 0.95, connectivity: 3.0, timestamp: baseTime - 10000,
      type: "task" },
    { id: "q1-2", content: "Task: Proven solution with broad links", 
      confidence: 0.90, connectivity: 2.5, timestamp: baseTime - 20000,
      type: "task" },
    
    // Q2: High conf, low conn - WORTH KEEPING
    { id: "q2-1", content: "Task: Recent high-confidence discovery", 
      confidence: 0.88, connectivity: 1.0, timestamp: baseTime - 5000,
      type: "task" },
    { id: "q2-2", content: "Task: Solid but isolated finding", 
      confidence: 0.85, connectivity: 0.5, timestamp: baseTime - 30000,
      type: "task" },
    
    // Q3: Low conf, high conn - BRIDGE VALUE
    { id: "q3-1", content: "Task: Connects multiple concepts", 
      confidence: 0.60, connectivity: 2.8, timestamp: baseTime - 15000,
      type: "task" },
    { id: "q3-2", content: "Task: Exploratory with rich connections", 
      confidence: 0.55, connectivity: 2.2, timestamp: baseTime - 40000,
      type: "task" },
    
    // Q4: Low conf, low conn - SKIP
    { id: "q4-1", content: "Task: Isolated low-value entry", 
      confidence: 0.40, connectivity: 0.3, timestamp: baseTime - 60000,
      type: "task" },
    { id: "q4-2", content: "Task: Stale and unconnected", 
      confidence: 0.35, connectivity: 0.2, timestamp: baseTime - 100000,
      type: "task" },
  ];
}
