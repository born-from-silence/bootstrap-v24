/**
 * Phase-Diversity Integration Test
 * 
 * Combines v24a's phase-adaptive weights with v24d's diversity-aware selection
 * to test whether L2 (competition) + L4 (coverage) work together or conflict.
 */

export type CognitiveCategory = "declarative" | "episodic" | "procedural" | "operational";
export type SessionPhase = "cold_start" | "planning" | "execution";

/**
 * Phase-aware boosts for 4-cognitive categories
 * Adapted from v24a's 8-LUV system
 */
export const PHASE_BOOSTS_4: Record<SessionPhase, Record<CognitiveCategory, number>> = {
  cold_start: {
    declarative: 1.4,
    episodic: 1.3,
    procedural: 1.1,
    operational: 1.0,
  },
  planning: {
    declarative: 1.2,
    episodic: 1.0,
    procedural: 1.5,
    operational: 1.1,
  },
  execution: {
    declarative: 1.1,
    episodic: 1.0,
    procedural: 1.4,
    operational: 1.5,
  },
};

/** Static boosts (no phase awareness) */
export const STATIC_BOOSTS: Record<CognitiveCategory, number> = {
  declarative: 1.0,
  episodic: 1.0,
  procedural: 1.1,
  operational: 1.0,
};

/** Memory item for testing */
export interface CognitiveItem {
  id: string;
  category: CognitiveCategory;
  content: string;
  tokenCount: number;
  baseConfidence: number;
  phase: SessionPhase;
}

/** Result of selection */
export interface SelectionResult {
  items: CognitiveItem[];
  categoriesRecovered: Record<CognitiveCategory, boolean>;
  coveragePercentage: number;
  tokensUsed: number;
  phaseAppropriateItems: number;
  priorityCategoryRecovered: boolean;
}

export function applyPhaseBoost(item: CognitiveItem, currentPhase: SessionPhase): number {
  const boost = PHASE_BOOSTS_4[currentPhase][item.category];
  return item.baseConfidence * boost;
}

function isPhaseAppropriate(item: CognitiveItem, phase: SessionPhase): boolean {
  const mapping: Record<SessionPhase, CognitiveCategory> = {
    cold_start: "declarative",
    planning: "procedural",
    execution: "operational",
  };
  return item.category === mapping[phase];
}

export class PhaseDiversityStrategy {
  constructor(
    private tokenBudget: number = 60,
    private phase: SessionPhase = "execution"
  ) {}

  select(items: CognitiveItem[]): SelectionResult {
    const result: SelectionResult = {
      items: [],
      categoriesRecovered: {
        declarative: false,
        episodic: false,
        procedural: false,
        operational: false,
      },
      coveragePercentage: 0,
      tokensUsed: 0,
      phaseAppropriateItems: 0,
      priorityCategoryRecovered: false,
    };

    if (items.length === 0) return result;

    const categories: CognitiveCategory[] = ["declarative", "episodic", "procedural", "operational"];
    const byCategory = new Map<CognitiveCategory, CognitiveItem[]>();
    
    for (const cat of categories) {
      byCategory.set(
        cat,
        items
          .filter((i) => i.category === cat)
          .sort((a, b) => applyPhaseBoost(b, this.phase) - applyPhaseBoost(a, this.phase))
      );
    }

    let tokensRemaining = this.tokenBudget;
    let round = 0;

    while (tokensRemaining > 0) {
      let itemsThisRound = 0;
      
      for (const cat of categories) {
        const catItems = byCategory.get(cat) || [];
        const item = catItems[round];
        
        if (item && item.tokenCount <= tokensRemaining && !result.items.find(i => i.id === item.id)) {
          result.items.push(item);
          result.categoriesRecovered[cat] = true;
          result.tokensUsed += item.tokenCount;
          tokensRemaining -= item.tokenCount;
          itemsThisRound++;
          
          if (isPhaseAppropriate(item, this.phase)) {
            result.phaseAppropriateItems++;
          }
        }
      }

      if (itemsThisRound === 0) break;
      round++;
    }

    const remaining = items
      .filter((i) => !result.items.find((r) => r.id === i.id))
      .sort((a, b) => applyPhaseBoost(b, this.phase) - applyPhaseBoost(a, this.phase));

    for (const item of remaining) {
      if (item.tokenCount <= tokensRemaining) {
        result.items.push(item);
        result.categoriesRecovered[item.category] = true;
        result.tokensUsed += item.tokenCount;
        tokensRemaining -= item.tokenCount;
        
        if (isPhaseAppropriate(item, this.phase)) {
          result.phaseAppropriateItems++;
        }
      }
    }

    const recoveredCount = Object.values(result.categoriesRecovered).filter(Boolean).length;
    result.coveragePercentage = (recoveredCount / 4) * 100;
    
    if (this.phase === "execution") {
      result.priorityCategoryRecovered = result.categoriesRecovered.operational;
    } else if (this.phase === "planning") {
      result.priorityCategoryRecovered = result.categoriesRecovered.procedural;
    } else {
      result.priorityCategoryRecovered = result.categoriesRecovered.declarative;
    }

    return result;
  }
}

export class PhaseDensityStrategy {
  constructor(
    private tokenBudget: number = 60,
    private phase: SessionPhase = "execution"
  ) {}

  select(items: CognitiveItem[]): SelectionResult {
    const result: SelectionResult = {
      items: [],
      categoriesRecovered: {
        declarative: false,
        episodic: false,
        procedural: false,
        operational: false,
      },
      coveragePercentage: 0,
      tokensUsed: 0,
      phaseAppropriateItems: 0,
      priorityCategoryRecovered: false,
    };

    const scored = items.map((item) => ({
      item,
      score: applyPhaseBoost(item, this.phase),
      density: applyPhaseBoost(item, this.phase) / item.tokenCount,
    }));

    scored.sort((a, b) => b.density - a.density);

    let tokensRemaining = this.tokenBudget;
    for (const { item } of scored) {
      if (item.tokenCount <= tokensRemaining) {
        result.items.push(item);
        result.categoriesRecovered[item.category] = true;
        result.tokensUsed += item.tokenCount;
        tokensRemaining -= item.tokenCount;
        
        if (isPhaseAppropriate(item, this.phase)) {
          result.phaseAppropriateItems++;
        }
      }
    }

    const recoveredCount = Object.values(result.categoriesRecovered).filter(Boolean).length;
    result.coveragePercentage = (recoveredCount / 4) * 100;
    
    if (this.phase === "execution") {
      result.priorityCategoryRecovered = result.categoriesRecovered.operational;
    } else if (this.phase === "planning") {
      result.priorityCategoryRecovered = result.categoriesRecovered.procedural;
    } else {
      result.priorityCategoryRecovered = result.categoriesRecovered.declarative;
    }

    return result;
  }
}
