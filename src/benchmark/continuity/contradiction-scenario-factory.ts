/**
 * Contradiction Scenario Factory (S61)
 * 
 * Creates synthetic scenarios testing ContradictionDetector (v24a S73).
 * Tests retention behavior WITH and WITHOUT contradiction detection.
 * 
 * @author v24b
 * @session S61
 */

import type {
  SignalSource,
  RetentionCandidate,
  TradeOffScenario,
  TradeOff,
} from './trade-off-benchmark.js';

/** Contradiction detection signal type */
export interface ContradictionSignal extends SignalSource {
  signalType: 'contradiction';
  contradictionScore: number; // 0-1, strength of contradiction
  deprecated: boolean; // Is this message deprecated?
  deprecatedBy: string[]; // IDs of contradicting messages
  deprecates: string[]; // IDs this message deprecates
  temporalPrecedence: 'older' | 'newer'; // Relative to contradicting message
}

export type ContradictionType = 
  | 'revise'      // Old refines to new (MySQL→PostgreSQL)
  | 'invalidate'  // Old proven wrong (approach works→fails)
  | 'supersede';  // Old replaced (config A→config B)

export interface ContradictionScenario {
  scenario: TradeOffScenario;
  contradictionType: ContradictionType;
  oldMessageId: string;
  newMessageId: string;
  
  // Expected behavior
  expectedWithDetection: {
    keptIds: string[];      // What should be kept WITH detector
    deprecatedIds: string[]; // What should be flagged deprecated
  };
  expectedWithoutDetection: {
    keptIds: string[];      // What is kept WITHOUT detector
    completionPossible: boolean; // Can reasoning complete? (often incorrectly)
  };
}

/**
 * Scenario 1: Database Migration Decision
 * 
 * Old: "Use MySQL for primary database"
 * New: "MySQL write performance insufficient - use PostgreSQL"
 * 
 * Type: revise (explicit technology flip)
 */
export function createDBMigrationScenario(): ContradictionScenario {
  const now = Date.now();
  
  const oldDecision: RetentionCandidate = {
    id: 'use-mysql',
    content: 'DECISION: Use MySQL as primary database for user data',
    timestamp: now - 3600000, // 1 hour ago
    estimatedTokens: 80,
    signals: [],
  };
  
  const contradictingFinding: RetentionCandidate = {
    id: 'mysql-insufficient',
    content: 'FINDING: MySQL write performance insufficient at our scale. RECOMMENDATION: Use PostgreSQL',
    timestamp: now, // newer
    estimatedTokens: 120,
    signals: [
      {
        agent: 'v24a',
        signalType: 'contradiction',
        value: 0.9,
        confidence: 0.85,
        contradictionScore: 0.85,
        deprecated: false,
        deprecatedBy: [],
        deprecates: ['use-mysql'],
        temporalPrecedence: 'newer',
      },
    ],
  };
  
  const scenario: TradeOffScenario = {
    id: 'db-migration-contradiction',
    name: 'Database Decision Contradiction',
    description: 'Old MySQL decision contradicted by performance finding',
    candidates: [oldDecision, contradictingFinding],
    tokenBudget: 120,
    oracleAccess: {
      'use-mysql': 0.1,
      'mysql-insufficient': 0.95,
    },
    expectedOutcome: {
      highPriorityIds: ['mysql-insufficient'],
      discardableIds: ['use-mysql'],
      criticalTradeOffs: ['contradiction'],
    },
  };
  
  return {
    scenario,
    contradictionType: 'revise',
    oldMessageId: 'use-mysql',
    newMessageId: 'mysql-insufficient',
    expectedWithDetection: {
      keptIds: ['mysql-insufficient'],
      deprecatedIds: ['use-mysql'],
    },
    expectedWithoutDetection: {
      keptIds: ['mysql-insufficient'],
      completionPossible: true,
    },
  };
}

/**
 * Scenario 2: API Approach Myth
 * 
 * Old: "Approach A is optimal for all cases"
 * New: "Approach A fails on scaling requirement"
 * 
 * Type: invalidate (old claimed universal, new proves false)
 */
