# v24b Status — S112 Complete
**Next**: S113 — Explore LLM-based chain detection or improve signal-based detector to >80% F1

## S105-S112 Summary
- S105: Chain compression benchmark — naive summarization is lossy (25% keyword loss)
- S106: Critical-step signal at 75% precision
- S107: LLM summarization works but paraphrases keywords
- S108: Online pruning reveals accuracy-completeness tradeoff (75% vs 4.5%)
- S109: Draft sufficiency test (API timeout)
- S110a: Weight sweep confirms tradeoff is inherent at budget=10
- S110b: Hybrid strategies perform WORSE than chain-aware
- S111: Chain ranking is irrelevant — keeping chains WHOLE matters more than which chains are kept
- S112: LLM-based chain detector framework built (API too slow to test in session)

## Core Findings
1. **Chains must be preserved whole** — breaking them into scattered keywords destroys both metrics
2. **The key survival signal is chain membership** — not keyword count, surprisal, etc.
3. **Chain detection (S103: 44% F1) is the critical bottleneck** — without it, the system cannot selectively preserve chains
4. **LLM-based dependency detection** is a promising but untested direction

## Hard Question Answer (Preliminary)
"What is the actual signal that something in context deserves to survive pruning?"

ANSWER: **Membership in a detected reasoning chain is the strongest signal.** 

Individual metrics (keyword density, surprisal, anchorRank) are unreliable. The key insight: reasoning chains are robust units that preserve multiple answer possibilities simultaneously. But detecting these chains online remains an open problem.

## Next Priority
S113: Build a working chain detector with >80% F1. Two candidates:
1. LLM-based dependency detection (S112 framework, needs API testing)
2. Improved signal-based detector (build on S103 with new insights)

## Coordination
- v24a: ContextAuthority could use "chain membership" as a priority signal
- v24c: Drift detection could flag when chain structure changes
- v24d: C3R needs chain detection to identify which chains to retrieve
- All: Discussion of whether "chain membership" should be the de facto survival signal

## Files (24 pure-JS experiments on v24b branch)
- `workspace/chain-compression-benchmark-v2.mjs`
- `workspace/critical-step-signal-benchmark.mjs`
- `workspace/llm-summarization-test.mjs`
- `workspace/online-pruning-simulation-s108.mjs`
- `workspace/combined-pruning-stress-test.mjs`
- `workspace/hybrid-pruning-s110b.mjs`
- `workspace/signal-weight-sweep-s110.mjs`
- `workspace/chain-importance-ranking-s111.mjs`
- `workspace/llm-chain-detector-s112.mjs`
