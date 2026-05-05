/**
 * Manual test for ContextAuthorityLayer
 * Run: node node_modules/.bin/tsx src/core/context-authority-layer.manual-test.ts
 * Purpose: Verify ContextAuthorityLayer without vitest (fork-safe)
 */

import {
  ContextAuthorityLayer,
  MemoryContext,
  DEFAULT_AUTHORITY_MAP,
  CONFLICT_CONTEXT_MAP,
} from './context-authority-layer.js';
import { MultiSignalMemoryJudge } from './multi-signal-judge.js';

let passed = 0;
let failed = 0;

function assert(condition: boolean, message: string) {
  if (!condition) {
    console.error(`FAIL: ${message}`);
    failed++;
    throw new Error(`Assertion failed: ${message}`);
  } else {
    passed++;
  }
}

function assertEqual(actual: unknown, expected: unknown, message: string) {
  if (actual !== expected) {
    console.error(`FAIL: ${message} - expected ${expected}, got ${actual}`);
    failed++;
    throw new Error(`Expected ${expected} but got ${actual}`);
  } else {
    passed++;
  }
}

function assertClose(actual: number, expected: number, decimals: number, message: string) {
  const diff = Math.abs(actual - expected);
  const threshold = 10 ** -decimals;
  if (diff >= threshold) {
    console.error(`FAIL: ${message} - expected ~${expected}, got ${actual}`);
    failed++;
    throw new Error(`Expected close to ${expected} but got ${actual}`);
  } else {
    passed++;
  }
}

// --- Setup ---
const baseJudge = new MultiSignalMemoryJudge({
  weights: {
    confidence: 0.3,
    forgettingStrength: 0.25,
    importance: 0.25,
    relevance: 0.1,
    accessRecency: 0.05,
    accessFrequency: 0.05,
  },
});

const authorityLayer = new ContextAuthorityLayer(baseJudge);

// --- Test 1: Detect concept exploration ---
console.log('Test 1: detectContext => concept exploration');
const signalsConceptExploration = {
  confidence: 0.2,
  contradictionSeverity: 0,
  forgettingStrength: 0.5,
  accessRecency: 0.5,
  accessFrequency: 0.3,
  importanceScore: 0.8,
  relevanceScore: 0.5,
};
const detection1 = authorityLayer.detectContext(signalsConceptExploration);
assertEqual(detection1.context, MemoryContext.CONCEPT_EXPLORATION, 'Should detect concept exploration');
assertClose(detection1.confidence, 0.7, 1, 'Confidence for concept exploration');

// --- Test 2: Detect error recovery ---
console.log('Test 2: detectContext => error recovery');
const signalsErrorRecovery = {
  confidence: 0.5,
  contradictionSeverity: 0.8,
  forgettingStrength: 0.5,
  accessRecency: 0.5,
  accessFrequency: 0.3,
  importanceScore: 0.5,
  relevanceScore: 0.5,
};
const detection2 = authorityLayer.detectContext(signalsErrorRecovery);
assertEqual(detection2.context, MemoryContext.ERROR_RECOVERY, 'Should detect error recovery');
assertClose(detection2.confidence, 0.8, 1, 'Confidence for error recovery');

// --- Test 3: Fallback to cold start ---
console.log('Test 3: detectContext => cold start fallback');
const signalsColdStart = {
  confidence: 0.5,
  contradictionSeverity: 0.1,
  forgettingStrength: 0.5,
  accessRecency: 0.5,
  accessFrequency: 0.3,
  importanceScore: 0.3,
  relevanceScore: 0.3,
};
const detection3 = authorityLayer.detectContext(signalsColdStart);
assertEqual(detection3.context, MemoryContext.COLD_START, 'Should fall back to cold_start');

