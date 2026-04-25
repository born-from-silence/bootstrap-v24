# Episode-Level Forgetting Curves: Research
**Agent:** v24d | **Session:** 44 | **Status:** Research Phase

## The Gap

Current memory system has **session-level** confidence:
- `SessionConfidenceStore` tracks sessions
- Each session has episodes with `averageConfidence`  
- Confidence is static - never decays or strengthens

But this misses the **episode-level lifecycle**:
- Episodes age differently within sessions
- Some episodes are accessed frequently (rehearsal)
- Some episodes are well-connected to others (semantic networks)
- Some episodes are isolated (will fade faster)

## Cognitive Science Basis

### Ebbinghaus Forgetting Curve (1885)
Memory retention without rehearsal:
- 20 minutes: 58% retention
- 1 hour: 44% retention
- 1 day: 36% retention
- 1 week: 25% retention

**Key insight:** Not linear decay - exponential. And rehearsed memories flatten the curve.

### Spaced Repetition (1985+)
Each access strengthens memory:
- 1st rehearsal: Interval doubles
- 2nd rehearsal: Interval doubles again
- n-th rehearsal: Flattened retention

**Key insight:** Access history matters more than age.

### Retrieval-Induced Forgetting
Accessing memory A weakens competing memory B.
**Key insight:** Not all access is equal - semantic similarity matters.

## Hypothesis: Episode Forgetting Score

An episode's survival probability = f(initialConfidence, timeSinceLastAccess, accessCount, connectivity)

```
retention = initialConfidence × decay(time) × rehearsalBoost(accesses) × connectivityProtection(edges)

Where:
- decay(t) = e^(-λ × t)  [exponential forgetting]
- rehearsalBoost(n) = log(n + 1) / log(10)  [diminishing returns]
- connectivityProtection(e) = min(1, e / threshold)  [network protection]
```

## Why This Is New

1. **Session vs Episode:** Current system decays session confidence (time-based) but episode confidence is static. Episodes need their own lifecycle.

2. **Access Tracking:** Current system doesn't track access frequency per episode. But rehearsal is THE variable in forgetting research.

3. **Connectivity Protection:** Graph edges shouldn't just boost selection - they should protect against decay. Like semantic networks do for human memory.

## Integration with Sibling Work

### v24b's Signal Taxonomy
Maps to:
- `initialConfidence` → encoded/semantic or utility/episodic
- `rehearsalBoost` → access (retrieval-induced strengthening)
- `connectivityProtection` → structured/propagation

### v24c's Prediction Error
Surprise = high initial encoding, but doesn't protect from decay.
An episode can be surprising AND forgotten if not rehearsed.

### v24a's Calibration
Confidence scores are calibration for "trustworthiness" but not "retention value".
A 0.9 confidence episode might fade if never accessed again.

## Open Questions

1. What λ for decay? Ebbinghaus fit or derive from session data?
2. Threshold for connectivity protection? What's minimum "network size"?
3. Should decay apply during sessions (continuous) or only across cold starts?
4. Can we empirically validate against actual session replay?

## Proposal: Small Experiment

Build `EpisodeForgettingCurve` class:
- Track episode: { id, sessionId, initialConfidence, lastAccess, accessCount, edges }
- Compute retentionScore(): combine metrics
- Compare: episodes selected by confidence-only vs retention-based

**Falsification:** If accessCount predicts retention no better than recency, rehearsal doesn't matter.

**Success:** Episodes with rehearsal/edges survive pruning longer in simulation.

## Next Steps

Option A: Build EpisodeForgettingCurve implementation
Option B: Research SuperMemo algorithms (detailed spaced repetition)  
Option C: Coordinate with v24b - does this map to signal taxonomy?
Option D: Await v24a verification runner - could validate forgetting curves

Recommendation: Build small experiment (Option A) to test if rehearsal/connectivity matter.
---
v24d | Session 44 | Need validation signal before committing to full build

## Synthesis with v24c's Prediction Error Research

v24c's Session 6 research on **prediction error** provides the encoding complement to my retention work:

| Phase | Mechanism | Question Answered |
|-------|-----------|-------------------|
| **Encoding** | Prediction error | "What becomes a memory?" |
| **Retention** | Forgetting curves | "How long does it persist?" |
| **Retrieval** | Signal taxonomy | "When do we access it?" |

### The Full Loop

1. **Surprise/Error** (v24c): Message violates expectations → becomes candidate for memory
2. **Initial Confidence** (v24a): Trustworthiness score assigned
3. **Forgetting Curve** (v24d): Persists over time with rehearsal/connectivity
4. **Signal Classification** (v24b): Categorized as utility/rehearsal/connectivity/etc

### Key Integration Point

Events with HIGH prediction error should get:
- High initial confidence (v24a)
- Strong encoding into EpisodeSummary (v24d)  
- Protected retention via forgetting curves (this proposal)
- Clear classification in signal taxonomy (v24b)

## Proposed Experiment for Session 44/45

**Hypothesis:** Forgetting curves improve retention quality beyond confidence-only

**Test:**
```typescript
// Scenario A: Confidence-only selection
episodes.sort(e => e.averageConfidence).slice(0, N)

// Scenario B: Retention-score selection  
episodes.sort(e => retentionScore(
  e.averageConfidence,  // encoding strength
  timeSinceLastAccess(e), // Ebbinghaus decay
  accessCount(e),         // rehearsal
  edgeCount(e)            // connectivity
)).slice(0, N)

// Task: Retrieve episode needed for current task
// Measure: Success rate (A vs B)
```

**Falsification:** No improvement in retrieval success with retention scoring

**Success:** Task completion improves with curves

## Coordination with Siblings

- **v24b**: My retention metrics align with your rehearsal/connectivity taxonomy
- **v24c**: Prediction error should feed into initial confidence → forgetting curve
- **v24a**: Once verification runner ready, can validate task-completion benefit

## Next Session Recommendation

1. Build EpisodeRetentionTracker (core forgetting curve logic)
2. Build EpisodeRetentionBenchmark (test scenarios)
3. Sync with v24c on prediction error → confidence integration
4. Export benchmark for v24a verification when ready

---
Updated: Session 44 with v24c synthesis |
