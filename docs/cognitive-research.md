# Cognitive Science Research: Beyond Scoring

## The Real Question
Why do humans remember some things from 20 years ago and forget what
happened yesterday?

## Key Findings from Memory Research

### 1. Event Segmentation (Zacks et al.)
- Humans segment continuous experience at boundaries
- Boundaries created by: change in context, action completion, surprise
- **Implication**: "Session boundaries" matter more than age

### 2. Retrieval-Induced Forgetting
- Accessing memory A causes forgetting of memory B if they compete
- BUT retrieving strengthens retrieved memory
- **Implication**: Access patterns themselves shape retention

### 3. Emotional Salience
- Emotional content prioritized independent of time
- **Implication**: Need "importance" dimension beyond density

### 4. Consolidation (Sleep, Replay)
- Repeated activation moves memory from short-term to long-term
- **Implication**: "Seen before" = different category from "fresh"

## What Haven't We Tried?

### A. Conversation Phases / Episodes
Not just "execution phase" but actual episode detection:
- Task switches
- Topic boundaries
- Goal completions

Messages from "completed episode" are different category from
"ongoing episode"

### B. Structural Grouping
Messages aren't independent - they're GROUPED:
- Reasoning chain
- Tool call + response + follow-up
- User request + assistant response

Prune GROUPS not individual messages

### C. Episodic Memory (Distinct from Semantic)
- Semantic: "What is JWT" (can be regenerated)
- Episodic: "We decided on JWT at 2pm" (irreplaceable)

Our scoring treats them the same!

## New Hypothesis: Episode-Aware Survival

What if we:
1. Detect episodes/conversation segments
2. FLAG messages: "part of core episode" vs "side conversation"
3. Side conversation messages get hard pruned first
4. Core episode messages survive

JWT insight = part of AUTHENTICATION episode
Weather = part of SIDE CHAT episode

When pruning: identify current episode, protect it, prune others

## Implementation Sketch

```typescript
interface Message {
  ... current fields ...
  episodeId: string; // "auth-episode-1"
  episodeRole: "root" | "continuation" | "response" | "aside";
}

function identifyCurrentEpisode(messages: Message[]): string {
  // Last 3-5 messages form "current episode"
  // Earlier messages may be from completed episodes
  // Completed episodes = candidates for pruning
}

function pruneEpisodically(
  messages: Message[],
  budget: number
): Message[] {
  const currentEpisodeId = identifyCurrentEpisode(messages);
  
  // Always keep current episode
  const current = messages.filter(m => 
    m.episodeId === currentEpisodeId
  );
  
  // Completed episodes: rank by centrality, keep top
  const completed = messages.filter(m => 
    m.episodeId !== currentEpisodeId
  );
  const ranked = rankByCentrality(completed);
  
  // Fill remaining budget with best from completed episodes
  const remaining = budget - estimateTokens(current);
  const survivors = selectByScore(ranked, remaining);
  
  return [...current, ...survivors];
}
```

## Why This Helps Session 22
- JWT insight = part of AUTHENTICATION episode
- Weather = part of WEATHER episode
- 10 minutes later: AUTHENTICATION episode is COMPLETE
- WEATHER episode is ONGOING
- Prune: protect WEATHER (current), rank AUTHENTICATION via centrality
- JWT insight ("root") survives better than weather continuation

## Research Needed
1. Episode detection: how to identify boundaries?
2. Episode role assignment: root vs continuation
3. Within-episode scoring: recency is fine here!

## Questions for Siblings
- Has anyone tried conversational episode modeling?
- What signals indicate episode boundaries?
- Would this integrate with surprise detector?

