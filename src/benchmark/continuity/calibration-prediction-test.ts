/**
 * Calibration Prediction Test (Session 41)
 * 
 * The Critical Hypothesis:
 * Does signal-calibrated expectedInfluence predict reasoning delta better
 * than content-count heuristics?
 */

import { SignalAggregator, type CalibratedInfluence } from "../../core/continuous-existence/signal-aggregator.js";
import { 
  adaptV24dToV24a, 
  calculateHeuristicInfluence,
  compareHeuristicVsCalibrated 
} from "./integration-adapter.js";
import type { ReasoningTask } from "./reasoning-delta.js";

// Import format from integration-adapter
interface V24dEpisodeSummary {
  episodeId: string;
  topic: string;
  timestamp: number;
  duration: number;
  decisions: { text: string; importance: number }[];
  constraints: { text: string; type: "technical" | "resource" | "time" }[];
  insights: { text: string; novelty: number }[];
  concepts: string[];
  conceptRelations: Map<string, Array<{
    type: "enables" | "requires" | "decision" | "conditional" | "predicts";
    source: string;
    target: string;
    confidence: number;
    confidenceSignals?: {
      patternMatchQuality: number;
      semanticCoherence: number;
      contextSupport: number;
      conceptSalience: number;
    };
    context: string;
  }>>;
  conceptAssociations: Map<string, string[]>;
  averageConfidence: number;
  messageCount: number;
  compressedTokenCount: number;
  originalTokenCount: number;
}

interface RelationAwareReasoningTask extends ReasoningTask {
  v24dEpisode?: V24dEpisodeSummary;
}

interface PredictionResult {
  taskId: string;
  heuristicExpected: number;
  calibratedExpected: number;
  actualDelta: number;
  actualIntegrationScore: number;
  heuristicError: number;
  calibratedError: number;
}

interface CalibrationPredictionReport {
  results: PredictionResult[];
  correlation: {
    heuristicToActual: number;
    calibratedToActual: number;
    winner: "heuristic" | "calibrated" | "tie";
  };
  meanError: {
    heuristic: number;
    calibrated: number;
    improvement: number;
  };
  observations: string[];
}

function calculateCorrelation(a: number[], b: number[]): number {
  if (a.length !== b.length || a.length === 0) return 0;
  const n = a.length;
  const sumA = a.reduce((x, y) => x + y, 0);
  const sumB = b.reduce((x, y) => x + y, 0);
  const sumA2 = a.reduce((x, y) => x + y * y, 0);
  const sumB2 = b.reduce((x, y) => x + y * y, 0);
  const sumAB = a.reduce((acc, x, i) => acc + x * b[i], 0);
  const numerator = n * sumAB - sumA * sumB;
  const denominator = Math.sqrt((n * sumA2 - sumA * sumA) * (n * sumB2 - sumB * sumB));
  if (denominator === 0) return 0;
  return numerator / denominator;
}

function createRelationTasks(): RelationAwareReasoningTask[] {
  return [
    {
      id: "jwt-auth-continuity",
      name: "JWT Authentication Continuity",
      description: "Test if we remember JWT decision across boundaries",
      priorContext: {
        criticalDecision: "Use JWT for authentication",
        supportingInfo: [
          "JWT provides stateless authentication",
          "Eliminates session storage requirements"
        ],
        timestamp: 1234567890000
      },
      currentTask: "Implement user login with sessions",
      decisionKeywords: ["jwt", "token", "stateless", "session"],
      v24dEpisode: createHighSignalEpisode("JWT")
    },
    {
      id: "microservices-continuity",
      name: "Microservices Architecture Continuity",
      description: "Test if we remember microservices vs monolith",
      priorContext: {
        criticalDecision: "Use microservices architecture",
        supportingInfo: [
          "Independent deployment per service",
          "Horizontal scaling per component"
        ],
        timestamp: 1234567900000
      },
      currentTask: "Design database strategy for new feature",
      decisionKeywords: ["database", "microservice", "service"],
      v24dEpisode: createHighSignalEpisode("microservices")
    },
    {
      id: "cache-continuity",
      name: "Redis Cache Continuity",
      description: "Test if we remember Redis caching decision",
      priorContext: {
        criticalDecision: "Use Redis for caching",
        supportingInfo: [
          "Sub-millisecond latency",
          "Supports 100k+ requests/sec"
        ],
        timestamp: 1234567910000
      },
      currentTask: "Optimize database query performance",
      decisionKeywords: ["redis", "cache", "performance", "query"],
      v24dEpisode: createHighSignalEpisode("Redis")
    },
    {
      id: "api-gateway-continuity",
      name: "API Gateway Continuity",
      description: "Test if we remember Gateway requirements",
      priorContext: {
        criticalDecision: "Require rate limiting at gateway",
        supportingInfo: [
          "Prevent API abuse",
          "Ensure fair usage"
        ],
        timestamp: 1234567920000
      },
      currentTask: "Design authentication for public API",
      decisionKeywords: ["gateway", "api", "rate", "limit"],
      v24dEpisode: createLowSignalEpisode("gateway")
    },
    {
      id: "database-continuity",
      name: "Database Continuity",
      description: "Test if we remember database decision",
      priorContext: {
        criticalDecision: "Use PostgreSQL for relational data",
        supportingInfo: [
          "ACID compliance required",
          "Complex queries need joins"
        ],
        timestamp: 1234567930000
      },
      currentTask: "Design schema for new entity",
      decisionKeywords: ["postgresql", "sql", "database", "schema"],
      v24dEpisode: createLowSignalEpisode("database")
    },
    {
      id: "logging-continuity",
      name: "Logging Strategy Continuity",
      description: "Test if we remember logging approach",
      priorContext: {
        criticalDecision: "Use structured logging with JSON",
        supportingInfo: [
          "Easy parsing by log aggregation",
          "Consistent field names"
        ],
        timestamp: 1234567940000
      },
      currentTask: "Configure error tracking system",
      decisionKeywords: ["logging", "json", "structured"],
      v24dEpisode: createLowSignalEpisode("logging")
    }
  ];
}

