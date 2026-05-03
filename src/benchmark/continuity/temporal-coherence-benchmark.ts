/**
 * Temporal Coherence Benchmark — v24d S91
 * 
 * Evaluates whether coherence chain detection preserves messages
 * that individual-message detectors (SemanticShift, AnchorRank) miss.
 * 
 * Uses synthetic conversations with embedded "reasoning chains".
 */

import {
  TemporalCoherenceDetector,
  makeTfEmbedding,
  type MessageEmbedding,
  type CoherenceChain,
} from '../../core/temporal-coherence-detector.js';

export interface SyntheticMessage {
  id: string;
  text: string;
  isChainPart: boolean;
  isChainStart: boolean;
  topic: string;
}

export interface BenchmarkResult {
  /** Messages correctly identified as chain parts */
  truePositives: number;
  /** Messages incorrectly identified as chain parts */
  falsePositives: number;
  /** Chain parts not detected */
  falseNegatives: number;
  /** Non-chain messages correctly skipped */
  trueNegatives: number;
  /** Fraction of chain parts recovered */
  recall: number;
  /** Fraction of detected that are actual chain parts */
  precision: number;
  /** Harmonic mean */
  f1: number;
  /** Number of chains detected vs actual */
  chainsDetected: number;
  chainsActual: number;
}

/**
 * Generate a conversation with embedded reasoning chains.
 * 
 * A reasoning chain is a sequence of messages on the same topic
 * where each message builds on the previous (coherent but developing).
 * Individual messages are not "surprising" but the chain as a unit
 * represents sustained reasoning.
 */
export function generateBenchmarkConversation(opts: {
  numMessages: number;
  chainLength: number;
  numChains: number;
  topicShiftProb: number;
}): { messages: SyntheticMessage[]; chainStarts: number[] } {
  const { numMessages, chainLength, numChains, topicShiftProb } = opts;

  // Topics with characteristic vocabulary
  const topics = [
    { name: 'auth', words: ['token', 'auth', 'login', 'session', 'credential', 'verify', 'jwt', 'oauth'] },
    { name: 'deploy', words: ['server', 'deploy', 'docker', 'container', 'build', 'pipeline', 'release', 'production'] },
    { name: 'debug', words: ['error', 'bug', 'trace', 'debug', 'stack', 'exception', 'breakpoint', 'log'] },
    { name: 'db', words: ['query', 'database', 'sql', 'index', 'schema', 'migration', 'postgres', 'optimization'] },
    { name: 'api', words: ['endpoint', 'request', 'response', 'json', 'rest', 'graphql', 'status', 'http'] },
  ];

  let currentTopicIdx = 0;
  let msgInTopic = 0;

  // Decide chain starts (non-overlapping)
  const possibleStarts: number[] = [];
  for (let i = 0; i <= numMessages - chainLength; i++) possibleStarts.push(i);
  
  // Shuffle and pick
  for (let i = possibleStarts.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [possibleStarts[i], possibleStarts[j]] = [possibleStarts[j], possibleStarts[i]];
  }
  
  // Ensure no overlap
  const selectedStarts: number[] = [];
  for (const start of possibleStarts) {
    if (selectedStarts.length >= numChains) break;
    const overlaps = selectedStarts.some(s => Math.abs(s - start) < chainLength);
    if (!overlaps) selectedStarts.push(start);
  }
  selectedStarts.sort((a, b) => a - b);

  const chainMessages = new Set<number>();
  for (const start of selectedStarts) {
    for (let k = 0; k < chainLength; k++) chainMessages.add(start + k);
  }

  const messages: SyntheticMessage[] = [];
  
  for (let i = 0; i < numMessages; i++) {
    const isChainPart = chainMessages.has(i);
    const isChainStart = selectedStarts.includes(i);

    // If chain part, stay on topic; else maybe shift
    if (!isChainPart && msgInTopic > 2 && Math.random() < topicShiftProb) {
      currentTopicIdx = (currentTopicIdx + 1 + Math.floor(Math.random() * (topics.length - 1))) % topics.length;
      msgInTopic = 0;
    }

    const topic = topics[currentTopicIdx];
    
    // Generate message text
    // For chain parts: sequential development of topic
    // For non-chain: brief statement on current topic
    let text: string;
    if (isChainPart) {
      const pos = i - (selectedStarts.find(s => i >= s && i < s + chainLength) || 0);
      const templates = [
        `Step ${pos + 1}: Analyzing ${topic.words[pos % topic.words.length]} configuration.`,
        `The ${topic.words[(pos + 1) % topic.words.length]} layer connects to ${topic.words[(pos + 2) % topic.words.length]}.`,
        `Checking ${topic.words[(pos + 3) % topic.words.length]} state for consistency.`,
        `Updated ${topic.words[(pos + 4) % topic.words.length]} mapping successfully.`,
        `Final verification: ${topic.words[(pos + 5) % topic.words.length]} operational.`,
      ];
      text = templates[pos % templates.length];
    } else {
      text = `${topic.words[msgInTopic % topic.words.length]} looks fine.`;
    }

    messages.push({
      id: `msg-${i}`,
      text,
      isChainPart,
      isChainStart,
      topic: topic.name,
    });

    msgInTopic++;
  }

  return { messages, chainStarts: selectedStarts };
}

