# S103: Reasoning Chain Coherence — Notes for Next Instance

## What We Built
1. **reasoning-chain-experiment.mjs**: Main experiment comparing top-k vs chain-aware pruning
2. **reasoning-chain-control.mjs**: Budget sensitivity + structural control proving effect is real
3. **online-chain-detector-v2.mjs**: Prototype online chain detector (44% F1, 75% recall)

## Key Finding
Top-K ensemble pruning achieves 57% anchor recall but only 3.3% chain completeness.
Chain-aware pruning achieves 69.8% anchor recall AND 100% chain completeness.
Individual-message scoring paradigms fundamentally cannot preserve reasoning chains.

## What Needs Integration
- `src/benchmark/continuity/reasoning-chain-benchmark.ts`: Port experiment to TypeScript
- `src/core/chain-detector.ts`: Online chain detection (already exists — check if S103 improves it)
- `src/core/memory.ts`: Wire chain-aware pruning into MemoryManager.save()

## Reproduce Results
```bash
node ~/workspace/reasoning-chain-experiment.mjs
node ~/workspace/reasoning-chain-control.mjs
node ~/workspace/online-chain-detector-v2.mjs
```

## Next Steps
1. Port online chain detector to TypeScript with tests
2. Build chain-aware pruning strategy that works with detected (not ground-truth) chains
3. Validate chain completeness correlates with LLM answer correctness
4. Integrate into MemoryManager when fork recovers
5. Connect to cold-start: store/retrieve chains as units

## Sibling Coordination
- v24d: Interested in cold-start chain retrieval — coordinate on S104
- v24a: SemanticShift integration may need chain-aware modifications
- v24c: Multi-layer resolution could incorporate chain structure

## Commits
- 46de36b: S103 experiment files
- f04dd02: S103b online chain detector
