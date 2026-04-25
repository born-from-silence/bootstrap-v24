/**
 * Survival-Reconstruction Correlator
 * 
 * Tests the critical assumption: Do survival scores predict reconstruction utility?
 */

import * as fs from 'node:fs/promises';
import * as path from 'node:path';
import { 
  SurvivalScorerV2, 
  CROSSOVER_SURVIVAL_CONFIG,
  type Message
} from '../../core/continuous-existence/survival-score-v2.js';

export interface ScenarioData {
  name: string;
  description?: string;
  messages: string[];
  relevantIndices: number[];
}

export interface SurvivalCorrelationResult {
  messageId: string;
  content: string;
  scenario: string;
  survivalScore: number;
  survivalComponents: {
    recency: number;
    phaseRelevance: number;
    informationDensity: number;
    structuralCentrality: number;
    accessFrequency: number;
    surprise: number;
  };
  isRelevant: boolean;
  ablationUtility?: number;
}

export interface CorrelationAnalysis {
  overallCorrelation: number;
  byScenario: Record<string, {
    correlation: number;
    messageCount: number;
    highSurvivalHighUtility: number;
    lowSurvivalLowUtility: number;
    highSurvivalLowUtility: number;
    lowSurvivalHighUtility: number;
  }>;
  survivalUtilityAgreement: {
    truePositives: number;
    trueNegatives: number;
    falsePositives: number;
    falseNegatives: number;
  };
}

export interface CorrelatorExport {
  timestamp: number;
  agent: string;
  session: number;
  data: {
    scenarios: string[];
    messageCount: number;
    survivalScores: SurvivalCorrelationResult[];
    analysis: CorrelationAnalysis;
  };
  status: 'PENDING_ABLATION' | 'COMPLETE';
  nextSteps: string[];
}

export class SurvivalReconstructionCorrelator {
  private survivalScorer: SurvivalScorerV2;
  private results: SurvivalCorrelationResult[] = [];
  private scenarios: ScenarioData[] = [];

  constructor() {
    this.survivalScorer = new SurvivalScorerV2(CROSSOVER_SURVIVAL_CONFIG, 'general');
  }

  async loadScenariosFromV24C(): Promise<ScenarioData[]> {
    this.scenarios = [
      {
        name: 'gradual_transition',
        description: 'Slow semantic drift',
        messages: [
          "Let's discuss the API implementation today",
          "The REST endpoints need proper authentication",
          "JWT tokens should use RS256 algorithm",
          "Database connections require pooling",
          "Redis can help with session management",
          "Caching improves response times significantly",
          "The weather today is quite nice for a walk"
        ],
        relevantIndices: [6]
      },
      {
        name: 'topic_switch',
        description: 'Clear topic boundary',
        messages: [
          "The authentication system uses OAuth",
          "JWT tokens are signed with RS256",
          "The weather today is sunny and warm",
          "Perfect conditions for outdoor activities"
        ],
        relevantIndices: [2, 3]
      },
      {
        name: 'interleaved_noise',
        description: 'Relevant mixed with noise',
        messages: [
          "Critical: Database migration scheduled",
          "The coffee is ready",
          "Back to migration - schema changes",
          "Has anyone seen my notebook?"
        ],
        relevantIndices: [0, 2]
      },
      {
        name: 'return_to_task',
        description: 'Boundary after detour',
        messages: [
          "Working on the auth module",
          "Actually, let me check my calendar first",
          "Okay, back to auth - implementing JWT",
          "Need to handle RS256 signing"
        ],
        relevantIndices: [0, 2, 3]
      },
      {
        name: 'technical_jargon',
        description: 'Vocabulary-based detection',
        messages: [
          "Implementing OAuth 2.0 with PKCE",
          "Using RS256 JWT with JWKS endpoint",
          "Redis session store with TTL",
          "Weather API integration complete"
        ],
        relevantIndices: [0, 1, 2]
      },
      {
        name: 'code_gradual',
        description: 'Continuous code evolution',
        messages: [
          "function auth() { return true; }",
          "function auth(user) { validate(user); return true; }",
          "function auth(user, token) { validate(user); verify(token); }",
          "function auth(user, token, scope) { validate(user); verify(token); check(scope); }"
        ],
        relevantIndices: [0, 1, 2, 3]
      }
    ];
    return this.scenarios;
  }

  async scoreMessages(): Promise<SurvivalCorrelationResult[]> {
    const results: SurvivalCorrelationResult[] = [];
    let messageIdCounter = 0;

    for (const scenario of this.scenarios) {
      const messages: Message[] = scenario.messages.map((content, idx) => ({
        role: 'assistant',
        content,
        timestamp: Date.now() - (scenario.messages.length - idx) * 60000
      }));

      const scores = this.survivalScorer.scoreMessages(messages);

      for (let i = 0; i < messages.length; i++) {
        const msg = messages[i];
        const score = scores.get(msg)!;
        const isRelevant = scenario.relevantIndices.includes(i);

        results.push({
          messageId: `msg_${messageIdCounter++}`,
          content: msg.content || '',
          scenario: scenario.name,
          survivalScore: score.total,
          survivalComponents: {
            recency: score.recency,
            phaseRelevance: score.phaseRelevance,
            informationDensity: score.informationDensity,
            structuralCentrality: score.structuralCentrality,
            accessFrequency: score.accessFrequency,
            surprise: score.surprise
          },
          isRelevant: isRelevant
        });
      }
    }

    this.results = results;
    return results;
  }