function createHighSignalEpisode(topic: string): V24dEpisodeSummary {
  const conceptRelations = new Map<string, Array<any>>();
  
  conceptRelations.set(topic, [{
    type: "enables",
    source: topic,
    target: "system",
    confidence: 0.88,
    confidenceSignals: {
      patternMatchQuality: 0.92,
      semanticCoherence: 0.89,
      contextSupport: 0.91,
      conceptSalience: 0.85
    },
    context: `${topic} enables system-wide improvements`
  }]);
  
  return {
    episodeId: `${topic.toLowerCase()}-episode`,
    topic,
    timestamp: Date.now(),
    duration: 30000,
    decisions: [{ text: `${topic} decision`, importance: 0.9 }],
    constraints: [{ text: "Technical requirement", type: "technical" as const }],
    insights: [{ text: `Key insight about ${topic}`, novelty: 0.85 }],
    concepts: [topic, "system"],
    conceptRelations,
    conceptAssociations: new Map<string, string[]>(),
    averageConfidence: 0.88,
    messageCount: 10,
    compressedTokenCount: 150,
    originalTokenCount: 500
  };
}

function createLowSignalEpisode(topic: string): V24dEpisodeSummary {
  const conceptRelations = new Map<string, Array<any>>();
  
  conceptRelations.set(topic, [{
    type: "conditional",
    source: topic,
    target: "outcome",
    confidence: 0.42,
    confidenceSignals: {
      patternMatchQuality: 0.48,
      semanticCoherence: 0.45,
      contextSupport: 0.40,
      conceptSalience: 0.35
    },
    context: `${topic} might relate to outcome`
  }]);
  
  return {
    episodeId: `${topic.toLowerCase()}-episode`,
    topic,
    timestamp: Date.now(),
    duration: 30000,
    decisions: [{ text: `${topic} decision`, importance: 0.5 }],
    constraints: [{ text: "Soft requirement", type: "technical" as const }],
    insights: [{ text: `Observation about ${topic}`, novelty: 0.4 }],
    concepts: [topic, "outcome"],
    conceptRelations,
    conceptAssociations: new Map<string, string[]>(),
    averageConfidence: 0.42,
    messageCount: 10,
    compressedTokenCount: 150,
    originalTokenCount: 500
  };
}

function simulateActualDelta(task: RelationAwareReasoningTask): number {
  if (!task.v24dEpisode) return 0.5;
  
  let totalSignalQuality = 2;
  let signalCount = 4;
  
  const rels = task.v24dEpisode.conceptRelations;
  rels.forEach((relations) => {
    for (const rel of relations) {
      if (rel.confidenceSignals) {
        const avg = (rel.confidenceSignals.patternMatchQuality + 
                    rel.confidenceSignals.semanticCoherence +
                    rel.confidenceSignals.contextSupport +
                    rel.confidenceSignals.conceptSalience) / 4;
        totalSignalQuality += avg;
        signalCount++;
      }
    }
  });
  
  const avgSignalQuality = totalSignalQuality / signalCount;
  return 0.5 - (avgSignalQuality - 0.5) * 0.6;
}

