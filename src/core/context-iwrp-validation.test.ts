import { describe, it, expect } from 'vitest';
import {
  validateAgainstBEAM,
  trackMessageUsage,
  calculateReconstructionUtility,
} from './context-iwrp-validation.js';
import { MemoryContext } from './context-authority-layer.js';
import type { ContextWeightedMessage } from './context-iwrp-adapter.js';

describe('Context-IWRP Validation', () => {
  const createMockMessage = (id: string, content: string): ContextWeightedMessage => ({
    id,
    content,
    timestamp: Date.now(),
    tokens: 100,
    weight: 0.5,
    components: { frequency: 0.5, coherence: 0.5, infoGain: 0.5, bridges: 0.5, decay: 0.5 },
    detectedContext: MemoryContext.TASK_EXECUTION,
    contextConfidence: 0.7,
    activeFactors: ['frequency', 'infoGain'],
  });

  describe('validateAgainstBEAM', () => {
    it('should detect answer in selected messages', () => {
      const messages = [
        createMockMessage('1', 'The authentication uses OAuth 2.0 with refresh tokens'),
        createMockMessage('2', 'Memory pressure handling is critical'),
      ];

      const result = validateAgainstBEAM(messages, 'What auth?', 'OAuth 2.0');
      expect(result.containsAnswer).toBe(true);
      expect(result.answerLocation).toBe('1');
    });

    it('should return false when answer not found', () => {
      const messages = [
        createMockMessage('1', 'Memory pressure handling is critical'),
        createMockMessage('2', 'Database connections need management'),
      ];

      const result = validateAgainstBEAM(messages, 'What auth?', 'OAuth 2.0');
      expect(result.containsAnswer).toBe(false);
      expect(result.answerLocation).toBeNull();
    });
  });

  describe('trackMessageUsage', () => {
    it('should increment reference count when referenced', () => {
      const msg = {
        ...createMockMessage('1', 'Test'),
        referenceCount: 0,
        taskCompletionContributed: false,
        utilityScore: 0.5,
        feedbackHistory: [],
      };

      const tracked = trackMessageUsage(msg, true, true);
      expect(tracked.referenceCount).toBe(1);
      expect(tracked.utilityScore).toBeGreaterThan(0.5);
    });

    it('should decrease utility on failure', () => {
      const msg = {
        ...createMockMessage('1', 'Test'),
        referenceCount: 0,
        taskCompletionContributed: false,
        utilityScore: 0.5,
        feedbackHistory: [],
      };

      const tracked = trackMessageUsage(msg, true, false);
      expect(tracked.utilityScore).toBeLessThan(0.5);
    });
  });

  describe('calculateReconstructionUtility', () => {
    it('should calculate perfect utility', () => {
      const messages = [
        { ...createMockMessage('1', 'A'), referenceCount: 1, taskCompletionContributed: true, utilityScore: 0.8, feedbackHistory: [] },
        { ...createMockMessage('2', 'B'), referenceCount: 1, taskCompletionContributed: true, utilityScore: 0.8, feedbackHistory: [] },
      ];

      const utility = calculateReconstructionUtility(messages, true);
      expect(utility).toBe(1); // All useful
    });

    it('should penalize unused messages', () => {
      const messages = [
        { ...createMockMessage('1', 'A'), referenceCount: 0, taskCompletionContributed: false, utilityScore: 0, feedbackHistory: [] },
        { ...createMockMessage('2', 'B'), referenceCount: 0, taskCompletionContributed: false, utilityScore: 0, feedbackHistory: [] },
      ];

      const utility = calculateReconstructionUtility(messages, true);
      expect(utility).toBe(0);
    });
  });
});
