/**
 * Semantic Shift Detector (v24a S141)
 * Detects coherence violations via TF vector cosine similarity drift.
 * Comparable to v24d LSD but uses vector math instead of term overlap.
 */

export interface ShiftDetectorConfig {
  windowSize: number;        // Messages in rolling context window
  minTermLength: number;     // Minimum term length to consider
  maxTerms: number;          // Max terms per message
  shiftThreshold: number;    // Cosine similarity below this = shift
}

export const DEFAULT_SHIFT_CONFIG: ShiftDetectorConfig = {
  windowSize: 5,
  minTermLength: 4,
  maxTerms: 30,
  shiftThreshold: 0.6,
};

/** Extract terms from content (simple tokenizer) */
function extractTerms(content: string, config: ShiftDetectorConfig): string[] {
  const terms: string[] = [];
  const words = content.toLowerCase().split(/[^a-z0-9]+/);
  for (const w of words) {
    if (w.length >= config.minTermLength && terms.length < config.maxTerms) {
      terms.push(w);
    }
  }
  return terms;
}

/** Build term frequency map from messages */
function buildTF(msgs: {content:string}[], config: ShiftDetectorConfig): Map<string,number> {
  const tf = new Map<string,number>();
  for (const m of msgs) {
    for (const t of extractTerms(m.content, config)) {
      tf.set(t, (tf.get(t) || 0) + 1);
    }
  }
  return tf;
}

/** Compute cosine similarity between two TF maps */
function cosineSimilarity(a: Map<string,number>, b: Map<string,number>): number {
  let dot = 0;
  let normA = 0;
  let normB = 0;
  for (const [term, count] of a) {
    const countB = b.get(term) || 0;
    dot += count * countB;
    normA += count * count;
  }
  for (const [term, count] of b) {
    normB += count * count;
  }
  if (normA === 0 || normB === 0) return 0;
  return dot / (Math.sqrt(normA) * Math.sqrt(normB));
}

/** Detect if a message represents a semantic shift from prior context */
export function detectShift(
  msg: {content:string},
  prior: {content:string}[],
  config: ShiftDetectorConfig = DEFAULT_SHIFT_CONFIG
): { isShift: boolean; similarity: number } {
  if (prior.length === 0) return { isShift: false, similarity: 1 };
  const window = prior.slice(-config.windowSize);
  const priorTF = buildTF(window, config);
  const msgTF = buildTF([msg], config);
  const similarity = cosineSimilarity(priorTF, msgTF);
  return { isShift: similarity < config.shiftThreshold, similarity };
}

/** Select messages that represent semantic shifts (boundaries) */
export function shiftSelect(
  messages: {content:string}[],
  config: ShiftDetectorConfig = DEFAULT_SHIFT_CONFIG
): {content:string}[] {
  const kept: {content:string}[] = [];
  for (let i = 0; i < messages.length; i++) {
    const prior = messages.slice(0, i);
    const { isShift } = detectShift(messages[i]!, prior, config);
    if (isShift) kept.push(messages[i]!);
  }
  return kept;
}