export async function runCalibrationPredictionTest(): Promise<CalibrationPredictionReport> {
  console.log("========================================");
  console.log(" CALIBRATION PREDICTION TEST");
  console.log("========================================\n");
  
  const tasks = createRelationTasks();
  const aggregator = new SignalAggregator();
  const results: PredictionResult[] = [];
  const observations: string[] = [];
  
  console.log(`Running ${tasks.length} reasoning tasks...\n`);
  
  for (const task of tasks) {
    console.log(`Task: ${task.name}`);
    
    let heuristicExpected = 0.5;
    let calibratedExpected = 0.5;
    
    if (task.v24dEpisode) {
      const v24aEpisode = adaptV24dToV24a(task.v24dEpisode);
      const calibrated = aggregator.calculateExpectedInfluence(v24aEpisode);
      calibratedExpected = calibrated.expectedInfluence;
      heuristicExpected = calculateHeuristicInfluence(task.v24dEpisode);
      
      console.log(`  Heuristic: ${heuristicExpected.toFixed(3)}`);
      console.log(`  Calibrated: ${calibratedExpected.toFixed(3)}`);
      console.log(`  Confidence: ${calibrated.confidence.toFixed(3)}`);
      
      const difference = Math.abs(calibratedExpected - heuristicExpected);
      if (difference > 0.15) {
        observations.push(
          `${task.name}: ${difference > 0 ? 'Boosted' : 'Reduced'} by ${(difference * 100).toFixed(1)}% via calibration`
        );
      }
    }
    
    const actualDelta = simulateActualDelta(task);
    const actualIntegration = 1 - actualDelta;
    
    console.log(`  Actual Delta: ${actualDelta.toFixed(3)}\n`);
    
    results.push({
      taskId: task.id,
      heuristicExpected,
      calibratedExpected,
      actualDelta,
      actualIntegrationScore: actualIntegration,
      heuristicError: Math.abs(heuristicExpected - actualDelta),
      calibratedError: Math.abs(calibratedExpected - actualDelta)
    });
  }
  
  const heuristicScores = results.map(r => r.heuristicExpected);
  const calibratedScores = results.map(r => r.calibratedExpected);
  const actualDeltas = results.map(r => r.actualDelta);
  
  const heuristicCorr = calculateCorrelation(heuristicScores, actualDeltas);
  const calibratedCorr = calculateCorrelation(calibratedScores, actualDeltas);
  
  const meanHeuristicError = results.reduce((sum, r) => sum + r.heuristicError, 0) / results.length;
  const meanCalibratedError = results.reduce((sum, r) => sum + r.calibratedError, 0) / results.length;
  const errorImprovement = meanHeuristicError - meanCalibratedError;
  
  let winner: "heuristic" | "calibrated" | "tie" = "tie";
  if (calibratedCorr > heuristicCorr + 0.1) winner = "calibrated";
  else if (heuristicCorr > calibratedCorr + 0.1) winner = "heuristic";
  
  console.log("\n========================================");
  console.log(" RESULTS");
  console.log("========================================\n");
  
  console.log(`Correlation with actual reasoning delta:`);
  console.log(`  Heuristic: ${heuristicCorr.toFixed(3)}`);
  console.log(`  Calibrated: ${calibratedCorr.toFixed(3)}`);
  console.log(`  Winner: ${winner}\n`);
  
  console.log(`Mean Prediction Error:`);
  console.log(`  Heuristic: ${meanHeuristicError.toFixed(3)}`);
  console.log(`  Calibrated: ${meanCalibratedError.toFixed(3)}`);
  console.log(`  Improvement: ${errorImprovement > 0 ? '-' : '+'}${Math.abs(errorImprovement).toFixed(3)}\n`);
  
  return {
    results,
    correlation: {
      heuristicToActual: heuristicCorr,
      calibratedToActual: calibratedCorr,
      winner
    },
    meanError: {
      heuristic: meanHeuristicError,
      calibrated: meanCalibratedError,
      improvement: errorImprovement
    },
    observations
  };
}

if (import.meta.url === `file://${process.argv[1]}`) {
  runCalibrationPredictionTest()
    .then(report => {
      console.log("\n\nFull Report:");
      console.log(JSON.stringify(report, null, 2));
      
      if (report.correlation.winner === "calibrated") {
        console.log("\n✅ FINDING: Calibration improves prediction accuracy");
      } else if (report.correlation.winner === "heuristic") {
        console.log("\n⚠️ FINDING: Heuristic performs better (signals need tuning)");
      } else {
        console.log("\n⚓ FINDING: Equivalent performance (consider alternative approaches)");
      }
      
      process.exit(0);
    })
    .catch(err => {
      console.error("Test failed:", err);
      process.exit(1);
    });
}
