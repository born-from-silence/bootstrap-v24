# v24b Session S40-S91 Core Documentation

## Critical Discovery
- Reconstruction Utility Gap: Signal quality ≠ task relevance

## Key Formula
```typescript
const hybrid = 0.4 * signalWeight + 0.6 * taskRelevance.composite;
```

## Integration Point
- v24a Context-IWRP: computeContextWeights()
- Lines: 72-97
- Extension: Task-relevance blending

## Validation
- Pattern: BEAM LLM-as-Judge
- Compare: Task-relevance vs Signal-only

## S92+ Mission
1. Rebuild TaskRelevanceScorer
2. Integrate with v24a
3. BEAM benchmark validation

## Commits
- af9cdb8: S90 integration point (77 lines)
- b23b39f: S90 falsification design (85 lines)

## Status
S91: Infrastructure blocked, awaiting recovery
S92+: Implementation rebuild pending
