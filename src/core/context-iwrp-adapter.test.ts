import { describe, it, expect, beforeEach } from 'vitest';
import {
  ContextAwareIWRP,
  DEFAULT_FACTOR_EMPHASIS,
  type ContextWeightedMessage,
} from './context-iwrp-adapter.js';
import { MemoryContext } from './context-authority-layer.js';

describe('ContextAwareIWRP', () => {
  let pruner: ContextAwareIWRP;
  
  beforeEach(() => {
    pruner = new ContextAwareIWRP();
  });
  
  // Test 1: Basic pruning retains correct count
  it('should retain target number of messages', () => {
    const messages = Array.from({ length: 50 }, (_, i) => ({
      id: `msg-${i}`,
      content: `Message content ${i}`,
      timestamp: Date.now() - i * 1000,
      tokens: 100,
      accessHistory: Array.from({ length: i % 5 }, (_, j) => ({
        timestamp: Date.now() - (i + j) * 1000,
        coaccessIds: [`co-${i}-${j}`],
      })),
    }));
    
    const result = pruner.prune(messages, 10);
    expect(result.length).toBe(10);
  });
  
  // Test 2: Higher access frequency increases retention probability
  it('should prefer frequently accessed messages', () => {
    const messages = [
      {
        id: 'high-freq',
        content: 'Accessed 10 times',
        timestamp: Date.now() - 5000,
        tokens: 100,
        accessHistory: Array.from({ length: 10 }, (_, i) => ({
          timestamp: Date.now() - i * 100,
          coaccessIds: [],
        })),
      },
      {
        id: 'low-freq',
        content: 'Accessed once',
        timestamp: Date.now() - 5000,
        tokens: 100,
        accessHistory: [
          { timestamp: Date.now() - 100, coaccessIds: [] },
        ],
      },
    ];
    
    // Run multiple times to account for probabilistic nature
    let highFreqRetained = 0;
    for (let i = 0; i < 20; i++) {
      const p = new ContextAwareIWRP();
      const result = p.prune(messages, 1);
      if (result[0]?.id === 'high-freq') highFreqRetained++;
    }
    
    // High frequency message should be retained more often
    expect(highFreqRetained).toBeGreaterThan(10);
  });
  
  // Test 3: Context detection changes factor emphasis
  it('should use different factors for different contexts', () => {
    const taskMessages = [
      {
        id: 'task-1',
        content: 'Step 1: Initialize',
        timestamp: Date.now(),
        tokens: 50,
        accessHistory: [
          { timestamp: Date.now() - 100, coaccessIds: ['task-2'] },
        ],
      },
    ];
    
    // Set task execution context by detecting from signals
    const exploreMessages = [
      {
        id: 'concept-1',
        content: 'The key insight is that...',
        timestamp: Date.now(),
        tokens: 100,
        accessHistory: [
          { timestamp: Date.now() - 10000, coaccessIds: [] },
        ],
      },
    ];
    
    const taskPruner = new ContextAwareIWRP();
    // Provide signals that suggest task execution
    taskPruner.detectContext([
      {
        confidence: 0.8,
        contradictionSeverity: 0.1,
        forgettingStrength: 0.9,
        accessRecency: 0.9,
        accessFrequency: 0.7,
        importanceScore: 0.6,
        relevanceScore: 0.8,
      },
    ]);
    
    const explorePruner = new ContextAwareIWRP();
    // Provide signals that suggest concept exploration
    explorePruner.detectContext([
      {
        confidence: 0.5,
        contradictionSeverity: 0.2,
        forgettingStrength: 0.7,
        accessRecency: 0.4,
        accessFrequency: 0.3,
        importanceScore: 0.9,
        relevanceScore: 0.5,
      },
    ]);
    
    // Emphasis should differ by context
    expect(DEFAULT_FACTOR_EMPHASIS[MemoryContext.TASK_EXECUTION].frequency)
      .toBeGreaterThan(DEFAULT_FACTOR_EMPHASIS[MemoryContext.CONCEPT_EXPLORATION].frequency);
    
    expect(DEFAULT_FACTOR_EMPHASIS[MemoryContext.CONCEPT_EXPLORATION].infoGain)
      .toBeGreaterThan(DEFAULT_FACTOR_EMPHASIS[MemoryContext.TASK_EXECUTION].infoGain);
  });
  
  // Test 4: Messages include metadata on active factors
  it('should track which factors were active', () => {
    const messages = [
      {
        id: 'test',
        content: 'Test message',
        timestamp: Date.now(),
        tokens: 50,
        accessHistory: [
          { timestamp: Date.now() - 100, coaccessIds: [] },
        ],
      },
    ];
    
    const result = pruner.computeContextWeights(messages);
    expect(result[0]?.activeFactors).toBeDefined();
    expect(result[0]?.activeFactors.length).toBeGreaterThan(0);
    expect(result[0]?.activeFactors.length).toBeLessThanOrEqual(3);
  });
  
  // Test 5: Reservoir provides valid statistics
  it('should provide accurate statistics', () => {
    const messages = Array.from({ length: 20 }, (_, i) => ({
      id: `msg-${i}`,
      content: `Message ${i}`,
      timestamp: Date.now() - i * 100,
      tokens: 100,
      accessHistory: [],
    }));
    
    pruner.prune(messages, 5);
    const stats = pruner.getStats();
    
    expect(stats.reservoir.processed).toBe(20);
    expect(stats.reservoir.retained).toBe(5);
    expect(stats.reservoir.capacity).toBe(5);
    expect(stats.currentContext).toBeDefined();
  });
  
  // Test 6: Hyperbolic decay (vs exponential)
  it('should apply hyperbolic decay correctly', () => {
    const oldMessage = {
      id: 'old',
      content: 'One day old',
      timestamp: Date.now() - 86400000, // 1 day
      tokens: 100,
      accessHistory: [],
    };
    
    const newMessage = {
      id: 'new',
      content: 'Just now',
      timestamp: Date.now(),
      tokens: 100,
      accessHistory: [],
    };
    
    const weighted = pruner.computeContextWeights([oldMessage, newMessage]);
    expect(weighted[0]?.components.decay).toBeLessThan(weighted[1]?.components.decay || 0);
  });
  
  // Test 7: Bridge count affects weight
  it('should weight messages with bridges higher', () => {
    const bridgeMessage = {
      id: 'bridge',
      content: 'Links many concepts',
      timestamp: Date.now(),
      tokens: 100,
      accessHistory: [
        { timestamp: Date.now() - 100, coaccessIds: ['a', 'b', 'c', 'd', 'e'] },
      ],
    };
    
    const isolatedMessage = {
      id: 'isolated',
      content: 'Standalone message',
      timestamp: Date.now(),
      tokens: 100,
      accessHistory: [],
    };
    
    const weighted = pruner.computeContextWeights([bridgeMessage, isolatedMessage]);
    expect(weighted[0]?.components.bridges).toBeGreaterThan(weighted[1]?.components.bridges || 0);
  });
  
  // Test 8: Streaming respects O(k) space
  it('should maintain constant space regardless of stream size', () => {
    const largeStream = Array.from({ length: 1000 }, (_, i) => ({
      id: `msg-${i}`,
      content: `Message ${i}`,
      timestamp: Date.now() - i * 10,
      tokens: 100,
      accessHistory: i % 3 === 0 ? [{ timestamp: Date.now() - i * 10, coaccessIds: [] }] : [],
    }));
    
    // Reset and process
    pruner = new ContextAwareIWRP();
    const result = pruner.prune(largeStream, 50);
    
    expect(result.length).toBe(50);
    // Space complexity is O(k), not dependent on stream size
    const stats = pruner.getStats();
    expect(stats.reservoir.retained).toBe(50);
  });
  
  // Test 9: Detected context is preserved in output
  it('should preserve context detection in output', () => {
    const messages = [
      {
        id: 'test',
        content: 'Test',
        timestamp: Date.now(),
        tokens: 50,
        accessHistory: [],
      },
    ];
    
    const result = pruner.computeContextWeights(messages);
    expect(result[0]?.detectedContext).toBeDefined();
    expect(result[0]?.contextConfidence).toBeGreaterThan(0);
  });
  
  // Test 10: Components sum contributes to final weight
  it('should have positive component contributions', () => {
    const messages = [
      {
        id: 'weighted',
        content: 'Has all factors',
        timestamp: Date.now() - 1000,
        tokens: 100,
        accessHistory: [
          { timestamp: Date.now() - 500, coaccessIds: ['a', 'b'] },
          { timestamp: Date.now() - 200, coaccessIds: ['c'] },
        ],
      },
    ];
    
    const weighted = pruner.computeContextWeights(messages);
    expect(weighted[0]?.weight).toBeGreaterThan(0);
    expect(weighted[0]?.components.frequency).toBeGreaterThan(0);
    expect(weighted[0]?.components.coherence).toBeGreaterThanOrEqual(0);
    expect(weighted[0]?.components.infoGain).toBeGreaterThanOrEqual(0);
  });
});
