/**
 * Dependency Pattern Extractor
 * 
 * Extracts forward-utility signals from message content.
 * Session 31: Pattern-based prediction to enable the 7th dimension.
 * 
 * Key patterns:
 * - Need/Require: "We'll need JWT for auth" → JWT enables auth
 * - Enable/Allow: "RS256 enables signing" → RS256 enables signing  
 * - Decision: "Decided to use Redis" → decision constrains future
 * - Conditional: "Once we implement X..." → X predicts future work
 * - Dependent: "Requires Y to work" → Y required by current
 */

export interface ExtractedDependency {
  type: "enables" | "requires" | "decision" | "conditional" | "predicts";
  source: string; // Concept that enables/requires
  target: string; // Concept that is enabled/required
  confidence: number; // 0-1 based on pattern match strength
  context: string; // Surrounding text for verification
}

export interface PatternRule {
  type: ExtractedDependency["type"];
  patterns: RegExp[];
  extractGroups: (match: RegExpMatchArray) => { source: string; target: string } | null;
  baseConfidence: number;
}

// Technical terms that often appear as dependencies
const TECHNICAL_TERMS = [
  // Auth/security
  "JWT", "OAuth", "RS256", "HS256", "AES", "SSL", "TLS", "token", "secret", "key",
  "authentication", "authorization", "identity", "session",
  // Database/cache
  "Redis", "Postgres", "MongoDB", "database", "cache", "storage", "query",
  // Infrastructure
  "Docker", "Kubernetes", "K8s", "container", "pod", "service", "API", "endpoint",
  // Concepts
  "schema", "model", "interface", "config", "configuration", "environment", "env",
  "dependency", "library", "module", "package", "version"
];