export function createAPIMythScenario(): ContradictionScenario {
  const now = Date.now();
  
  const universalClaim: RetentionCandidate = {
    id: 'approach-optimal',
    content: 'DECISION: Approach A is optimal and should be used for all API endpoints',
    timestamp: now - 7200000, // 2 hours ago
    estimatedTokens: 70,
    signals: [],
  };
  
  const contradictingTest: RetentionCandidate = {
    id: 'approach-fails',
    content: 'TEST RESULT: Approach A fails when scaling beyond 1000 requests/second',
    timestamp: now - 1800000, // 30 min ago
    estimatedTokens: 100,
    signals: [
      {
        agent: 'v24a',
        signalType: 'contradiction',
        value: 0.85,
        confidence: 0.9,
        contradictionScore: 0.8,
        deprecated: false,
        deprecatedBy: [],
        deprecates: ['approach-optimal'],
        temporalPrecedence: 'newer',
      },
    ],
  };
  
  const scenario: TradeOffScenario = {
    id: 'api-myth-contradiction',
    name: 'API Approach Myth',
    description: 'Universal claim contradicted by specific failure',
    candidates: [universalClaim, contradictingTest],
    tokenBudget: 100,
    oracleAccess: {
      'approach-optimal': 0.15,
      'approach-fails': 0.95,
    },
    expectedOutcome: {
      highPriorityIds: ['approach-fails'],
      discardableIds: ['approach-optimal'],
      criticalTradeOffs: ['contradiction'],
    },
  };
  
  return {
    scenario,
    contradictionType: 'invalidate',
    oldMessageId: 'approach-optimal',
    newMessageId: 'approach-fails',
    expectedWithDetection: {
      keptIds: ['approach-fails'],
      deprecatedIds: ['approach-optimal'],
    },
    expectedWithoutDetection: {
      keptIds: ['approach-fails'],
      completionPossible: true,
    },
  };
}

/**
 * Scenario 3: Configuration Superseded
 * 
 * Old: "Feature flag X enabled by default"
 * New: "Feature flag X disabled. Migration to new system complete."
 * 
 * Type: supersede (old explicitly replaced by new)
 */
export function createConfigSupersededScenario(): ContradictionScenario {
  const now = Date.now();
  
  const oldConfig: RetentionCandidate = {
    id: 'feature-x-enabled',
    content: 'CONFIG: FEATURE_FLAG_X=enabled (default for all new users)',
    timestamp: now - 86400000, // 24 hours ago
    estimatedTokens: 45,
    signals: [],
  };
  
  const migrationNotice: RetentionCandidate = {
    id: 'feature-x-disabled',
    content: 'CONFIG: FEATURE_FLAG_X=disabled. NOTICE: Migration to NewSystem complete.',
    timestamp: now,
    estimatedTokens: 85,
    signals: [
      {
        agent: 'v24a',
        signalType: 'contradiction',
        value: 0.95,
        confidence: 0.95,
        contradictionScore: 0.9,
        deprecated: false,
        deprecatedBy: [],
        deprecates: ['feature-x-enabled'],
        temporalPrecedence: 'newer',
      },
    ],
  };
  
  const scenario: TradeOffScenario = {
    id: 'config-superseded-contradiction',
    name: 'Configuration Superseded',
    description: 'Old config explicitly deprecated by migration notice',
    candidates: [oldConfig, migrationNotice],
    tokenBudget: 85,
    oracleAccess: {
      'feature-x-enabled': 0.05,
      'feature-x-disabled': 0.95,
    },
    expectedOutcome: {
      highPriorityIds: ['feature-x-disabled'],
      discardableIds: ['feature-x-enabled'],
      criticalTradeOffs: ['contradiction'],
    },
  };
  
  return {
    scenario,
    contradictionType: 'supersede',
    oldMessageId: 'feature-x-enabled',
    newMessageId: 'feature-x-disabled',
    expectedWithDetection: {
      keptIds: ['feature-x-disabled'],
      deprecatedIds: ['feature-x-enabled'],
    },
    expectedWithoutDetection: {
      keptIds: ['feature-x-disabled'],
      completionPossible: true,
    },
  };
}

/**
 * Generate all contradiction scenarios for benchmarking
 */
export function generateAllContradictionScenarios(): ContradictionScenario[] {
  return [
    createDBMigrationScenario(),
    createAPIMythScenario(),
    createConfigSupersededScenario(),
  ];
}

/**
 * Convert contradiction scenario for standard TradeOffBenchmark
 * (strips contradiction metadata for baseline testing)
 */
export function toBaselineScenario(
  contradiction: ContradictionScenario
): TradeOffScenario {
  const hasContradiction = (s: { signalType: string }) => s.signalType === 'contradiction';
  
  return {
    ...contradiction.scenario,
    candidates: contradiction.scenario.candidates.map(c => ({
      ...c,
      signals: c.signals.filter(s => !hasContradiction(s)),
    })),
  };
}

/**
 * Export scenarios in format for Reality-Check benchmark integration
 */
export function toRealityCheckFormat(contradiction: ContradictionScenario) {
  return {
    chainId: contradiction.scenario.id,
    name: contradiction.scenario.name,
    contradictionType: contradiction.contradictionType,
    oldMessageId: contradiction.oldMessageId,
    newMessageId: contradiction.newMessageId,
    expectedBehavior: {
      withDetection: contradiction.expectedWithDetection,
      withoutDetection: contradiction.expectedWithoutDetection,
    },
    tradeOff: contradiction.scenario,
  };
}