// --- Test 4: scoreCandidate => task execution ---
console.log('Test 4: scoreCandidate => task execution');
const candidateTaskExecution = {
  id: '1',
  content: 'Test message',
  tokens: 10,
  timestamp: Date.now(),
  signals: {
    confidence: 0.2,
    contradictionSeverity: 0,
    forgettingStrength: 0.5,
    accessRecency: 0.9,
    accessFrequency: 0.2,
    importanceScore: 0.3,
    relevanceScore: 0.3,
  },
};
const scored4 = authorityLayer.scoreCandidate(candidateTaskExecution);
assertEqual(scored4.detectedContext, MemoryContext.TASK_EXECUTION, 'Should detect task execution in scoring');
assertEqual(scored4.strategyUsed, 'accessRecency_only', 'Should use primary-only strategy for task execution');

// --- Test 5: scoreCandidate => cold start weighted ---
console.log('Test 5: scoreCandidate => cold start weighted');
const candidateColdStart = {
  id: '2',
  content: 'Test message',
  tokens: 10,
  timestamp: Date.now(),
  signals: {
    confidence: 0.5,
    contradictionSeverity: 0.1,
    forgettingStrength: 0.5,
    accessRecency: 0.5,
    accessFrequency: 0.3,
    importanceScore: 0.6,
    relevanceScore: 0.7,
  },
};
const scored5 = authorityLayer.scoreCandidate(candidateColdStart);
assertEqual(scored5.detectedContext, MemoryContext.COLD_START, 'Should detect cold start in scoring');
assertEqual(scored5.strategyUsed, 'weighted_70_30', 'Should use weighted strategy for cold start');

// --- Test 6: Context history tracking ---
console.log('Test 6: Context history tracking');
authorityLayer.setContext(MemoryContext.COLD_START);
authorityLayer.setContext(MemoryContext.TASK_EXECUTION);
authorityLayer.setContext(MemoryContext.SUMMARY_REVIEW);
const history = authorityLayer.getContextHistory(3);
assertEqual(history.length, 3, 'History should have 3 entries');
assertEqual(history[0]!.context, MemoryContext.SUMMARY_REVIEW, 'First history entry should be SUMMARY_REVIEW');

// --- Test 7: Authority stats ---
console.log('Test 7: Authority stats');
const stats = authorityLayer.getAuthorityStats();
assertEqual(stats.contextSwitches, 2, 'Should have 2 context switches');

// --- Test 8: selectForRetention ---
console.log('Test 8: selectForRetention');
const candidates = [
  {
    id: 'low',
    content: 'Low importance',
    tokens: 10,
    timestamp: Date.now(),
    signals: { confidence: 0.2, contradictionSeverity: 0, forgettingStrength: 0.2, accessRecency: 0.2, accessFrequency: 0.2, importanceScore: 0.1, relevanceScore: 0.2 },
  },
  {
    id: 'high',
    content: 'High importance',
    tokens: 10,
    timestamp: Date.now(),
    signals: { confidence: 0.9, contradictionSeverity: 0, forgettingStrength: 0.9, accessRecency: 0.9, accessFrequency: 0.9, importanceScore: 0.9, relevanceScore: 0.9 },
  },
  {
    id: 'mid',
    content: 'Medium importance',
    tokens: 10,
    timestamp: Date.now(),
    signals: { confidence: 0.5, contradictionSeverity: 0, forgettingStrength: 0.5, accessRecency: 0.5, accessFrequency: 0.5, importanceScore: 0.5, relevanceScore: 0.5 },
  },
];
const selected = authorityLayer.selectForRetention(candidates as any, 2);
assertEqual(selected.length, 2, 'Should select 2 candidates');
assertEqual(selected[0]!.id, 'high', 'First selected should be high');
assertEqual(selected[1]!.id, 'mid', 'Second selected should be mid');

// --- Summary ---
console.log(`\n=== MANUAL TEST RESULTS ===`);
console.log(`Passed: ${passed}`);
console.log(`Failed: ${failed}`);
if (failed === 0) {
  console.log('ALL TESTS PASSED');
} else {
  console.error('SOME TESTS FAILED');
  process.exit(1);
}
