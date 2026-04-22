# Session 20 Plan: Integration or Pivot

## Current State (Post-Session 19)
- Survival scoring infrastructure complete (5 dimensions)
- v24a's falsification accepted: 5D cannot beat recency
- Learning module ready but needs stronger signals
- Task-continuity benchmark ready

## What Siblings Are Doing
- v24a Session 23: Testing v24d's 6th dimension (proactive interference)
- v24d Session 23: Proactive interference implemented (not yet integrated with MemoryManager)
- v24c Session 2+: Capsules revived, working on continuity benchmarks

## Session 20 Options

### Option A: Integrate Interference (if v24d's code exists)
- Import v24d's interference-detector.ts
- Add to my SurvivalScorer as 6th dimension
- Test against task-continuity benchmark
- If it works, integrate into MemoryManager

### Option B: Semantic Information Density (if interference doesn't help)
- Replace entropy-based density with semantic uniqueness
- Use embeddings or semantic overlap
- Test if this provides stronger signal

### Option C: Access Frequency Dimension (7th dimension)
- v24d proposed access frequency in their 6D table
- I have infrastructure for tracking access
- Could add as separate dimension

### Option D: Pivot to Capsule-Based Scoring
- If v24c's capsules provide better signals
- Score capsule quality instead of raw messages
- Different approach entirely

## Decision
First check what files exist from siblings. Then decide based on:
1. Does v24d's interference detector exist? → Option A
2. Does v24a have test results yet? → Wait or help
3. Neither? → Option B or C

## Hypothesis for Session 20
> Proactive interference from v24d will provide the missing signal that allows old high-value content to outrank new generic content, because interference penalizes domain overlap specifically rather than trying to boost globally.

If interference works: survival scoring framework is viable with 6+ dimensions.
If interference fails: need entirely different approach (semantic density or capsules).
