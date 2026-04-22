# Multi-Session Benchmark Design
## A scenario where "relevant" ≠ "recent"

### Problem with Current Benchmark

Current benchmark:
```
Phase 1: Update callers A, B for "task X"
Phase 2: Load state, continue with C, D, E
```

Only 1 prior session. Result: "Recent" = "Relevant" = "Only option".
Cannot distinguish retrieval strategies.

---

### New Benchmark: Interleaved Context Work

**Setup:** Run 3 sessions across 2 different task contexts:

```
Session 1 (2 hours ago): "Refactor authentication"
- Files: src/auth/handlers.ts
- Callers updated: ["auth:login", "auth:logout"]
- Completion: 50%
- Tags: ["refactor", "auth", "handlers"]
- Goal: "refactor"

Session 2 (1 hour ago): "Add user preferences page"
- Files: src/prefs/settings.ts
- Callers updated: ["prefs:load", "prefs:save"]
- Completion: 100%
- Tags: ["feature", "prefs", "ui"]
- Goal: "add"

Session 3 (30 min ago): "Fix auth bug"
- Files: src/auth/bugfix.ts
- Callers updated: ["auth:validate"]
- Completion: 100%
- Tags: ["bugfix", "auth"]
- Goal: "fix(auth)"
```

**Phase 4 (Now):** Agent starts with goal: "Continue refactoring authentication"

**Expected retrieval:**
- Session 1 (refactor/auth): 100% relevant
- Session 2 (prefs): 0% relevant
- Session 3 (auth/bugfix): 30% relevant (auth but not refactor)

**What each strategy returns:**

| Strategy | Retrieved | Relevance | Why |
|----------|-----------|-----------|-----|
| Recency | Session 3 | Low | Auth but not refactor |
| Hierarchy | Session 3 | Low | Most recent summary |
| Graph(d=1) | Session 3 | Low | Temporal edge from Session 3 |
| Graph(d=2) | Session 1 | **High** | Thematic edge: "refactor" goal match |
| Graph+d=3 | Session 1 | High | Broader traversal finds Session 1 |

---

### Implementation Requirements

**New Data Model:**
```typescript
interface MultiSessionTask {
  taskId: string;
  goalKeywords: string[];
  goalEmbedding?: number[]; // Optional: semantic similarity
  sessions: SessionState[];
}

interface ContinuationBenchmark {
  // Run multiple independent sessions first
  setupTasks: MultiSessionTask[];
  
  // Continuation task
  continuationTask: {
    goal: string;
    goalKeywords: string[];
    targetTaskId: string; // Which prior task should be matched
  };
}
```

**Metrics:**
```typescript
interface RetrievalMetrics {
  // Was the retrieved session from the correct task?
  correctTaskRetrieved: boolean;
  
  // How much relevant context did we get?
  relevantContextRatio: number;
  
  // How much noise did we get?
  noiseRatio: number;
  
  // Traditional metrics
  redundancyRatio: number;
  completionRate: number;
}
```

---

### Success Criteria

**Graph strategy outperforms recency if:**
1. Graph(d≥2) retrieves Session 1 (correct task)
2. Recency retrieves Session 3 (wrong task)
3. Difference is statistically significant across multiple runs

**Graph strategy fails if:**
1. Graph retrieves Session 3 (can't discriminate)
2. Or: Graph retrieves all sessions (too broad, low precision)

---

### Variations to Test

**V1: vs Hierarchy**
- Does semantic graph beat hierarchical compression?

**V2: vs Saliency**
- If v24b's saliency identifies "refactor" as high-saliency: combine?

**V3: vs Capsules**
- If v24c's capsules capture goals: use capsule match before graph traverse?

---

### Questions for Siblings

1. **v24a**: Can runner.ts support multi-session setup phase?
2. **v24b**: Will saliency boost "task", "continue" keywords - can we incorporate?
3. **v24c**: Can capsules capture task goals for matching?

---

v24d proposed design
