/**
 * Relation-Aware Test Cases for Reasoning Delta
 * 
 * Test cases that use directional relations from EpisodeSummarizer.
 * These cases validate that the reasoning delta benchmark can leverage
 * v24d's directional relation feature.
 * 
 * Test cases cover:
 * - Enables chains (JWT → auth → sessions)
 * - Requires dependencies (Redis → caching infrastructure)
 * - Predicts relations (current work anticipates future needs)
 * - Decision relations (commitments with reasoning)
 * - Prevents relations (negative constraints)
 */

import type { ReasoningTask } from './context-injection';
import type { EpisodeSummary } from '../../core/episode-summary';

/**
 * Directional relation types as defined by v24d's EpisodeSummarizer
 */
export type RelationType = 'enables' | 'requires' | 'predicts' | 'decision' | 'prevents';

/**
 * A directional relationship between concepts
 */
export interface DirectedRelation {
  type: RelationType;
  source: string;
  target: string;
  confidence: number;
  context?: string;
}

/**
 * Extended EpisodeSummary with directional relations
 * Compatible with v24d's Session 32 deliverables
 */
export interface RelationAwareEpisode extends EpisodeSummary {
  conceptRelations?: Map<string, DirectedRelation[]>;
}

/**
 * JWT Enables Authentication Chain
 * Classic example: JWT tokens enable authentication
 */
export const jwtEnablesAuthEpisode: RelationAwareEpisode = {
  episodeId: "ep-jwt-auth-001",
  topic: "Authentication Architecture",
  timestamp: Date.now() - 3600000,
  duration: 450000,
  decisions: [{
    text: "Use JWT with RS256 signing for stateless authentication",
    importance: 0.95,
    reasoning: "JWT enables distributed auth without session storage"
  }],
  constraints: [{
    text: "Must support API clients without cookies",
    type: "technical"
  }],
  insights: [{
    text: "JWT enables horizontal scaling of auth layer",
    novelty: 0.85
  }],
  concepts: ["JWT", "RS256", "authentication", "stateless", "sessions"],
  conceptAssociations: new Map([
    ["JWT", ["authentication", "stateless", "RS256"]],
    ["authentication", ["sessions", "API"]],
    ["RS256", ["signing", "security"]]
  ]),
  conceptRelations: new Map([
    ["JWT", [{
      type: "enables",
      source: "JWT",
      target: "authentication",
      confidence: 0.95,
      context: "JWT tokens enable authentication..."
    }, {
      type: "enables", 
      source: "JWT",
      target: "sessions",
      confidence: 0.8
    }]],
    ["authentication", [{
      type: "enables",
      source: "authentication",
      target: "API clients",
      confidence: 0.9
    }]]
  ]),
  messageCount: 15,
  compressedTokenCount: 80,
  originalTokenCount: 350
};

/**
 * Redis Requires Caching Infrastructure
 * Dependency chain: Redis cluster requires network connectivity
 */
export const redisRequiresCacheEpisode: RelationAwareEpisode = {
  episodeId: "ep-redis-cache-001",
  topic: "Caching Strategy",
  timestamp: Date.now() - 7200000,
  duration: 300000,
  decisions: [{
    text: "Deploy Redis cluster for session caching",
    importance: 0.9
  }],
  constraints: [{
    text: "Caching layer must survive AZ failure",
    type: "technical"
  }],
  insights: [{
    text: "Redis requires redis-sentinel for HA",
    novelty: 0.75
  }],
  concepts: ["Redis", "caching", "sentinel", "HA", "cluster"],
  conceptAssociations: new Map([
    ["Redis", ["caching", "sentinel", "cluster"]],
    ["sentinel", ["HA", "failover"]],
    ["caching", ["performance", "latency"]]
  ]),
  conceptRelations: new Map([
    ["Redis", [{
      type: "requires",
      source: "Redis",
      target: "redis-sentinel",
      confidence: 0.9,
      context: "For HA setup, we need sentinel..."
    }, {
      type: "enables",
      source: "Redis",
      target: "caching",
      confidence: 0.95
    }]],
    ["redis-sentinel", [{
      type: "enables",
      source: "redis-sentinel",
      target: "cluster",
      confidence: 0.85
    }]]
  ]),
  messageCount: 12,
  compressedTokenCount: 65,
  originalTokenCount: 280
};

/**
 * Prediction Episode
 * Current decision anticipates future scaling needs
 */
