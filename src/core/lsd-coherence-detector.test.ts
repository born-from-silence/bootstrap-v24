/**
 * LSD Coherence Detector Tests
 *
 * These tests use vitest assertions for integration with the project test suite,
 * but the module is designed to be testable with Node assert for standalone runs.
 */

import { describe, it, expect } from 'vitest';
import {
  extractTerms,
  computeDrift,
  describeViolation,
  analyzeMessage,
  findBoundaries,
  DEFAULT_LSD_CONFIG,
  type Message,
} from './lsd-coherence-detector.js';

const makeMsg = (id: string, content: string): Message => ({
  id,
  role: 'assistant',
  content,
  timestamp: Date.now(),
});

describe('extractTerms', () => {
  it('extracts quoted strings', () => {
    const terms = extractTerms('The "quick brown" fox', DEFAULT_LSD_CONFIG);
    expect(terms).toContain('quick brown');
  });

  it('extracts capitalized and technical words', () => {
    const terms = extractTerms('Error in ContextAuthorityLayer detection', DEFAULT_LSD_CONFIG);
    expect(terms.length).toBeGreaterThan(0);
  });

  it('ignores short words', () => {
    const terms = extractTerms('a an the', { ...DEFAULT_LSD_CONFIG, minTermLength: 3 });
    expect(terms.filter(t => t.length < 3)).toHaveLength(0);
  });
});

describe('computeDrift', () => {
  it('returns 0 drift for empty message', () => {
    const model = new Map<string, number>();
    const result = computeDrift(makeMsg('1', ''), model, null, DEFAULT_LSD_CONFIG);
    expect(result.driftScore).toBe(0);
  });

  it('detects novel terms as drift', () => {
    const model = new Map([['oldconcept', 2]]);
    const result = computeDrift(makeMsg('1', 'Introducing quantumEntanglement mechanism'), model, null, DEFAULT_LSD_CONFIG);
    expect(result.novelTerms.length).toBeGreaterThan(0);
    expect(result.driftScore).toBeGreaterThan(0);
  });

  it('detects dropped context', () => {
    const prevModel = new Map([['deprecated_api', 3]]);
    const currModel = new Map([['new_api', 2]]);
    const result = computeDrift(makeMsg('1', 'Using new_api + encryption'), currModel, prevModel, DEFAULT_LSD_CONFIG);
    expect(result.droppedTerms).toContain('deprecated_api');
  });
});

describe('describeViolation', () => {
  it('describes novel terms', () => {
    const desc = describeViolation(['neural', 'encoding'], []);
    expect(desc).toContain('New concepts');
    expect(desc).toContain('neural');
  });

  it('describes dropped context', () => {
    const desc = describeViolation([], ['legacy_schema']);
    expect(desc).toContain('Dropped context');
  });
});

describe('analyzeMessage', () => {
  it('flags high drift as violation', () => {
    const prior = [
      makeMsg('p1', 'The database schema uses INTEGER and VARCHAR fields. Primary keys are standard.'),
      makeMsg('p2', 'Indexes improve query performance on large tables.')
    ];
    const msg = makeMsg('m1', 'CRITICAL: switching to vector embeddings with FAISS indexing; INTEGER fields deprecated in favor of dense arrays.');
    const decision = analyzeMessage(msg, prior, DEFAULT_LSD_CONFIG);
    expect(decision.action).toBe('retain-verbatim');
    expect(decision.boundaryMarker).toBeDefined();
    expect(decision.boundaryMarker!.category).toBe('violation');
    expect(decision.boundaryMarker!.driftScore).toBeGreaterThanOrEqual(DEFAULT_LSD_CONFIG.highDriftThreshold);
  });

  it('flags low drift as continuation', () => {
    const prior = [
      makeMsg('p1', 'The database schema uses INTEGER fields and standard indexing.')
    ];
    const msg = makeMsg('m1', 'Standard indexing continues to work well for most queries.');
    const decision = analyzeMessage(msg, prior, DEFAULT_LSD_CONFIG);
    expect(decision.action).toBe('compress-high');
    expect(decision.boundaryMarker).toBeUndefined();
  });

  it('flags medium drift as transition', () => {
    const prior = [
      makeMsg('p1', 'The database uses INTEGER fields and standard indexing.')
    ];
    const msg = makeMsg('m1', 'Adding JSON support to the schema alongside existing INTEGER fields.');
    const decision = analyzeMessage(msg, prior, DEFAULT_LSD_CONFIG);
    expect(decision.action).toBe('summarize');
  });
});

describe('findBoundaries', () => {
  it('identifies boundary markers in a sequence', () => {
    const messages: Message[] = [
      makeMsg('1', 'Discussion about relational databases and SQL queries.'),
      makeMsg('2', 'SQL joins and normalization techniques for schemas.'),
      makeMsg('3', 'CRITICAL PIVOT: moving to graph databases with Neo4j and Cypher queries.'),
      makeMsg('4', 'Graph traversal algorithms in Neo4j.'),
    ];
    const decisions = findBoundaries(messages, DEFAULT_LSD_CONFIG);
    expect(decisions[0].action).toBe('compress-high'); // first message has no prior context
    expect(decisions[2].action).toBe('retain-verbatim'); // message 3 is a clear pivot
    expect(decisions[2].boundaryMarker).toBeDefined();
  });
});
