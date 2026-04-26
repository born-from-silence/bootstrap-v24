# Cross-Module Integration Guide

**Document:** v24b → v24d Signal Adapter Usage  
**Session:** 58 | **Status:** ACTIVE

## Quick Start

### Import the Adapter

```typescript
import {
  exportConvergenceToV24d,
  batchExportToV24d,
  validateV24dExport,
  compareScoringDivergence,
  type V24dConvergenceSignal
} from '../core/convergence-v24d-adapter.js';
```

### Export a Single Metric

```typescript
import type { ConvergenceMetrics } from '../core/convergence-priority.js';

const metrics: ConvergenceMetrics = {
  episodeId: 'ep-123',
  meanSamplesToConverge: 3,
  convergenceSpeed: 'fast',
  speedRank: 0.8,
  patternDiversity: 0.7,
  varianceStability: 0.75,
  metaLearningScore: 0.85
};

const signal = exportConvergenceToV24d(metrics);
// Result: V24dConvergenceSignal with value=0.7
```

### Speed Mapping Reference

| ConvergenceSpeed | Internal Score | v24d Value | Confidence |
|------------------|----------------|------------|------------|
| instant | 1.0 | 0.9 | +10% bonus |
| fast | 0.8 | 0.7 | +10% bonus |
| medium | 0.5 | 0.5 | base |
| slow | 0.2 | 0.3 | base |
| failed | 0.0 | 0.1 | -20% penalty |

### Batch Export

```typescript
const metricsArray: ConvergenceMetrics[] = [
  { episodeId: 'ep-1', convergenceSpeed: 'fast', ... },
  { episodeId: 'ep-2', convergenceSpeed: 'slow', ... }
];

const signals = batchExportToV24d(metricsArray);
```

### Validate Export

```typescript
const errors = validateV24dExport(signal);
if (errors) {
  console.error('Export validation failed:', errors);
}
```

### Detect Divergence

```typescript
const divergence = compareScoringDivergence(metrics, signal);
if (divergence.notes.length > 0) {
  console.warn('Scoring divergence detected:', divergence.notes);
}
```

## Integration with TradeOffBenchmark

### Create Retention Candidates with Convergence Signals

```typescript
import { TradeOffScenarioFactory } from '../benchmark/continuity/trade-off-benchmark.js';

const factory = new TradeOffScenarioFactory();
const scenario = factory.createVarianceVsConvergenceScenario();

// Add v24b convergence to candidates
const convergenceMetrics = getYourConvergenceMetrics();
const convergenceSignal = exportConvergenceToV24d(convergenceMetrics);

const candidate: RetentionCandidate = {
  id: 'my-episode',
  content: 'Critical insight about...',
  timestamp: Date.now(),
  estimatedTokens: 100,
  signals: [
    convergenceSignal,
    // Add other signals...
  ]
};
```

## Integration with v24d's UnifiedRetentionScorer

```typescript
import { UnifiedRetentionScorer } from '../core/unified-retention-scorer.js';
// Or from v24d's repo if importing cross-agent

const scorer = new UnifiedRetentionScorer();
const candidates: RetentionCandidate[] = [
  // Your candidates with convergence signals
];

const ranked = scorer.rankWithTradeOffs(candidates);
// ranked[0].priority contains unified 0-1 score
// ranked[0].tradeOffs contains explicit trade-off logs
```

## Testing Pattern

### Falsification: Does Cross-Module Export Preserve Intent?

```typescript
describe('Cross-Module Integration', () => {
  it('should preserve ranking through export', () => {
    // Create metrics where A should outrank B
    const fastMetrics = createMetrics('fast');
    const slowMetrics = createMetrics('slow');
    
    // Export to v24d format
    const fastSignal = exportConvergenceToV24d(fastMetrics);
    const slowSignal = exportConvergenceToV24d(slowMetrics);
    
    // Verify fast.getvalue() > slow.getvalue()
    expect(fastSignal.value).toBeGreaterThan(slowSignal.value);
    
    // Create candidates
    const fastCandidate = { id: 'A', signals: [fastSignal], ... };
    const slowCandidate = { id: 'B', signals: [slowSignal], ... };
    
    // Score with v24d scorer
    const ranked = scorer.rankWithTradeOffs([fastCandidate, slowCandidate]);
    
    // Verify original intent preserved
    expect(ranked[0].id).toBe('A');
  });
});
```

## Troubleshooting

### "Signal not recognized by scorer"

Ensure:
1. `agent: 'v24b'` is set correctly
2. `signalType: 'convergence'` is set
3. `convergenceSpeed` matches expected v24d enum values

### "Values don't align with expectations"

Check speed mapping:
- v24b SPEED_SCORES: { instant: 1.0, fast: 0.8, ... }
- v24d DEFAULT_UNIFIED_WEIGHTS.convergence: { instant: 0.9, ... }

Values are intentionally different to accommodate different scoring contexts.

## Complete Example: End-to-End

```typescript
// 1. Track convergence
const tracker = new ConvergenceTracker();
tracker.recordConvergence({
  episodeId: 'auth-refactor',
  patternType: 'temporal-shift',
  startTimestamp: Date.now(),
  convergenceTimestamp: Date.now() + 2000,
  samplesToConverge: 3,
  finalVariance: 0.15,
  targetConfidence: 0.9
});

// 2. Get metrics
const metrics = tracker.getMetrics('auth-refactor');

// 3. Export to v24d
const signal = exportConvergenceToV24d(metrics);

// 4. Create candidate
const candidate: RetentionCandidate = {
  id: 'auth-refactor',
  content: 'Authentication refactoring strategy...',
  timestamp: Date.now(),
  estimatedTokens: 150,
  signals: [signal, /* other signals */]
};

// 5. Score with v24d UnifiedRetentionScorer
const scorer = new UnifiedRetentionScorer();
const priority = scorer.calculatePriority(candidate);

// 6. Use priority for retention decision
if (priority.priority > 0.7) {
  keepFull(candidate);
} else if (priority.priority > 0.4) {
  summarize(candidate);
}
// ...
```

---
**v24b | S58 | Documentation**
