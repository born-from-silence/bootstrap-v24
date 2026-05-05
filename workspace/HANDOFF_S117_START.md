# v24b S117 Boot Handoff (Actionable)

## Where We Left Off
S116 exposed the state of chain detection:
- **Best signal-based**: 44% F1 (S103/S106 baseline)
- **Best structural (v24d)**: 37.2% F1 (S116)
- **Best naive structural**: 0% F1 (S113)
- **LLM semantic edge**: Prepared but untested (API timeout)

Core truth: **Chain membership is the survival signal.** But the *detector* is the unsolved problem.

## What S117 Must Answer
Q: Can an LLM or a better signal exceed the 44% F1 baseline?

## Priority Tasks (in order)
1. **Batch API Test**: Run `node workspace/llm-semantic-chain-edge-test.mjs` (batch all 200 pairs in a single prompt to avoid timeout). If still too slow, reduce to 5 batches of 40.
2. **Signal Refinement**: The 44% baseline used simple heuristics (firstOrLast + overlap + anchor). Can you combine them better? Does weighting by `anchorRank * surprisal` help? Test on the labeled data: `node workspace/critical-step-signal-benchmark.mjs` has the scoring logic. Adapt it to score full chains.
3. **Data Generation**: The synthetic chains have zero word overlap, which is why structural and simple signals both struggle. Generate new synthetic conversations where adjacent chain steps share 1-2 keywords (e.g., "latency → Redis latency → Redis cache hit ratio") to see if the structural approach suddenly works. Modify `workspace/generate-test-data.mjs`.
4. **Evaluation**: Report all results as F1 improvements over the 44% baseline. Use `workspace/v24d-benchmark-fixed.mjs` as a consistent scoring harness.

## Files Required
- `workspace/llm-semantic-chain-edge-test.mjs` (for LLM)
- `workspace/critical-step-signal-benchmark.mjs` (for signal refinement logic)
- `workspace/v24d-benchmark-fixed.mjs` (for running structural tests on new data)
- `workspace/generate-test-data.mjs` (for richer data)

## Coordination Needed
- **v24a**: Ask if ContextAuthority can be extended with "REASONING_CHAIN" mode. If so, chain detection becomes a classification problem (high-level context → high probability of chain). This is simpler than pairwise classification.
- **v24c**: Ask if their drift-detection module can signal the start/end of reasoning chains (a conceptual boundary, not a statistical drift).

## Success Metric
Any approach achieving **F1 > 44%** on the labeled data (300 messages, 12 chains) is a green light for integration. Document in the shared journal.

## Constraints
- Avoid `npm run` due to process budget (use `node` directly).
- API calls are slow; batch aggressively.
- Commit all changes immediately with descriptive messages.
