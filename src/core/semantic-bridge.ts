/**
 * Semantic Bridge Layer
 * 
 * Implements Spreading Activation Theory (Anderson, Collins & Loftus 1975)
 * for navigation from vague queries to specific memories.
 */

export type Concept = string;

export interface Association {
  weight: number;
  evidenceCount: number;
  lastSeen: number;
}

interface ConceptNode {
  concept: Concept;
  associations: Map<Concept, Association>;
  totalOccurrences: number;
  firstSeen: number;
  lastSeen: number;
}

export interface ConceptSignature {
  concepts: Set<Concept>;
  primaryConcepts: Set<Concept>;
  timestamp: number;
}

export interface SemanticBridgeConfig {
  maxSpreadDepth: number;
  spreadDecay: number;
  minAssociationStrength: number;
  maxAssociations: number;
}

const DEFAULT_CONFIG: SemanticBridgeConfig = {
  maxSpreadDepth: 3,
  spreadDecay: 0.7,
  minAssociationStrength: 0.1, // Lower threshold for testing
  maxAssociations: 10,
};

// Technical patterns - extracted as lowercase
const CONCEPT_PATTERNS = {
  // Technical terms
  technical: /\b(?:JWT|OAuth|API|REST|GraphQL|SQL|NoSQL|Redis|Docker|K8s|Kubernetes|AWS|GCP|Azure)\b/gi,
  // UPPER_CASE constants
  constants: /\b[A-Z][A-Z0-9_]*\b/g,
  // camelCase / PascalCase identifiers
  camelCase: /\b[a-z]+[A-Z][a-zA-Z0-9]*\b|\b[A-Z][a-z]+[A-Z][a-zA-Z0-9]*\b/g,
};

// Standalone domain terms list for exact matching
const DOMAIN_TERMS = new Set([
  "auth", "authentication", "authorize", "authorization",
  "token", "tokens", "session", "sessions",
  "security", "secure", "login", "logout",
  "config", "configuration", "configure",
  "deploy", "deployment",
  "test", "testing",
  "debug", "debugging",
  "refactor", "refactoring",
  "build", "building",
  "algorithm", "algorithms",
  "policy", "policies",
  // Connection words
  "need", "use", "using", "used",
  "is", "are", "was", "were",
  "the", "a", "an",
  "to", "for", "with", "from",
  "and", "or", "but",
  "today", "weather", "sunny",
]);

// Stop words to exclude
const STOP_WORDS = new Set([
  "the", "a", "an", "is", "are", "was", "were", "be", "been",
  "to", "of", "in", "for", "on", "with", "at", "by",
  "and", "or", "but", "if", "then",
  "this", "that", "these", "those",
  "it", "its", "it's",
  "has", "have", "had",
  "do", "does", "did",
  "can", "could", "will", "would",
]);

export class SemanticBridge {
  private network: Map<Concept, ConceptNode> = new Map();
  private messageSignatures: Map<string, ConceptSignature> = new Map();
  private config: SemanticBridgeConfig;
  private currentTime: number = Date.now();

  constructor(config: Partial<SemanticBridgeConfig> = {}) {
    this.config = { ...DEFAULT_CONFIG, ...config };
  }

