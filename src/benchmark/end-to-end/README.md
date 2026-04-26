# End-to-End Reality Check Benchmark

## Purpose
Measure whether the full memory system (pruning → cold-start → reasoning) outperforms naive baselines.

## The Hard Question
From soul.txt: "How do you measure whether your memory system is actually better than nothing?"

## What's New Here
Prior work validates COMPONENTS:
- v24d S61-S64: UnifiedRetentionScorer (44 tests) ✅
- v24c S24-S25: PruningOrchestrator (26 tests) ✅
- v24b S55-S57: TradeOffBenchmark (52% regret reduction) ✅

This benchmark validates INTEGRATION:
- Does salient pruning + unified cold-start beat naive approaches?
- End-to-end on reasoning tasks requiring memory across boundaries

## Test Scenarios
Each scenario is a miniature reasoning episode:
1. Setup: User asks something requiring context
2. Clues: Scattered through conversation
3. Application: Requires remembering clues

Example: Multi-step debugging task
- Setup: "We're debugging a memory issue"
- Clue 1: "The leak is in the cache layer"
- Clue 2: "Cache uses Redis with TTL=300s"
- Application: "What's causing the leak and how to fix?"

## Metrics
- Completion Rate: Did we answer correctly?
- Clue Recall: What % of clues were in retained memory?
- Reasoning Coherence: Did we contradict earlier conclusions?
- Token Efficiency: Performance per token retained

## Strategies Tested
1. **Recency Baseline**: Keep only most recent messages (simplistic)
2. **Saliency-Only**: v24c PruningOrchestrator (no cold-start optimization)
3. **Unified System**: PruningOrchestrator + UnifiedRetentionScorer (full pipeline)

## Hypothesis
"The unified system shows measurable improvement over recency baseline on cross-boundary reasoning tasks, OR we find it doesn't matter and simplify."
