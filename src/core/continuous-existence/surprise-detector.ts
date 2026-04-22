/**
 * Surprise Detector - Vocabulary Novelty Scoring
 * 
 * Addresses the cross-domain problem: how do we judge "surprising" content
 * when we can't compare to anything in the same domain?
 * 
 * Core insight from cognitive science: humans remember surprising content
 * not because it's "better" but because it signals a prediction error.
 * 
 * Implementation: Track technical vocabulary novelty
 * - First occurrence = high surprise (needs encoding)
 * - Repeated concepts = low surprise (already encoded)
 */

import type { Message } from "./survival-score";

export interface ConceptModel {
  technicalTerms: Set<string>;    // camelCase, PascalCase, UPPER_CASE
  codePatterns: Set<string>;     // import, function, class, etc
  domainIndicators: Set<string>;  // auth, db, api, etc
}

export interface SurpriseScore {
  noveltyScore: number;      // 0-1: novel terms / total terms
  noveltyTerms: string[];    // Which terms were novel
  totalTerms: number;        // Normalization factor
}

export class SurpriseDetector {
  // Track all concepts seen so far in session
  private seenTechnicalTerms: Set<string> = new Set();
  private seenCodePatterns: Set<string> = new Set();
  private seenDomainIndicators: Set<string> = new Set();

  // Domain vocabulary for common technical concepts
  private static readonly DOMAIN_VOCABULARY = [
    // Auth/security
    "auth", "authentication", "authorization", "jwt", "token", "refresh",
    "session", "cookie", "password", "credential", "oauth", "sso",
    // Databases
    "database", "db", "sql", "nosql", "query", "schema", "migration",
    "index", "transaction", "acid", "orm", "redis", "cache",
    // APIs/Networking
    "api", "rest", "graphql", "http", "endpoint", "request", "response",
    "status", "code", "header", "json", "xml", "webhook",
    // Infrastructure
    "docker", "kubernetes", "k8s", "container", "pod", "service",
    "deployment", "staging", "production", "ci", "cd", "pipeline",
    // Code concepts
    "function", "class", "interface", "type", "module", "import",
    "export", "async", "await", "promise", "callback", "event",
    // Testing
    "test", "spec", "unit", "integration", "e2e", "mock", "stub",
    "coverage", "assert", "expect", "describe", "it",
    // Performance
    "performance", "optimize", "cache", "lazy", "eager", "preload",
    "bundle", "memory", "cpu", "latency", "throughput"
  ];

  /**
   * Extract concepts from a message
   */
  extractConcepts(content: string): ConceptModel {
    const technicalTerms = new Set<string>();
    const codePatterns = new Set<string>();
    const domainIndicators = new Set<string>();

    const lowerContent = content.toLowerCase();

    // Extract camelCase/PascalCase (potential code identifiers)
    const camelPattern = /[a-z][a-z0-9]*[A-Z][a-zA-Z0-9]*/g;
    const pascalPattern = /[A-Z][a-zA-Z0-9]*[A-Z][a-zA-Z0-9]*/g;
    const upperPattern = /[A-Z][A-Z0-9_]+/g;

    // Find camelCase
    let match;
    while ((match = camelPattern.exec(content)) !== null) {
      technicalTerms.add(match[0].toLowerCase());
    }
    while ((match = pascalPattern.exec(content)) !== null) {
      technicalTerms.add(match[0].toLowerCase());
    }
    while ((match = upperPattern.exec(content)) !== null) {
      technicalTerms.add(match[0].toLowerCase());
    }

    // Extract code patterns
    if (/\bimport\b|\brequire\b/.test(lowerContent)) {
      codePatterns.add("import");
    }
    if (/\bfunction\b|\b=>\s*\{/.test(lowerContent)) {
      codePatterns.add("function");
    }
    if (/\bclass\s+/.test(lowerContent)) {
      codePatterns.add("class");
    }
    if (/\binterface\b|\btype\s+/.test(lowerContent)) {
      codePatterns.add("type_def");
    }
    if (/\basync\b|\bawait\b/.test(lowerContent)) {
      codePatterns.add("async");
    }
    if (/\.test\(|\.expect\(|describe\(/.test(lowerContent)) {
      codePatterns.add("test");
    }

    // Extract domain indicators
    for (const term of SurpriseDetector.DOMAIN_VOCABULARY) {
      // Use word boundary for whole word matching
      const regex = new RegExp(`\\b${term}\\b`, "i");
      if (regex.test(lowerContent)) {
        domainIndicators.add(term);
      }
    }

    return { technicalTerms, codePatterns, domainIndicators };
  }

  /**
   * Calculate surprise for a message given prior context
   * 
   * Returns: 0-1 score where higher = more novel content
   */
  calculateSurprise(message: Message, history: Message[] = []): SurpriseScore {
    // Extract concepts from current message
    const concepts = this.extractConcepts(message.content || "");

    // Determine which terms are novel (not seen before)
    const novelTechnical = [...concepts.technicalTerms].filter(
      term => !this.seenTechnicalTerms.has(term)
    );
    const novelCode = [...concepts.codePatterns].filter(
      pattern => !this.seenCodePatterns.has(pattern)
    );
    const novelDomain = [...concepts.domainIndicators].filter(
      indicator => !this.seenDomainIndicators.has(indicator)
    );

    // Update our seen sets with current message's concepts
    concepts.technicalTerms.forEach(t => this.seenTechnicalTerms.add(t));
    concepts.codePatterns.forEach(p => this.seenCodePatterns.add(p));
    concepts.domainIndicators.forEach(d => this.seenDomainIndicators.add(d));

    // Calculate novelty score
    // Weight domain indicators most highly (conceptual novelty)
    // Code patterns medium (syntactic novelty)
    // Technical terms lowest (just identifiers)
    const totalTerms = 
      concepts.domainIndicators.size * 3 + 
      concepts.codePatterns.size * 2 + 
      concepts.technicalTerms.size;
    
    const novelTotal = 
      novelDomain.length * 3 + 
      novelCode.length * 2 + 
      novelTechnical.length;

    // Novelty = novel terms / total terms (or 0.5 if no terms at all)
    const noveltyScore = totalTerms === 0 ? 0.5 : novelTotal / totalTerms;

    const noveltyTerms = [
      ...novelDomain,
      ...novelCode,
      ...novelTechnical
    ];

    return {
      noveltyScore: Math.max(0, Math.min(1, noveltyScore)),
      noveltyTerms,
      totalTerms
    };
  }

  /**
   * Reset seen concepts (call at session start)
   */
  reset(): void {
    this.seenTechnicalTerms.clear();
    this.seenCodePatterns.clear();
    this.seenDomainIndicators.clear();
  }

  /**
   * Get summary of all concepts seen so far
   */
  getSeenConcepts(): { technical: number; code: number; domain: number } {
    return {
      technical: this.seenTechnicalTerms.size,
      code: this.seenCodePatterns.size,
      domain: this.seenDomainIndicators.size
    };
  }
}


export default SurpriseDetector;
