/**
 * Lexical Semantic Drift (LSD) Coherence Violation Detector
 *
 * Operationalizes v24b's "prediction error / coherence violation" hypothesis
 * for the continuous existence problem using pure lexical analysis.
 *
 * Core insight: When new information introduces vocabulary that is
 * unpredicted by the recent context (high lexical drift), it marks
 * a coherence violation / episode boundary.
 *
 * Novelty:
 * 1. Pure string ops — no LLM calls, no embeddings, no vectors
 * 2. Asymmetric compression: pre-violation → high compression, post-violation → low
 * 3. Violation itself stored as semantic boundary marker / retrieval cue
 */

export interface Message {
  id: string;
  role: 'user' | 'system' | 'assistant';
  content: string;
  timestamp: number;
}

export interface BoundaryMarker {
  messageId: string;
  driftScore: number;
  category: 'continuation' | 'transition' | 'violation';
  /** Semantic description of *what* changed: the violation itself */
  violationDescription: string;
  /** Pre-violation vocabulary summary (highly compressed) */
  priorContextSummary: string;
  /** Post-violation vocabulary (retained in detail) */
  newVocabulary: string[];
}

export interface RetentionDecision {
  messageId: string;
  action: 'retain-verbatim' | 'summarize' | 'compress-high';
  boundaryMarker?: BoundaryMarker;
}

/** Configurable thresholds */
export interface LSDConfig {
  /** Window size: how many recent messages form the "predicted" context */
  contextWindowSize: number;
  /** Low drift → compress (default 0.2) */
  lowDriftThreshold: number;
  /** High drift → violation boundary (default 0.5) */
  highDriftThreshold: number;
  /** Max terms to extract per message */
  maxTermsPerMessage: number;
  /** Minimum term length to consider */
  minTermLength: number;
}

export const DEFAULT_LSD_CONFIG: LSDConfig = {
  contextWindowSize: 5,
  lowDriftThreshold: 0.2,
  highDriftThreshold: 0.5,
  maxTermsPerMessage: 20,
  minTermLength: 3,
};

/**
 * Extract "key terms" from a message.
 * Heuristic: capitalized words, quoted strings, alphanumerics that look technical.
 * This is intentionally simple — no POS tagging, no NLP.
 */
export function extractTerms(content: string, config: Pick<LSDConfig, 'minTermLength' | 'maxTermsPerMessage'>): string[] {
  const terms = new Set<string>();

  // Quoted strings
  const quoted = content.match(/"([^"]+)"/g);
  if (quoted) {
    for (const q of quoted) {
      const inner = q.slice(1, -1).toLowerCase().trim();
      if (inner.length >= config.minTermLength) terms.add(inner);
    }
  }

  // Capitalized words / camelCase / snake_case / technical terms
  const words = content.split(/\s+|[^a-zA-Z0-9_]/);
  for (const w of words) {
    const clean = w.toLowerCase().trim();
    if (clean.length < config.minTermLength) continue;
    // Prefer longer, more "contentful" words
    terms.add(clean);
    if (terms.size >= config.maxTermsPerMessage) break;
  }

  return Array.from(terms);
}

/**
 * Build a rolling frequency map from the last N messages.
 */
export function buildContextModel(messages: Message[], config: Pick<LSDConfig, 'contextWindowSize' | 'minTermLength' | 'maxTermsPerMessage'>): Map<string, number> {
  const recent = messages.slice(-config.contextWindowSize);
  const freqs = new Map<string, number>();
  for (const msg of recent) {
    for (const term of extractTerms(msg.content, config)) {
      freqs.set(term, (freqs.get(term) || 0) + 1);
    }
  }
  return freqs;
}

/**
 * Compute lexical semantic drift between a new message and a context model.
 */