const patternRules: PatternRule[] = [
  // Pattern: "need X for Y" or "require X to do Y"
  {
    type: "requires",
    patterns: [
      /(?:need|require|requires)\s+(?:to\s+)?["']?(?:the\s+)?([\w\s]+?)(?:\s+(?:for|to|in order to)\s+(.+?))?(?:[.,;]|\s+(?:we|to|so|because)|$)/i,
      /(?:will need|will require|going to need)\s+["']?(?:the\s+)?([\w\s]+?)(?:\s+(?:for|to|before)\s+(.+?))?(?:[.,;]|$)/i,
      /(?:depends? on|relies on)\s+["']?(?:the\s+)?([\w\s]+?)(?:\s+(?:for|to)\s+(.+?))?(?:[.,;]|$)/i
    ],
    extractGroups: (match) => {
      const source = match[1]?.trim();
      const target = match[2]?.trim() || "future_work";
      if (!source || source.length < 2) return null;
      return { source, target };
    },
    baseConfidence: 0.85
  },
  
  // Pattern: "X enables Y" or "X allows Y"
  {
    type: "enables",
    patterns: [
      /["']?([\w\s]+?)["']?\s+(?:enables?|allows?)\s+(?:us\s+)?(?:to\s+)?["']?(.+?)(?:[.,;]|\s+(?:and|but|or|so|because)|$)/i,
      /(?:with|using)\s+["']?([\w\s]+?)["']?\s+(?:we\s+)?(?:can|able to|will be able to)\s+["']?(.+?)(?:[.,;]|$)/i,
      /["']?([\w\s]+?)["']?\s+makes it possible\s+(?:to|for)\s+["']?(.+?)(?:[.,;]|$)/i
    ],
    extractGroups: (match) => {
      const source = match[1]?.trim();
      const target = match[2]?.trim();
      if (!source || !target || source.length < 2 || target.length < 2) return null;
      return { source, target };
    },
    baseConfidence: 0.90
  },
  
  // Pattern: "decided to use X" or "decision: X"
  {
    type: "decision",
    patterns: [
      /(?:decided|decision)\s+(?:to|is|:)?\s+["']?(?:use|go with|implement|adopt|choose)?\s+["']?(.+?)(?:[.,;]|$)/i,
      /(?:we(?:'re| are)?\s+)?(?:going with|choosing|selecting)\s+["']?(.+?)(?:[.,;]|$)/i,
      /(?:settled on|locked in|committed to)\s+["']?(.+?)(?:[.,;]|$)/i
    ],
    extractGroups: (match) => {
      const target = match[1]?.trim();
      if (!target || target.length < 2) return null;
      return { source: "decision", target };
    },
    baseConfidence: 0.95
  },
  
  // Pattern: "Once X, then Y" or conditional
  {
    type: "conditional",
    patterns: [
      /(?:once|if|after|when)\s+["']?we\s+(?:have\s+)?(.+?)["']?[,;\s]+(?:we\s+)?(?:can|will|then)\s+["']?(.+?)(?:[.,;]|$)/i,
      /(?:once|if|after|when)\s+["']?(.+?)["']?\s+is\s+(?:done|complete|ready|implemented)[,;\s]+(?:we\s+)?(?:can|will|then)\s+["']?(.+?)(?:[.,;]|$)/i
    ],
    extractGroups: (match) => {
      const source = match[1]?.trim();
      const target = match[2]?.trim();
      if (!source || !target || source.length < 2 || target.length < 2) return null;
      return { source, target };
    },
    baseConfidence: 0.80
  },
  
  // Pattern: "X will be needed" (predicts future need)
  {
    type: "predicts",
    patterns: [
      /["']?([\w\s]+?)["']?\s+(?:will|going to)\s+(?:need|be needed|be required|be necessary)/i,
      /(?:remember|note|keep in mind)\s+["']?that\s+["']?(.+?)\s+(?:will|might|may)\s+["']?(.+?)(?:[.,;]|$)/i
    ],
    extractGroups: (match) => {
      const source = match[1]?.trim();
      const target = match[2]?.trim() || "future_work";
      if (!source || source.length < 2) return null;
      return { source, target };
    },
    baseConfidence: 0.75
  }
];

export class DependencyExtractor {
  private patterns: PatternRule[];
  private technicalTerms: Set<string>;
  
  constructor(customPatterns?: PatternRule[]) {
    this.patterns = customPatterns || patternRules;
    this.technicalTerms = new Set(
      TECHNICAL_TERMS.map(t => t.toLowerCase())
    );
  }
  
  /**
   * Extract all dependencies from a message
   */
  extractDependencies(content: string): ExtractedDependency[] {
    if (!content || content.length < 10) return [];
    
    const dependencies: ExtractedDependency[] = [];
    
    for (const rule of this.patterns) {
      for (const pattern of rule.patterns) {
        // Reset regex for iteration
        pattern.lastIndex = 0;
        
        let match: RegExpMatchArray | null;
        while ((match = pattern.exec(content)) !== null) {
          const extracted = rule.extractGroups(match);
          if (!extracted) continue;
          
          // Boost confidence for technical terms
          const confidence = this.adjustConfidence(
            rule.baseConfidence,
            extracted.source,
            extracted.target
          );
          
          const matchIndex = match.index ?? 0;
          const contextStart = Math.max(0, matchIndex - 20);
          const contextEnd = Math.min(content.length, matchIndex + match[0].length + 20);
          
          dependencies.push({
            type: rule.type,
            source: extracted.source,
            target: extracted.target,
            confidence,
            context: content.substring(contextStart, contextEnd)
          });
        }
      }
    }
    
    return this.deduplicateDependencies(dependencies);
  }
  
  /**
   * Extract single concept mentions (potential dependencies)
   */
  extractConcepts(content: string): string[] {
    if (!content) return [];
    
    const concepts: Set<string> = new Set();
    
    // Look for capitalized technical terms
    const termPattern = new RegExp(
      TECHNICAL_TERMS.join("|"),
      "gi"
    );
    
    let match: RegExpMatchArray | null;
    while ((match = termPattern.exec(content)) !== null) {
      concepts.add(match[0].toLowerCase());
    }
    
    return Array.from(concepts);
  }
  
  /**
   * Calculate forward-utility score based on extracted dependencies
   * Higher score = more likely to be useful in future phases
   */
  calculateUtilityScore(
    content: string,
    currentPhase: string
  ): {
    score: number;
    dependencies: ExtractedDependency[];
    reasoning: string;
  } {
    const deps = this.extractDependencies(content);
    
    if (deps.length === 0) {
      return {
        score: 0.3,
        dependencies: [],
        reasoning: "no_dependencies_found"
      };
    }
    
    // Weight by dependency type and confidence
    let totalWeight = 0;
    const phaseOrdering: Record<string, number> = {
      cold_start: 1,
      planning: 2,
      discovery: 3,
      execution: 4,
      verification: 5
    };
    
    for (const dep of deps) {
      let typeWeight = 1.0;
      
      switch (dep.type) {
        case "decision":
          // Decisions have high future utility (constrain future work)
          typeWeight = 1.5;
          break;
        case "enables":
          // Enablement relation = high utility
          typeWeight = 1.3;
          break;
        case "requires":
          // Requirements have high utility but lower than enables
          typeWeight = 1.2;
          break;
        case "conditional":
          // Conditional = predicts future work
          typeWeight = 1.1;
          break;
        case "predicts":
          // Explicit prediction
          typeWeight = 1.0;
          break;
      }
      
      totalWeight += dep.confidence * typeWeight;
    }
    
    // Normalize
    const score = Math.min(0.95, 0.3 + (totalWeight / deps.length) * 0.65);
    
    return {
      score,
      dependencies: deps,
      reasoning: deps.map(d => `${d.type}:${d.source}->${d.target}`).join(", ")
    };
  }
  
  private adjustConfidence(
    base: number,
    source: string,
    target: string
  ): number {
    let adjusted = base;
    
    // Boost for technical terms
    const srcLower = source.toLowerCase();
    const tgtLower = target.toLowerCase();
    
    if (this.technicalTerms.has(srcLower)) adjusted += 0.05;
    if (this.technicalTerms.has(tgtLower)) adjusted += 0.05;
    
    // Boost for concise extractions (likely cleaner matches)
    if (source.length < 50 && target.length < 50) adjusted += 0.05;
    
    return Math.min(0.99, adjusted);
  }
  
  private deduplicateDependencies(
    deps: ExtractedDependency[]
  ): ExtractedDependency[] {
    const seen = new Set<string>();
    const unique: ExtractedDependency[] = [];
    
    for (const dep of deps) {
      const key = `${dep.type}:${dep.source}:${dep.target}`;
      if (!seen.has(key)) {
        seen.add(key);
        unique.push(dep);
      }
    }
    
    return unique;
  }
}

// Export singleton for default use
export const defaultExtractor = new DependencyExtractor();