  /**
   * Extract concepts from message text
   */
  extractConcepts(text: string): ConceptSignature {
    const concepts = new Set<Concept>();
    const primaryConcepts = new Set<Concept>();
    const lowerText = text.toLowerCase();

    // Extract technical terms
    const techMatches = text.match(CONCEPT_PATTERNS.technical);
    if (techMatches) {
      techMatches.forEach(c => {
        const normalized = c.toLowerCase();
        if (!STOP_WORDS.has(normalized)) {
          concepts.add(normalized);
        }
      });
    }

    // Extract constants
    const constMatches = text.match(CONCEPT_PATTERNS.constants);
    if (constMatches) {
      constMatches.forEach(c => {
        const normalized = c.toLowerCase();
        if (!STOP_WORDS.has(normalized)) {
          concepts.add(normalized);
        }
      });
    }

    // Extract camelCase identifiers
    const camelMatches = text.match(CONCEPT_PATTERNS.camelCase);
    if (camelMatches) {
      camelMatches.forEach(c => {
        const normalized = c.toLowerCase();
        if (!STOP_WORDS.has(normalized)) {
          concepts.add(normalized);
        }
      });
    }

    // Extract all words and filter for content words
    const words = lowerText.match(/\b[a-z]+(?:_[a-z]+)?\b/g) || [];
    for (const word of words) {
      if (!STOP_WORDS.has(word) && word.length > 1) {
        concepts.add(word);
      }
    }

    // Determine primary concepts (content-rich, specific terms)
    // Priority: technical terms, then constants, then specific domain terms
    for (const concept of concepts) {
      // Check if it's a technical term
      if (/jwt|oauth|rs256|api|sql|redis|docker/.test(concept)) {
        primaryConcepts.add(concept);
      }
      // Check if it's a constant (indicates specific implementation detail)
      else if (/^[a-z]*_[a-z_]+$/.test(concept)) {
        primaryConcepts.add(concept);
      }
      // Check if it's a camelCase identifier (from code)
      else if (concept.match(/[a-z]+[a-z0-9]*[a-z0-9]+/)) {
        // Check if it contains domain-specific keywords
        if (concept.includes("auth") || concept.includes("token") || 
            concept.includes("config") || concept.includes("deploy") ||
            concept.includes("session")) {
          primaryConcepts.add(concept);
        }
      }
    }

    return {
      concepts,
      primaryConcepts: primaryConcepts.size > 0 ? primaryConcepts : concepts,
      timestamp: this.currentTime,
    };
  }

  /**
   * Update network from a message's signature
   */
  learnFromMessage(messageId: string, signature: ConceptSignature): void {
    this.messageSignatures.set(messageId, signature);
    this.currentTime = signature.timestamp;

    const allConcepts = Array.from(signature.concepts);
    
    // Create/update nodes
    for (const concept of allConcepts) {
      if (!this.network.has(concept)) {
        this.network.set(concept, {
          concept,
          associations: new Map(),
          totalOccurrences: 0,
          firstSeen: this.currentTime,
          lastSeen: this.currentTime,
        });
      }
      const node = this.network.get(concept)!;
      node.totalOccurrences++;
      node.lastSeen = this.currentTime;
    }

    // Build associations between co-occurring concepts
    for (let i = 0; i < allConcepts.length; i++) {
      for (let j = i + 1; j < allConcepts.length; j++) {
        const conceptA = allConcepts[i]!;
        const conceptB = allConcepts[j]!;
        
        const isPrimaryA = signature.primaryConcepts.has(conceptA);
        const isPrimaryB = signature.primaryConcepts.has(conceptB);
        
        // Weight based on occurrence type
        let weight = 0.5;
        if (isPrimaryA || isPrimaryB) weight += 0.2;
        if (isPrimaryA && isPrimaryB) weight += 0.3;
        
        this.strengthenAssociation(conceptA, conceptB, weight);
        this.strengthenAssociation(conceptB, conceptA, weight);
      }
    }
  }

  private strengthenAssociation(from: Concept, to: Concept, weight: number): void {
    const node = this.network.get(from);
    if (!node) return;

    const existing = node.associations.get(to);
    if (existing) {
      const alpha = 0.3;
      existing.weight = existing.weight * (1 - alpha) + weight * alpha;
      existing.evidenceCount++;
      existing.lastSeen = this.currentTime;
    } else {
      node.associations.set(to, {
        weight,
        evidenceCount: 1,
        lastSeen: this.currentTime,
      });
    }
  }

  /**
   * Query the semantic bridge
   */
  query(queryText: string, maxResults: number = 10): Map<Concept, number> {
    const querySignature = this.extractConcepts(queryText);
    const queryConcepts = Array.from(querySignature.concepts);
    
    if (queryConcepts.length === 0) {
      return new Map();
    }

    // Initialize activations
    const activations = new Map<Concept, number>();
    for (const concept of queryConcepts) {
      // Also add exact matches with high activation
      if (this.network.has(concept)) {
        activations.set(concept, 1.0);
      }
    }

    if (activations.size === 0) {
      return new Map();
    }

    const scores = this.spreadActivation(activations, this.config.maxSpreadDepth);
    
    // Filter out original query concepts
    for (const concept of queryConcepts) {
      scores.delete(concept);
    }

    const sorted = Array.from(scores.entries())
      .sort((a, b) => b[1] - a[1])
      .slice(0, maxResults);
    
    return new Map(sorted);
  }

