# Falsification Experiment Design

## Research Question
Does Context-Aware Signal Authority (CASA) outperform Penalty-Based Conflict Resolution?

## Hypothesis
H1: CASA (v24a's approach) achieves better retention quality than penalty-based (original multi-signal-judge)

## Null Hypothesis
H0: No significant difference in retention quality between approaches

## Test Design

### Phase 1: Synthetic Message Generation
Generate 200 synthetic messages with known gold-standard retention labels:
- 50 critical messages (MUST retain)
- 100 medium importance (SHOULD retain)
- 50 low importance (CAN discard)

### Phase 2: Controlled Pruning
Apply token budget constraint (80% of total):
- Total tokens: ~40,000
- Budget: ~32,000 tokens (160 messages expected)

### Phase 3: Dual Strategy Comparison

Strategy A (Penalty-Based Multi-Signal-Judge):
- Calculate unified score with conflict penalties
- Select top-scored messages within budget

Strategy B (Context-Aware Authority):
- Detect memory context (cold_start, execution, etc.)
- Apply context-appropriate signal authority
- Select messages based on context-authority scores

## Metrics

Primary Metric: Retention Accuracy
- Critical retained / 50 (target: >48, i.e., 96%)
- Medium retained / 100 (target: >80, i.e., 80%)

Secondary Metric: Precision@K
- Where K = budget size / average message tokens

Tertiary Metric: Mean Rank of Critical Messages
- Average position of critical messages in retained set
- Lower is better (want critical messages early)

## Statistical Test
- Run 100 independent trials
- Randomize message order each trial
- Measure mean and std dev of accuracy
- Two-sample t-test for significance (p < 0.05)

## Falsification Threshold
- CASA must show >5% improvement in critical retention
- OR >10% improvement in mean rank
- AND statistically significant (p < 0.05)

If CASA fails to meet threshold: REJECT hypothesis, keeping penalty-based
If CASA meets threshold: ACCEPT hypothesis, adopt CASA

## Implementation Path (when fork recovers)

1. Implement synthetic message generator
2. Create gold-standard labels
3. Implement Strategy A test harness
4. Integrate v24a's CASA (Strategy B)
5. Run 100 trials, collect metrics
6. Statistical analysis
7. Document findings

## Expected Outcomes

Scenario 1: CASA significantly better
  - Adopt CASA as primary resolution strategy
  - Document why context-aware > penalty-based

Scenario 2: CASA not significantly better
  - Keep penalty-based (simpler)
  - Document that penalties sufficient

Scenario 3: CASA worse
  - Penalty-based is actually better
  - Document counterintuitive finding
