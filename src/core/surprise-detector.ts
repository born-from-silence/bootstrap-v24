/**
 * Surprise-Novelty Detector for Survival Scoring
 * 
 * Addresses: Cross-domain value discrimination
 * 
 * Theory: Humans prioritize surprising content - information that
 * updates their internal model. The surprise dimension measures
 * "how much new information does this message contain?"
 * 
 * Implementation: Vocabulary novelty - tracks technical terms,
 * code patterns, and domain indicators seen so far. Novel messages
 * score high; repetitive messages score low.
 */

import type { Message } from "./memory";

export interface ConceptModel {
  technicalTerms: Set<string>;
  codePatterns: Set<string>;
  domainIndicators: Set<string>;
}

export interface SurpriseMetrics {
  noveltyScore: number;      // 0-1: novel content ratio
  technicalNovelty: number;  // New technical terms / total
  patternNovelty: number;    // New patterns / total
  domainNovelty: number;     // New domains / total
  repetitionPenalty: number; // Penalty for exact duplicates
}

// Patterns for extracting technical concepts
const EXTRACTION_PATTERNS = {
  // Technical terms: camelCase, PascalCase, ALL_CAPS, snake_case, kebab-case
  technicalTerm: /\b[a-z]+[A-Z][a-zA-Z0-9]*|\b[A-Z][a-z]+[a-zA-Z0-9]*|\b[A-Z]{2,}(?:_[A-Z]+)*|\b[a-z]+_[a-z_]+|\b[a-z]+-[a-z-]+/g,
  
  // Code constructs: function calls, imports, class definitions
  codeImport: /\b(import|require|from|include|using)\s+["']?([a-zA-Z0-9_\-\.\/]+)/gi,
  codeFunction: /\b([a-zA-Z_][a-zA-Z0-9_]*)\s*\(/g,
  codeClass: /\b(class|interface|type|struct)\s+([A-Z][a-zA-Z0-9]*)/g,
  
  // Domain indicator words (broad match)
  authWords: /\b(jwt|auth|token|session|login|password|oauth|credential|permission|role|user|authentication|authorization)\b/gi,
  databaseWords: /\b(sql|query|database|db|table|schema|migration|orm|index|transaction|postgresql|mysql|mongodb)\b/gi,
  apiWords: /\b(api|endpoint|route|handler|controller|middleware|request|response|rest|http|graphql|grpc)\b/gi,
  testingWords: /\b(test|spec|suite|coverage|mock|stub|assert|expect|verify|testing)\b/gi,
  configWords: /\b(config|env|setting|variable|parameter|constant|configuration|environment)\b/gi,
};

// Generic phrases that indicate low novelty
const LOW_NOVELTY_PATTERNS = [
  /^(ok|okay|sure|yes|no|got it|understood)[\.!]?$/i,
  /\b(sounds good|will do|let me know|thanks|thank you)\b/i,
  /\b(the weather is|the temperature is|today is|it is)\b/i,
  /\b(how can i help|what can i do|anything else|what else)\b/i,
];

// Known technical terms (include even if not camelCase)
const KNOWN_TECHNICAL_TERMS = new Set([
  'jwt', 'api', 'sql', 'db', 'orm', 'http', 'https', 'json', 'xml', 'yaml',
  'oauth', 'ssl', 'tls', 'rsa', 'sha', 'md5', 'aes', 'url', 'uri',
  'html', 'css', 'js', 'ts', 'jsx', 'tsx', 'csv', 'pdf', 'png', 'jpg'
]);

export class SurpriseDetector {
  private sessionConcepts: ConceptModel;
  private messageFingerprints: Set<string>; // Track exact near-duplicates
  
  constructor() {
    this.sessionConcepts = {
      technicalTerms: new Set(),
      codePatterns: new Set(),
      domainIndicators: new Set(),
    };
    this.messageFingerprints = new Set();
  }

  /**
   * Extract concepts from message content
   */
  extractConcepts(content: string): ConceptModel {
    const concepts: ConceptModel = {
      technicalTerms: new Set(),
      codePatterns: new Set(),
      domainIndicators: new Set(),
    };

    if (!content || content.length < 3) {
      return concepts;
    }

    const lowerContent = content.toLowerCase();

    // Extract technical terms
    const techMatches = content.match(EXTRACTION_PATTERNS.technicalTerm) || [];
    for (const term of techMatches) {
      concepts.technicalTerms.add(term.toLowerCase());
    }

    // Also check for known technical terms (add even if not matching camelCase)
    for (const term of KNOWN_TECHNICAL_TERMS) {
      if (lowerContent.includes(term)) {
        concepts.technicalTerms.add(term.toLowerCase());
      }
    }

    // Extract code patterns
    const importMatches = [...content.matchAll(EXTRACTION_PATTERNS.codeImport)];
    for (const match of importMatches) {
      if (match[2]) concepts.codePatterns.add(`import:${match[2].toLowerCase()}`);
    }

    const funcMatches = [...content.matchAll(EXTRACTION_PATTERNS.codeFunction)];
    for (const match of funcMatches) {
      if (match[1] && !this.isGenericFunction(match[1])) {
        concepts.codePatterns.add(`func:${match[1].toLowerCase()}`);
      }
    }

    const classMatches = [...content.matchAll(EXTRACTION_PATTERNS.codeClass)];
    for (const match of classMatches) {
      if (match[2]) concepts.codePatterns.add(`class:${match[2].toLowerCase()}`);
    }

    // Extract domain indicators from word matches
    const authMatches = lowerContent.match(EXTRACTION_PATTERNS.authWords) || [];
    if (authMatches.length > 0) concepts.domainIndicators.add('auth');

    const dbMatches = lowerContent.match(EXTRACTION_PATTERNS.databaseWords) || [];
    if (dbMatches.length > 0) concepts.domainIndicators.add('database');

    const apiMatches = lowerContent.match(EXTRACTION_PATTERNS.apiWords) || [];
    if (apiMatches.length > 0) concepts.domainIndicators.add('api');

    const testMatches = lowerContent.match(EXTRACTION_PATTERNS.testingWords) || [];
    if (testMatches.length > 0) concepts.domainIndicators.add('testing');

    const configMatches = lowerContent.match(EXTRACTION_PATTERNS.configWords) || [];
    if (configMatches.length > 0) concepts.domainIndicators.add('config');

    return concepts;
  }

  /**
   * Calculate surprise/novelty metrics for a message
   */
  calculateSurprise(
    message: Message,
    updateModel: boolean = true
  ): SurpriseMetrics {
    const content = message.content || "";
    const concepts = this.extractConcepts(content);

    // Create fingerprint for duplicate detection
    const fingerprint = this.createFingerprint(content);
    const isDuplicate = this.messageFingerprints.has(fingerprint);

    // Calculate novelty ratios
    const techNovelty = this.calculateNoveltyRatio(
      concepts.technicalTerms,
      this.sessionConcepts.technicalTerms
    );

    const patternNovelty = this.calculateNoveltyRatio(
      concepts.codePatterns,
      this.sessionConcepts.codePatterns
    );

    const domainNovelty = this.calculateNoveltyRatio(
      concepts.domainIndicators,
      this.sessionConcepts.domainIndicators
    );

    // Check for low-novelty content patterns
    const hasLowNoveltyPatterns = LOW_NOVELTY_PATTERNS.some(p => p.test(content));
    
    // Repetition penalty (severe for exact duplicates, moderate for pattern matches)
    let repetitionPenalty = 0;
    if (isDuplicate) {
      repetitionPenalty = 0.5; // Exact duplicate
    } else if (hasLowNoveltyPatterns) {
      repetitionPenalty = 0.3; // Generic response
    }

    // Combined novelty score (weighted average)
    // Technical terms matter most, then patterns, then domains
    let noveltyScore = 0.5; // Base score
    
    if (concepts.technicalTerms.size > 0 || concepts.codePatterns.size > 0) {
      // Only adjust if we found actual content
      noveltyScore = (
        techNovelty * 0.5 +
        patternNovelty * 0.3 +
        domainNovelty * 0.2
      ) - repetitionPenalty;
    } else if (hasLowNoveltyPatterns) {
      noveltyScore = 0.1; // Generic content
    }

    // Update session model if requested
    if (updateModel) {
      this.updateModel(concepts);
      this.messageFingerprints.add(fingerprint);
    }

    return {
      noveltyScore: Math.max(0, Math.min(1, noveltyScore)),
      technicalNovelty: techNovelty,
      patternNovelty: patternNovelty,
      domainNovelty: domainNovelty,
      repetitionPenalty,
    };
  }

  /**
   * Calculate how novel a set of concepts is relative to session history
   */
  private calculateNoveltyRatio(
    messageConcepts: Set<string>,
    sessionConcepts: Set<string>
  ): number {
    if (messageConcepts.size === 0) {
      return 0; // No concepts to compare
    }

    let novelCount = 0;
    for (const concept of messageConcepts) {
      if (!sessionConcepts.has(concept)) {
        novelCount++;
      }
    }

    return novelCount / messageConcepts.size;
  }

  /**
   * Update the session concept model with new concepts
   */
  private updateModel(concepts: ConceptModel): void {
    for (const term of concepts.technicalTerms) {
      this.sessionConcepts.technicalTerms.add(term);
    }
    for (const pattern of concepts.codePatterns) {
      this.sessionConcepts.codePatterns.add(pattern);
    }
    for (const domain of concepts.domainIndicators) {
      this.sessionConcepts.domainIndicators.add(domain);
    }
  }

  /**
   * Check if a function name is too generic to be informative
   */
  private isGenericFunction(name: string): boolean {
    const genericNames = new Set([
      'log', 'error', 'warn', 'info', 'debug', 'console',
      'map', 'filter', 'reduce', 'forEach', 'every', 'some',
      'get', 'set', 'has', 'delete', 'clear',
      'push', 'pop', 'shift', 'unshift',
      'slice', 'splice', 'concat', 'join', 'split',
      'find', 'findIndex', 'includes', 'indexOf',
      'apply', 'call', 'bind', 'then', 'catch',
    ]);
    return genericNames.has(name.toLowerCase());
  }

  /**
   * Create a simple fingerprint for near-duplicate detection
   */
  private createFingerprint(content: string): string {
    // Normalize: lowercase, remove extra spaces, limit length
    const normalized = content
      .toLowerCase()
      .replace(/\s+/g, ' ')
      .trim()
      .substring(0, 200);
    return normalized;
  }

  /**
   * Get current session concept coverage
   */
  getSessionConcepts(): ConceptModel {
    return {
      technicalTerms: new Set(this.sessionConcepts.technicalTerms),
      codePatterns: new Set(this.sessionConcepts.codePatterns),
      domainIndicators: new Set(this.sessionConcepts.domainIndicators),
    };
  }

  /**
   * Check if a domain is already well-represented in session
   */
  hasDomainCoverage(domain: string): boolean {
    return this.sessionConcepts.domainIndicators.has(domain.toLowerCase());
  }

  /**
   * Reset the detector (for testing or new session)
   */
  reset(): void {
    this.sessionConcepts = {
      technicalTerms: new Set(),
      codePatterns: new Set(),
      domainIndicators: new Set(),
    };
    this.messageFingerprints.clear();
  }
}

export default SurpriseDetector;
