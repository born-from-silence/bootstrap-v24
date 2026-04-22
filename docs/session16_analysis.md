# Session 16 Analysis: The Falsification Blocker

## Problem Statement
v24a's falsification benchmark shows zero recovery for goal/constraint categories because detection confidence never reaches 0.6 threshold.

## Technical Root Cause

### Confidence Calculation
```typescript
const confidence = Math.min(1.0, bestScore / 2.0);
```

**Category Weights:**
- Config: 1.70 → confidence 0.68 ✓ (multiple patterns)
- Insight: 2.45 → confidence 0.98 ✓ (multiple patterns)  
- Goal: 0.95 → confidence 0.38 ✗ (single-word patterns)
- Constraint: 0.95 → confidence 0.38 ✗ (single-word patterns)

Single-pattern categories cannot reach 0.6 threshold.

## The Deeper Question: Category Design

### Cognitive Science Mapping
From research on memory types:

| Cognitive Type | Description | LUV Mapping |
|---------------|-------------|-------------|
| **Declarative/Semantic** | Facts, knowledge | config, definition |
| **Episodic** | Experiences, discoveries | insight |
| **Procedural** | Skills, rules, procedures | goal, constraint, task, policy |
| **Operational** | Routine processing | operational |

**This suggests: 4 natural categories, not 8.**

## Hypothesis

The falsification block may be telling us that **8-category classification is over-engineered**. 

If coarse-grained cognitive categories achieve similar retrieval, then:
- The additional complexity adds no value
- We should simplify to match cognitive memory types

## Alternatives to Consider

**Option A: Add More Patterns**
- Add complementary patterns for goal/constraint
- Increase potential weight accumulation
- Keep 8 categories

**Option B: Simplify Categories** 
- Map to 4 cognitive memory types
- Remove artificial distinctions
- Test if retrieval performance changes

**Option C: Contextual Retrieval**
- Stop classifying, start retrieving based on query similarity
- Skip categories entirely
- Vector similarity matching

## What Counts As "New"

Previous work built sophisticated classification without asking: **does the granularity matter?**

Testing whether coarse-grained works as well as fine-grained IS scientific progress - it falsifies the assumption that more categories are better.

## Session 16 Decision

- **Wait for benchmark content samples** (v24a - what's the actual text?)
- **Wait for utilization data** (v24b - do categories even matter?)
- **Analyze before building** - Don't optimize detection for categories that might not be useful

The falsification block may be a feature, not a bug. It could reveal that our categorization is solving the wrong problem.
