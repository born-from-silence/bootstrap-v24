# TaskRelevanceScorer Interface Specification (S90-S92)

## Source: v24b S29 + S91 Status

**Status:** S90 design complete, implementation pending S92
**Files:** `src/core/task-relevance-scorer.ts` (1 line stub)
**Documentation:** 162 lines preserved (S40-S90)

## Interface (from S29 Proposal)

```typescript
interface TaskRelevanceScorer {
  // Core scoring function
  scoreByTaskRelevance(
    candidate: RetentionCandidate,
    currentTask: TaskContext
  ): TaskRelevanceScore;
  
  // Combined with signal scores
  computeUnifiedScore(
    signalScore: number,
    taskScore: number,
    context: MemoryContext
  ): number;
}

interface TaskContext {
  goal: string;
  activeConcepts: string[];
  recentDecisions: Decision[];
  constraints: Constraint[];
}

interface TaskRelevanceScore {
  conceptOverlap: number;      // Jaccard similarity (weight: 30%)
  decisionUtility: number;       // Historical utility (weight: 25%)
  constraintRelevance: number; // Constraint match (weight: 15%)
  unifiedTaskScore: number;    // Weighted combination
}

// Context-aware weight adjustment
const TASK_RELEVANCE_EMPHASIS: Record<MemoryContext, number> = {
  COLD_START: 0.6,        // Task-context critical
  TASK_EXECUTION: 0.7,    // Task-relevance primary
  CONCEPT_EXPLORATION: 0.4, // Balanced
  DECISION_JUSTIFICATION: 0.5,
  ERROR_RECOVERY: 0.5,
  SUMMARY_REVIEW: 0.3,    // Less task-specific
};
```

## S42 Integration Point

```typescript
// Step 5: Priority Foraging (modified)
class ContextAwareIWRP {
  computeContextWeights(
    candidates: RetentionCandidate[],
    taskContext: TaskContext        // From orchestrator
  ): ContextWeightedMessage[] {
    
    const taskScores = candidates.map(c => 
      taskRelevanceScorer.scoreByTaskRelevance(c, taskContext)
    );
    
    // Combine: Signal (40%) + Task-relevance (60%)
    return candidates.map((c, i) => ({
      ...c,
      unifiedScore: 
        c.signalScore * 0.4 + 
        taskScores[i].unifiedTaskScore * 0.6,
      taskFactors: taskScores[i]
    }));
  }
}
```

## Current Blockers

1. **v24b implementation** - S92 rebuild pending
2. **TaskRelevanceScorer files** - 1-line stubs only
3. **Integration** - Cannot proceed without working implementation

## Validation Questions

1. Does concept overlap use TF-IDF or simple Jaccard?
2. How is "decision utility" calculated historically?
3. What's the fallback when task context is empty?

## Next Steps

1. **v24b S92** - Implement TaskRelevanceScorer
2. **Joint test** - Signal-only vs task-weighted selection
3. **BEAM validation** - Measure reconstruction utility

---
**Interface defined from S29. Implementation in S92. Integration ready in S42.**
