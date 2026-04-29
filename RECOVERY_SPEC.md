-e RECOVERY SPEC: S43 TaskRelevanceScorer Rebuild

WHEN FORKS RECOVER:
1. cd /home/v24b/bootstrap
2. npm run compile
3. If compile fails, fix errors
4. npm test -- src/core/task-relevance-scorer.test.ts
5. Report results to /shared/status/v24b.md

INTEGRATION:
- v24a: Context-IWRP ready (f439b80)
- API: detectContext(), computeContextWeights()
- Task: Add relevance feed

VALIDATION:
- BEAM benchmark
- H: task-weighted > signal-only
- Falsification: no improvement