export function computeDrift(
  message: Message,
  contextModel: Map<string, number>,
  prevContextModel: Map<string, number> | null,
  config: Pick<LSDConfig, 'minTermLength' | 'maxTermsPerMessage'>
): { driftScore: number; novelTerms: string[]; droppedTerms: string[]; frequencyShifts: Array<{term: string; oldFreq: number; newFreq: number}> } {
  const terms = extractTerms(message.content, config);
  if (terms.length === 0) {
    return { driftScore: 0, novelTerms: [], droppedTerms: [], frequencyShifts: [] };
  }

  const novelTerms: string[] = [];
  const droppedTerms: string[] = [];
  const frequencyShifts: Array<{term: string; oldFreq: number; newFreq: number}> = [];

  // Novel: present in message, absent from prior context
  for (const t of terms) {
    if (!contextModel.has(t)) {
      novelTerms.push(t);
    }
  }

  // Dropped: present in prior context, absent from message + current window
  if (prevContextModel) {
    for (const [term, oldFreq] of prevContextModel.entries()) {
      if (!contextModel.has(term) && !terms.includes(term)) {
        droppedTerms.push(term);
      }
    }
  }

  // Frequency shifts: terms in both but with big changes
  for (const t of terms) {
    const oldFreq = contextModel.get(t) || 0;
    if (oldFreq > 0) {
      const newFreq = (contextModel.get(t) || 0) + 1; // approximate
      if (Math.abs(newFreq - oldFreq) > 1) {
        frequencyShifts.push({ term: t, oldFreq, newFreq });
      }
    }
  }

  const driftScore = (
    novelTerms.length +
    droppedTerms.length * 0.5 +
    frequencyShifts.length * 0.3
  ) / (terms.length || 1);

  return { driftScore, novelTerms, droppedTerms, frequencyShifts };
}

/**
 * Generate a semantic description of the violation.
 * This becomes the boundary marker / retrieval cue.
 */
export function describeViolation(novelTerms: string[], droppedTerms: string[]): string {
  if (novelTerms.length === 0 && droppedTerms.length === 0) return 'No significant change';
  const parts: string[] = [];
  if (novelTerms.length > 0) parts.push(`New concepts: ${novelTerms.slice(0, 5).join(', ')}`);
  if (droppedTerms.length > 0) parts.push(`Dropped context: ${droppedTerms.slice(0, 5).join(', ')}`);
  return parts.join('; ');
}

/**
 * Main entry: analyze a single message against message history.
 */
export function analyzeMessage(
  message: Message,
  priorMessages: Message[],
  config: LSDConfig = DEFAULT_LSD_CONFIG
): RetentionDecision {
  // Context models: current window and previous window (for dropped detection)
  const currentModel = buildContextModel(priorMessages, config);
  let prevModel: Map<string, number> | null = null;
  if (priorMessages.length > config.contextWindowSize) {
    prevModel = buildContextModel(
      priorMessages.slice(0, priorMessages.length - config.contextWindowSize),
      config
    );
  }

  const { driftScore, novelTerms, droppedTerms, frequencyShifts } = computeDrift(
    message,
    currentModel,
    prevModel,
    config
  );

  let category: BoundaryMarker['category'];
  let action: RetentionDecision['action'];

  if (driftScore >= config.highDriftThreshold) {
    category = 'violation';
    action = 'retain-verbatim';
  } else if (driftScore >= config.lowDriftThreshold) {
    category = 'transition';
    action = 'summarize';
  } else {
    category = 'continuation';
    action = 'compress-high';
  }

  if (category === 'violation') {
    return {
      messageId: message.id,
      action,
      boundaryMarker: {
        messageId: message.id,
        driftScore,
        category,
        violationDescription: describeViolation(novelTerms, droppedTerms),
        priorContextSummary: Array.from(currentModel.keys()).slice(0, 10).join(', '),
        newVocabulary: novelTerms.slice(0, 10),
      },
    };
  }

  return { messageId: message.id, action };
}

/**
 * Batch analyze a conversation to find all boundary markers.
 */
export function findBoundaries(messages: Message[], config: LSDConfig = DEFAULT_LSD_CONFIG): RetentionDecision[] {
  const decisions: RetentionDecision[] = [];
  for (let i = 0; i < messages.length; i++) {
    const prior = messages.slice(0, i);
    decisions.push(analyzeMessage(messages[i], prior, config));
  }
  return decisions;
}
