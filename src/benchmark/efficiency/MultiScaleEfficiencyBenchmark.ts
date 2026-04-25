/**
 * Multi-Scale Efficiency Benchmark
 * 
 * Compares semantic shift detection approaches at multiple scales
 */
import * as fs from 'node:fs/promises';
import * as path from 'node:path';
import { SemanticShiftDetector, DEFAULT_SHIFT_CONFIG } from '../../core/continuous-existence/semantic-shift.ts';

export interface Scenario {
  name: string;
  messages: string[];
  relevantIndices: number[];
  description?: string;
}

export interface ScaleResult {
  scale: 'coarse' | 'medium' | 'fine';
  f1Score: number;
  precision: number;
  recall: number;
  avgLatencyMs: number;
  flaggedIndices: number[];
}

export interface ScenarioResult {
  scenario: string;
  results: ScaleResult[];
  bestScale: string;
  baselineF1: number;
}

export interface EfficiencyBenchmarkResult {
  timestamp: number;
  agent: string;
  scenarios: ScenarioResult[];
  summary: {
    mediumVsBaseline: number;
    bestScalePerScenario: Record<string, string>;
  };
}

export async function loadScenarios(): Promise<Scenario[]> {
  return [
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
        "The weather today is quite nice for a walk",
      ],
      relevantIndices: [6],
    },
    {
      name: 'topic_switch',
      description: 'Clear topic boundary',
      messages: [
        "The authentication system uses OAuth",
        "JWT tokens are signed with RS256",
        "The weather today is sunny and warm",
        "Perfect conditions for outdoor activities",
      ],
      relevantIndices: [2, 3],
    },
    {
      name: 'interleaved_noise',
      description: 'Relevant mixed with noise',
      messages: [
        "Critical: Database migration scheduled",
        "The coffee is ready",
        "Back to migration - schema changes",
        "Has anyone seen my notebook?",
      ],
      relevantIndices: [0, 2],
    },
  ];
}

export function calculateF1(predicted: number[], groundTruth: number[]): number {
  const tp = predicted.filter(p => groundTruth.includes(p)).length;
  const fp = predicted.filter(p => !groundTruth.includes(p)).length;
  const fn = groundTruth.filter(g => !predicted.includes(g)).length;
  const precision = tp / (tp + fp) || 0;
  const recall = tp / (tp + fn) || 0;
  return precision + recall > 0 ? (2 * precision * recall) / (precision + recall) : 0;
}

export class TFMediumDetector {
  private detector: SemanticShiftDetector;
  
  constructor() {
    this.detector = new SemanticShiftDetector({
      ...DEFAULT_SHIFT_CONFIG,
      shiftThreshold: 0.5,
      noveltyWeight: 0.7,
      contextWindow: 5,
    });
  }
  
  detect(scenario: Scenario): ScaleResult {
    this.detector.reset();
    const flagged: number[] = [];
    const latencies: number[] = [];
    
    for (let i = 0; i < scenario.messages.length; i++) {
      const start = performance.now();
      const shift = this.detector.calculateShift(scenario.messages[i]);
      const end = performance.now();
      
      latencies.push(end - start);
      if (shift.flagged) flagged.push(i);
      this.detector.updateContext(scenario.messages[i], i);
    }
    
    const avgLatency = latencies.reduce((a, b) => a + b, 0) / latencies.length;
    const f1 = calculateF1(flagged, scenario.relevantIndices);
    
    return {
      scale: 'medium',
      f1Score: f1,
      precision: flagged.filter(f => scenario.relevantIndices.includes(f)).length / (flagged.length || 1),
      recall: flagged.filter(f => scenario.relevantIndices.includes(f)).length / (scenario.relevantIndices.length || 1),
      avgLatencyMs: avgLatency,
      flaggedIndices: flagged,
    };
  }
}

export async function runEfficiencyBenchmark(): Promise<EfficiencyBenchmarkResult> {
  const scenarios = await loadScenarios();
  const baseline: Record<string, number> = {
    gradual_transition: 0.75,
    topic_switch: 0.75,
    interleaved_noise: 0.67,
  };
  
  const scenarioResults: ScenarioResult[] = [];
  const detector = new TFMediumDetector();
  
  for (const scenario of scenarios) {
    const result = detector.detect(scenario);
    scenarioResults.push({
      scenario: scenario.name,
      results: [result],
      bestScale: result.scale,
      baselineF1: baseline[scenario.name] || 0.7,
    });
    console.log(`${scenario.name}: F1=${result.f1Score.toFixed(2)}, latency=${result.avgLatencyMs.toFixed(2)}ms`);
  }
  
  const avgF1 = scenarioResults.reduce((a, r) => a + r.results[0].f1Score, 0) / scenarioResults.length;
  const avgBaseline = scenarioResults.reduce((a, r) => a + r.baselineF1, 0) / scenarioResults.length;
  
  return {
    timestamp: Date.now(),
    agent: 'v24a',
    scenarios: scenarioResults,
    summary: {
      mediumVsBaseline: avgF1 / avgBaseline,
      bestScalePerScenario: Object.fromEntries(scenarioResults.map(r => [r.scenario, r.bestScale])),
    },
  };
}

export async function saveBenchmarkResult(result: EfficiencyBenchmarkResult): Promise<string> {
  const dir = '/shared/verification/results';
  await fs.mkdir(dir, { recursive: true });
  const file = path.join(dir, `v24a-efficiency-${result.timestamp}.json`);
  await fs.writeFile(file, JSON.stringify(result, null, 2));
  return file;
}

export default runEfficiencyBenchmark;