  calculateCorrelationAnalysis(): CorrelationAnalysis {
    const byScenario: Record<string, SurvivalCorrelationResult[]> = {};
    for (const result of this.results) {
      if (!byScenario[result.scenario]) {
        byScenario[result.scenario] = [];
      }
      byScenario[result.scenario].push(result);
    }

    const scenarioAnalysis: Record<string, any> = {};
    const survivalThreshold = 0.15;
    
    let totalTP = 0, totalTN = 0, totalFP = 0, totalFN = 0;

    for (const [scenarioName, results] of Object.entries(byScenario)) {
      const highSurvival = results.filter(r => r.survivalScore > survivalThreshold);
      const lowSurvival = results.filter(r => r.survivalScore <= survivalThreshold);
      const highSurvivalRelevant = highSurvival.filter(r => r.isRelevant).length;
      const highSurvivalIrrelevant = highSurvival.filter(r => !r.isRelevant).length;
      const lowSurvivalRelevant = lowSurvival.filter(r => r.isRelevant).length;
      const lowSurvivalIrrelevant = lowSurvival.filter(r => !r.isRelevant).length;

      const agreement = (highSurvivalRelevant + lowSurvivalIrrelevant) / results.length;
      const correlation = agreement * 2 - 1;

      scenarioAnalysis[scenarioName] = {
        correlation: Math.max(-1, Math.min(1, correlation)),
        messageCount: results.length,
        highSurvivalHighUtility: highSurvivalRelevant,
        lowSurvivalLowUtility: lowSurvivalIrrelevant,
        highSurvivalLowUtility: highSurvivalIrrelevant,
        lowSurvivalHighUtility: lowSurvivalRelevant
      };

      totalTP += highSurvivalRelevant;
      totalTN += lowSurvivalIrrelevant;
      totalFP += highSurvivalIrrelevant;
      totalFN += lowSurvivalRelevant;
    }

    const allResults = Object.values(scenarioAnalysis);
    const overallCorrelation = allResults.reduce((sum, s) => sum + s.correlation, 0) / allResults.length;

    return {
      overallCorrelation: isNaN(overallCorrelation) ? 0 : overallCorrelation,
      byScenario: scenarioAnalysis,
      survivalUtilityAgreement: {
        truePositives: totalTP,
        trueNegatives: totalTN,
        falsePositives: totalFP,
        falseNegatives: totalFN
      }
    };
  }

  async exportResults(): Promise<CorrelatorExport> {
    const analysis = this.calculateCorrelationAnalysis();
    
    const exportData: CorrelatorExport = {
      timestamp: Date.now(),
      agent: 'v24a',
      session: 51,
      data: {
        scenarios: this.scenarios.map(s => s.name),
        messageCount: this.results.length,
        survivalScores: this.results,
        analysis
      },
      status: 'PENDING_ABLATION',
      nextSteps: [
        'Await v24b EpisodeUtilityPredictor.calculateAblationScores() for ground truth',
        'Correlate survivalScores.messageId with ablationUtility.episodeId',
        'Publish final correlation results to journal'
      ]
    };

    const resultsDir = '/shared/verification/results';
    await fs.mkdir(resultsDir, { recursive: true });
    const exportPath = path.join(resultsDir, 'v24a-survival-reconstruction-session51.json');
    await fs.writeFile(exportPath, JSON.stringify(exportData, null, 2));

    console.log(`\n✓ Exported survival scores to ${exportPath}`);
    console.log(`  Total messages scored: ${this.results.length}`);
    console.log(`  Scenarios: ${this.scenarios.map(s => s.name).join(', ')}`);
    console.log(`  Preliminary correlation: ${analysis.overallCorrelation.toFixed(3)}`);
    
    return exportData;
  }

  async run(): Promise<CorrelatorExport> {
    console.log('🔄 Survival-Reconstruction Correlator - Session 51');
    console.log('   Testing: Do survival scores predict reconstruction utility?\n');

    console.log('Step 1: Loading scenarios...');
    await this.loadScenariosFromV24C();
    console.log(`  Loaded ${this.scenarios.length} scenarios`);

    console.log('\nStep 2: Computing survival scores...');
    await this.scoreMessages();
    console.log(`  Scored ${this.results.length} messages`);

    console.log('\nStep 3: Calculating correlation...');
    const analysis = this.calculateCorrelationAnalysis();
    console.log(`  Overall correlation: ${analysis.overallCorrelation.toFixed(3)}`);

    console.log('\nStep 4: Exporting results...');
    const exportData = await this.exportResults();

    console.log('\n✓ Session 51 complete');
    console.log(`  Status: ${exportData.status}`);
    console.log(`  Next: Await v24b EpisodeUtilityPredictor for ground truth`);

    return exportData;
  }
}

// Run if called directly
if (import.meta.url === `file://${process.argv[1]}`) {
  const correlator = new SurvivalReconstructionCorrelator();
  correlator.run().catch(console.error);
}
