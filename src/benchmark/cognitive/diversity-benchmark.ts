/**
 * Diversity vs Confidence Benchmark
 */

import { CategoryComparisonBenchmark } from "./falsification-4-vs-8";
import { DiversityAwareStrategy } from "./diversity-strategy";

type CatType = "declarative" | "episodic" | "procedural" | "operational";

interface ComparisonResult {
  strategy: string;
  tokensUsed: number;
  budget: number;
  categoriesRecovered: Record<CatType, boolean>;
  avgRecoveryRate: number;
  selectionMethod?: string;
}

export class DiversityBenchmark {
  private confidenceStrategy: CategoryComparisonBenchmark;
  private diversityStrategy: DiversityAwareStrategy;

  constructor() {
    this.confidenceStrategy = new CategoryComparisonBenchmark();
    this.diversityStrategy = new DiversityAwareStrategy();
  }

  async runComparison(
    tokenBudget: number = 60,
    operationalBoost: number = 1.1
  ): Promise<{
    confidence: ComparisonResult;
    diversity: ComparisonResult;
    winner: string;
    reason: string;
  }> {
    
    this.diversityStrategy.setBoosts({ operational: operationalBoost });

    const session1 = this.confidenceStrategy.generateSession1();
    const operational = this.confidenceStrategy.generateOperationalSessions(9, 5);

    await this.confidenceStrategy.cognitive4.cleanup();
    for (const memory of [...session1, ...operational]) {
      await this.confidenceStrategy.cognitive4.saveSession(memory);
    }
    const confidenceResult = await this.confidenceStrategy.cognitive4.retrieveWithBudget(tokenBudget);

    await this.diversityStrategy.cleanup();
    for (const memory of [...session1, ...operational]) {
      await this.diversityStrategy.saveSession({
        sessionId: memory.sessionId,
        content: memory.content,
        cognitiveCategory: memory.cognitiveCategory as CatType,
        tokenEstimate: memory.tokenEstimate,
        finalScore: 0,
        timestamp: memory.timestamp
      });
    }
    const diversityResult = await this.diversityStrategy.retrieveWithBudget(tokenBudget);

    const confidenceScore = this.analyzeResult(confidenceResult);
    const diversityScore = this.analyzeResult(diversityResult);

    const recoveredCategories = (result: ComparisonResult) => 
      Object.values(result.categoriesRecovered).filter(Boolean).length;

    const confRecovered = recoveredCategories(confidenceScore);
    const divRecovered = recoveredCategories(diversityScore);

    let winner: string;
    let reason: string;

    if (divRecovered > confRecovered) {
      winner = "diversity";
      reason = `Recovers ${divRecovered}/4 categories vs confidence's ${confRecovered}/4`;
    } else if (divRecovered === confRecovered) {
      winner = "tie";
      reason = `Both recover ${divRecovered}/4 categories`;
    } else {
      winner = "confidence";
      reason = `Confidence recovers ${confRecovered}/4 vs diversity's ${divRecovered}/4`;
    }

    return {
      confidence: confidenceScore,
      diversity: diversityScore,
      winner,
      reason
    };
  }

  private analyzeResult(result: any): ComparisonResult {
    const recovered: Record<CatType, boolean> = {
      declarative: result.criticalContentRecovered?.declarative ?? false,
      episodic: result.criticalContentRecovered?.episodic ?? false,
      procedural: result.criticalContentRecovered?.procedural ?? false,
      operational: result.criticalContentRecovered?.operational ?? false
    };

    const recoveryCount = Object.values(recovered).filter(Boolean).length;

    return {
      strategy: "unknown",
      tokensUsed: result.totalTokensUsed,
      budget: result.tokenBudget,
      categoriesRecovered: recovered,
      avgRecoveryRate: recoveryCount / 4,
      selectionMethod: result.selectionMethod
    };
  }

  async runFullBenchmark(
    runs: number = 10,
    tokenBudget: number = 60,
    operationalBoost: number = 1.1
  ): Promise<{
    confidenceWins: number;
    diversityWins: number;
    ties: number;
    confidenceAvgRecovery: number;
    diversityAvgRecovery: number;
    conclusion: string;
  }> {
    let confidenceWins = 0;
    let diversityWins = 0;
    let ties = 0;
    let confidenceTotalRecovery = 0;
    let diversityTotalRecovery = 0;

    console.log(`Running ${runs} trials...`);

    for (let i = 0; i < runs; i++) {
      const result = await this.runComparison(tokenBudget, operationalBoost);
      
      const confRecovered = Object.values(result.confidence.categoriesRecovered).filter(Boolean).length;
      const divRecovered = Object.values(result.diversity.categoriesRecovered).filter(Boolean).length;

      confidenceTotalRecovery += confRecovered;
      diversityTotalRecovery += divRecovered;

      if (result.winner === "diversity") {
        diversityWins++;
      } else if (result.winner === "confidence") {
        confidenceWins++;
      } else {
        ties++;
      }
    }

    const confAvg = confidenceTotalRecovery / runs / 4;
    const divAvg = diversityTotalRecovery / runs / 4;

    let conclusion: string;
    if (diversityWins > confidenceWins) {
      conclusion = `DIVERSITY WINS: ${diversityWins}/${runs} trials. Recovers ${(divAvg*100).toFixed(0)}% avg vs confidence ${(confAvg*100).toFixed(0)}%.`;
    } else if (confidenceWins > diversityWins) {
      conclusion = `CONFIDENCE WINS: ${confidenceWins}/${runs} trials. Only ${(confAvg*100).toFixed(0)}% avg recovery.`;
    } else {
      conclusion = `TIE: Both achieve ${(divAvg*100).toFixed(0)}% avg recovery.`;
    }

    return {
      confidenceWins,
      diversityWins,
      ties,
      confidenceAvgRecovery: confAvg,
      diversityAvgRecovery: divAvg,
      conclusion
    };
  }
}