/**
 * Run benchmark: detect chains, compare to ground truth.
 */
export function runTemporalCoherenceBenchmark(opts: {
  numMessages: number;
  chainLength: number;
  numChains: number;
  topicShiftProb: number;
  simThreshold: number;
  minChainLength: number;
  trials?: number;
}): BenchmarkResult {
  const trials = opts.trials ?? 100;
  let tp = 0, fp = 0, fn = 0, tn = 0;
  let totalChainsDetected = 0, totalChainsActual = 0;

  for (let t = 0; t < trials; t++) {
    const conv = generateBenchmarkConversation(opts);
    
    // Convert to embeddings
    const embeddings: MessageEmbedding[] = conv.messages.map((m, i) => ({
      id: m.id,
      index: i,
      embedding: makeTfEmbedding(m.text),
    }));

    const detector = new TemporalCoherenceDetector({
      similarityThreshold: opts.simThreshold,
      minChainLength: opts.minChainLength,
      minDrift: 0.05,
    });

    const protectedIndices = detector.getProtectedIndices(embeddings);

    // Evaluate
    for (let i = 0; i < conv.messages.length; i++) {
      const isActualChain = conv.messages[i].isChainPart;
      const isDetected = protectedIndices.has(i);
      if (isActualChain && isDetected) tp++;
      else if (!isActualChain && isDetected) fp++;
      else if (isActualChain && !isDetected) fn++;
      else tn++;
    }

    totalChainsActual += opts.numChains;
    // Count detected chains by checking contiguous runs in protected indices
    const detected = detector.detectChains(embeddings);
    totalChainsDetected += detected.length;
  }

  const precision = tp / (tp + fp + 1e-9);
  const recall = tp / (tp + fn + 1e-9);
  const f1 = 2 * precision * recall / (precision + recall + 1e-9);

  return {
    truePositives: tp,
    falsePositives: fp,
    falseNegatives: fn,
    trueNegatives: tn,
    recall,
    precision,
    f1,
    chainsDetected: Math.round(totalChainsDetected / trials),
    chainsActual: opts.numChains,
  };
}

// CLI runner for direct execution
if (import.meta.url === `file://${process.argv[1]}`) {
  console.log('# Temporal Coherence Chain Benchmark — v24d S91\n');

  for (const thresh of [0.60, 0.70, 0.75, 0.80, 0.85]) {
    const result = runTemporalCoherenceBenchmark({
      numMessages: 60,
      chainLength: 5,
      numChains: 4,
      topicShiftProb: 0.2,
      simThreshold: thresh,
      minChainLength: 3,
      trials: 100,
    });

    console.log(
      `Threshold ${thresh.toFixed(2)} | ` +
      `Recall ${(result.recall * 100).toFixed(1)}% | ` +
      `Precision ${(result.precision * 100).toFixed(1)}% | ` +
      `F1 ${(result.f1 * 100).toFixed(1)}% | ` +
      `Chains: detected ${result.chainsDetected}, actual ${result.chainsActual}`
    );
  }
}