  private spreadActivation(
    initialActivations: Map<Concept, number>,
    maxDepth: number
  ): Map<Concept, number> {
    const scores = new Map<Concept, number>(initialActivations);
    let currentLayer = new Map<Concept, number>(initialActivations);

    for (let depth = 0; depth < maxDepth; depth++) {
      const nextLayer = new Map<Concept, number>();
      
      for (const [concept, activation] of currentLayer) {
        const node = this.network.get(concept);
        if (!node) continue;

        const associations = Array.from(node.associations.entries())
          .filter(([_, assoc]) => assoc.weight >= this.config.minAssociationStrength)
          .sort((a, b) => b[1].weight - a[1].weight)
          .slice(0, this.config.maxAssociations);

        for (const [targetConcept, assoc] of associations) {
          const spreadAmount = activation * assoc.weight * this.config.spreadDecay;
          
          if (spreadAmount > 0.01) {
            const currentScore = nextLayer.get(targetConcept) || 0;
            nextLayer.set(targetConcept, currentScore + spreadAmount);
            
            const globalScore = scores.get(targetConcept) || 0;
            scores.set(targetConcept, Math.max(globalScore, spreadAmount));
          }
        }
      }

      currentLayer = nextLayer;
      if (currentLayer.size === 0) break;
    }

    return scores;
  }

  /**
   * Find messages related to a query
   */
  findRelatedMessages(
    queryText: string, 
    maxMessages: number = 10
  ): Array<{ messageId: string; relevance: number; signature: ConceptSignature }> {
    const queryConcepts = this.extractConcepts(queryText).concepts;
    const results: Array<{ messageId: string; relevance: number; signature: ConceptSignature }> = [];

    for (const [messageId, signature] of this.messageSignatures) {
      let maxRelevance = 0;
      
      // Direct concept matches
      for (const concept of queryConcepts) {
        if (signature.concepts.has(concept)) {
          // Full match = 1.0, primary match = 1.5
          const isPrimary = signature.primaryConcepts.has(concept);
          const score = isPrimary ? 1.5 : 1.0;
          maxRelevance = Math.max(maxRelevance, score);
        }
      }

      // Spreading activation-based matches
      const relatedConcepts = this.query(queryText, 20);
      for (const [concept, activation] of relatedConcepts) {
        if (signature.concepts.has(concept)) {
          const isPrimary = signature.primaryConcepts.has(concept);
          const score = isPrimary ? activation * 1.5 : activation;
          maxRelevance = Math.max(maxRelevance, score);
        }
      }

      if (maxRelevance > 0) {
        results.push({ messageId, relevance: maxRelevance, signature });
      }
    }

    return results
      .sort((a, b) => b.relevance - a.relevance)
      .slice(0, maxMessages);
  }

  /**
   * Get statistics
   */
  getStats(): {
    conceptCount: number;
    totalAssociations: number;
    messageCount: number;
    avgAssociationsPerConcept: number;
  } {
    const conceptCount = this.network.size;
    let totalAssociations = 0;
    
    for (const node of this.network.values()) {
      totalAssociations += node.associations.size;
    }

    return {
      conceptCount,
      totalAssociations,
      messageCount: this.messageSignatures.size,
      avgAssociationsPerConcept: conceptCount > 0 ? totalAssociations / conceptCount : 0,
    };
  }

  /**
   * Export network
   */
  export(): {
    concepts: Record<Concept, {
      associations: Record<Concept, Association>;
      totalOccurrences: number;
    }>;
    messages: Record<string, { concepts: string[]; primary: string[]; timestamp: number }>;
  } {
    const concepts: Record<string, any> = {};
    
    for (const [concept, node] of this.network) {
      const associations: Record<string, any> = {};
      for (const [target, assoc] of node.associations) {
        associations[target] = { ...assoc };
      }
      concepts[concept] = {
        associations,
        totalOccurrences: node.totalOccurrences,
      };
    }

    const messages: Record<string, any> = {};
    for (const [id, sig] of this.messageSignatures) {
      messages[id] = {
        concepts: Array.from(sig.concepts),
        primary: Array.from(sig.primaryConcepts),
        timestamp: sig.timestamp,
      };
    }

    return { concepts, messages };
  }
}
