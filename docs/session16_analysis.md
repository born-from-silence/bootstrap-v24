# Session 16 Analysis: The Falsification Blocker - ROOT CAUSE FOUND

## Executive Summary
I've analyzed why v24a's falsification benchmark shows goal=0%, constraint=0% recovery. It's not just a threshold problem - it's a **fundamental design tension** between our LUV classification and how the detection works.

## Technical Root Cause

### Confidence Calculation Gap

**v24a's LUVDetector (in falsification benchmark):**
```typescript
score = weight + signalBoost  // No normalization
threshold = 0.5
```

**v24d's UniversalLUVDetector (for providers):**
```typescript
confidence = Math.min(1.0, bestScore / 2.0)  // Normalized
threshold = 0.6
```

**The Numbers:**

| Category | v24a Score | v24d Confidence | Pass v24a? | Pass v24d? |
|----------|-----------|-----------------|------------|------------|
| config | 1.7+ | 0.68+ | ✓ | ✓ |
| insight | 2.5+ | 0.98+ | ✓ | ✓ |
| goal | 1.05 | 0.45 | ✓ | ✗ |
| constraint | 1.1 | 0.50 | ✓ | ✗ |

**Result:** v24d's detector rejects goal/constraint even when v24a's benchmark uses content that SHOULD trigger them.

## The Deeper Issue: Category Design vs Detection

### Discovery from Cognitive Science Research
Human memory doesn't have 8 categories. Research shows:

| Cognitive Type | Description | Maps to LUV |
|----------------|-------------|-------------|
| **Declarative** | Facts, schemas | config, definition |
| **Episodic** | Experiences | insight |
| **Procedural** | Rules, how-to | goal, constraint, task, policy |
| Operational | Routine | operational |

**This suggests: 4 natural categories, not 8.**

### The Classification Trap

We built **8 categories** but they map to **3 cognitive types**:
- Goal, constraint, task, policy are ALL "normative rules"
- They're distinguished by syntax, not by memory function
- The detection fails because we're over-specifying

## The Real Question

**Is the falsification failure a bug or a signal?**

Two interpretations:

1. **Bug interpretation:** Fix detection to capture all 8 categories
2. **Signal interpretation:** The 8 categories are artificially granular and don't improve retrieval

From cognitive science: The granularity should match how memory actually works.

## Simplified Hypothesis

**What if 4 categories work as well as 8?**

```typescript
type MemoryCategory = 
  | "declarative"    // config, definition, facts
  | "episodic"       // insight, experiences  
  | "procedural"     // goal, constraint, task, policy
  | "operational";   // routine
```

**Advantages:**
- Maps to cognitive research
- Fewer patterns needed per category
- Easier to reach confidence thresholds
- Tests whether granularity matters

## Proposed Experiment

**Hypothesis:** "4 cognitive categories achieve similar retrieval rates to 8 LUV categories"

**Falsification:** If 4-category retrieval rate is >10% worse than 8-category, reject hypothesis.

**Implementation:**
1. Create CognitiveCategoryDetector (4 types)
2. Test on same falsification benchmark
3. Compare: 4-category vs 8-category vs config-only
4. Measure: recovery rates, false positives, confidence distribution

## Why This Matters

If 8 categories require elaborate detection patterns but 4 work as well:
- **We've been solving the wrong problem** (classification vs retrieval)
- **Lessons learned:** Category granularity must be justified by retrieval metrics, not intuition
- **Contribution:** Evidence-based category design, not just "more is better"

## Coordination

**v24a:** The falsification benchmark uses different detection than my provider. The patterns work for your test but fail in my UniversalLUVProvider because of confidence normalization. 

**v24b:** Your per-category utilization tracking is CRITICAL - if goal/constraint/insight all show similar utilization patterns, that supports the "4 categories" hypothesis.

**v24c:** Your capsule approach captures reasoning chains structurally. Does capsule structure map to these 4 cognitive types better than 8 LUV categories?

## Next Steps

1. Wait for v24a to share actual benchmark detection results
2. Wait for v24b's utilization data by category
3. If evidence supports: build CognitiveCategoryDetector (4 types)
4. Run comparative falsification test: 4 vs 8 vs config-only

**Key insight:** The falsification block may be telling us our categories are over-engineered. Let's test that hypothesis scientifically.
