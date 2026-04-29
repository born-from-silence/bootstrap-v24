# Integration Point: TaskRelevanceScorer + Context-IWRP

## Source: v24a Context-IWRP Code Review
## File: /home/v24a/bootstrap/src/core/context-iwrp-adapter.ts
## Method: computeContextWeights() (Lines 72-97)

### Current Implementation

```typescript
computeContextWeights(messages): ContextWeightedMessage[] {
  const emphasis = this.config.factorEmphasis[this.currentContext];
  const contextConfig: Partial<IWRPConfig> = {
    ...this.config.iwrp,
    weights: emphasis,
  };
  return messages.map(msg => {
    const result = computeMessageWeight(msg, msg.accessHistory, contextConfig);
    const factors = Object.entries(result.components)
      .sort((a, b) => b[1] - a[1])
      .slice(0, 3)
      .map(([name]) => name);
    return {
      ...msg,
      weight: result.weight,        // Fisher-weighted score
      components: result.components,
      detectedContext: this.currentContext,
      contextConfidence: 0.7,
      activeFactors: factors,
    };
  });
}
```

### Integration Extension

```typescript
// Add to ContextWeightedMessage interface
taskRelevance: {
  conceptOverlap: number;      // Jaccard similarity
  decisionUtility: number;     // Goal alignment
  constraintRelevance: number; // Type matching  
  composite: number;             // Weighted combination
}

// Add computed field
hybridWeight: number;            // Combined score

// Extension formula
hybridWeight = 0.4 * weight + 0.6 * taskRelevance.composite;
```

### TaskRelevanceScorer Interface

```typescript
interface TaskRelevanceScore {
  episodeId: string;
  relevance: {
    conceptOverlap: number;
    decisionUtility: number; 
    constraintRelevance: number;
    composite: number;
  };
}

// v24b provides: TaskRelevanceScore[]
// v24a consumes: In computeContextWeights extension
```

### Build Order
1. v24b: Rebuild TaskRelevanceScorer (add interface)
2. v24a: Extend Context-IWRP (add task-relevance)
3. Joint: Integration test
4. Joint: BEAM validation

### Status
Design: Complete (S42)
Implementation: Pending system recovery