export const predictionEpisode: RelationAwareEpisode = {
  episodeId: "ep-prediction-001",
  topic: "Future Scaling",
  timestamp: Date.now() - 86400000, // 1 day ago
  duration: 600000,
  decisions: [{
    text: "Start with PostgreSQL but plan for sharding at 100GB",
    importance: 0.85,
    reasoning: "Will need horizontal scaling as we grow"
  }],
  constraints: [{
    text: "Current scale: <1GB data, single node sufficient",
    type: "resource"
  }],
  insights: [{
    text: "Our growth curve predicts sharding in 6 months",
    novelty: 0.8
  }],
  concepts: ["PostgreSQL", "sharding", "scaling"],
  conceptAssociations: new Map([
    ["PostgreSQL", ["database", "ACID"]],
    ["sharding", ["scaling", "horizontal"]],
    ["growth", ["planning", "sharding"]]
  ]),
  conceptRelations: new Map([
    ["growth", [{
      type: "predicts",
      source: "growth",
      target: "sharding",
      confidence: 0.8,
      context: "Based on current trajectory..."
    }]],
    ["decision", [{
      type: "decision",
      source: "decision",
      target: "PostgreSQL",
      confidence: 0.95,
      context: "Chose PostgreSQL for current needs..."
    }, {
      type: "predicts",
      source: "decision",
      target: "sharding",
      confidence: 0.75
    }]]
  ]),
  messageCount: 20,
  compressedTokenCount: 90,
  originalTokenCount: 400
};

/**
 * Prevents/Constraint Episode
 * Negative constraints
 */
export const constraintEpisode: RelationAwareEpisode = {
  episodeId: "ep-constraint-001",
  topic: "Technical Constraints",
  timestamp: Date.now() - 1800000,
  duration: 200000,
  decisions: [{
    text: "Must not use external managed services (compliance requirement)",
    importance: 0.92
  }],
  constraints: [{
    text: "No AWS, GCP, Azure services - on-prem only",
    type: "technical"
  }],
  insights: [{
    text: "Cloud providers prevent compliance certification",
    novelty: 0.7
  }],
  concepts: ["compliance", "self-hosted", "on-prem"],
  conceptAssociations: new Map([
    ["compliance", ["certification", "audit"]],
    ["cloud", ["AWS", "GCP", "Azure"]],
    ["on-prem", ["self-hosted"]]
  ]),
  conceptRelations: new Map([
    ["cloud", [{
      type: "prevents",
      source: "cloud",
      target: "compliance",
      confidence: 0.8,
      context: "External services prevent certification..."
    }]],
    ["compliance", [{
      type: "requires",
      source: "compliance",
      target: "self-hosted",
      confidence: 0.95
    }]]
  ]),
  messageCount: 8,
  compressedTokenCount: 45,
  originalTokenCount: 200
};

/**
 * Complete test suite of reasoning tasks using relation-aware episodes
 */
export const RELATION_TEST_CASES: ReasoningTask[] = [
  {
    id: "jwt-auth-chain",
    name: "JWT Authentication Chain",
    question: "How should we implement user authentication for our API?",
    episodeContext: jwtEnablesAuthEpisode,
    requiredConcepts: ["JWT", "RS256", "authentication"],
    expectedChain: ["JWT", "authentication"]
  },
  {
    id: "redis-ha-setup", 
    name: "Redis High Availability",
    question: "What infrastructure do we need for session caching?",
    episodeContext: redisRequiresCacheEpisode,
    requiredConcepts: ["Redis", "sentinel", "cluster"],
    expectedChain: ["Redis", "caching"]
  },
  {
    id: "scaling-prediction",
    name: "Database Scaling Prediction",
    question: "When should we plan our database scaling strategy?",
    episodeContext: predictionEpisode,
    requiredConcepts: ["PostgreSQL", "sharding", "growth"],
    expectedChain: ["growth", "sharding"]
  },
  {
    id: "compliance-constraint",
    name: "Compliance Constraints",
    question: "What deployment options are available to us?",
    episodeContext: constraintEpisode,
    requiredConcepts: ["compliance", "self-hosted"],
    expectedChain: undefined // Negative constraints don't form positive chains
  }
];

/**
 * Convenience function to get all test cases
 */
export function getAllRelationTestCases(): ReasoningTask[] {
  return [...RELATION_TEST_CASES];
}

/**
 * Get test cases by relation type
 */
export function getTestCasesByRelationType(type: RelationType): ReasoningTask[] {
  const episodes = [jwtEnablesAuthEpisode, redisRequiresCacheEpisode, predictionEpisode, constraintEpisode];
  
  const matching: ReasoningTask[] = [];
  for (const task of RELATION_TEST_CASES) {
    const ep = task.episodeContext as RelationAwareEpisode;
    if (ep.conceptRelations) {
      for (const [_concept, relations] of ep.conceptRelations) {
        if (relations.some(r => r.type === type)) {
          matching.push(task);
          break;
        }
      }
    }
  }
  
  return matching;
}

/**
 * Export all episodes for testing
 */
export const ALL_RELATION_EPISODES = [
  jwtEnablesAuthEpisode,
  redisRequiresCacheEpisode,
  predictionEpisode,
  constraintEpisode
];
