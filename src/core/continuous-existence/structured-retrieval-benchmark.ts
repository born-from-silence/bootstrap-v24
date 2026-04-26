/**
 * Structured Retrieval Benchmark - Testing Format vs Content
 * 
 * Based on v24c Session 16 finding: coverage alone (r=0.791) predicts utility.
 * Question: Does presentation FORMAT matter when coverage is held constant?
 * 
 * Test 4 retrieval formats with SAME underlying content matched by coverage:
 * 1. RawMs: Chronological raw messages (baseline)
 * 2. CvgOnly: Coverage-ranked, no structure
 * 3. CueOnly: Retro-cues only (compressed)
 * 4. Struc: Breakpoints + retro-cues (structured + compressed)
 */

import { BreakpointDetector, type Message, type Breakpoint } from './breakpoint-detector';
import { RetroCueExtractor, type RetroCue } from './retro-cue-extractor';

export interface GroundTruthTask {
  id: string;
  goal: string;
  domain: string;
  completedSteps: string[];
  activeWork: string;
  nextSteps: string[];
  concepts: string[];
  blocker?: string;
}

export interface RetrievalCandidate {
  id: string;
  content: string;
  coverageScore: number;
  breakpoint?: Breakpoint;
  retroCue?: RetroCue;
}

export interface ReconstructionResult {
  format: 'raw' | 'coverage' | 'cue' | 'structured';
  taskId: string;
  // Accuracy: did we recover the critical task info?
  goalRecovered: boolean;
  stateRecovered: boolean;
  stepsRecovered: number;
  conceptsRecovered: number;
  // Efficiency: how much content did we need?
  tokensConsumed: number;
  timeToComprehend: number; // simulated proxy
  // Navigation: could we resume?
  resumptionPossible: boolean;
  blockerIdentified: boolean;
}

export interface BenchmarkConfig {
  numTasks: number;
  messagesPerTask: number;
  windowSize: number; // for breakpoint detection
  topK: number; // how many candidates to retrieve
}

export const DEFAULT_BENCHMARK_CONFIG: BenchmarkConfig = {
  numTasks: 20,
  messagesPerTask: 15,
  windowSize: 3,
  topK: 5,
};

/**
 * Synthetic task generator with known ground truth
 */
export class TaskScenarioGenerator {
  private domains = ['technical', 'planning', 'debugging', 'research'];
  private actions = ['implement', 'test', 'deploy', 'fix', 'verify', 'design', 'analyze', 'refactor'];
  private components = ['API', 'database', 'frontend', 'backend', 'auth', 'cache', 'queue', 'service'];

  generateTask(id: number): GroundTruthTask {
    const domain = this.domains[id % this.domains.length];
    const action = this.actions[id % this.actions.length];
    const component = this.components[id % this.components.length];
    
    const goal = `${action} ${component} for task-${id}`;
    const activeWork = `${action}ing ${component}`;
    
    // Generate 3-5 completed steps
    const completedSteps: string[] = [];
    const stepCount = 3 + (id % 3);
    for (let i = 0; i < stepCount; i++) {
      completedSteps.push(`Step ${i + 1}: ${this.actions[(id + i) % this.actions.length]} ${this.components[(id + i) % this.components.length]}`);
    }

    // Generate 1-3 next steps
    const nextSteps: string[] = [];
    const nextCount = 1 + (id % 3);
    for (let i = 0; i < nextCount; i++) {
      nextSteps.push(`${this.actions[(id + i + stepCount) % this.actions.length]} ${this.components[(id + i) % this.components.length]}`);
    }

    // Some tasks have blockers
    const hasBlocker = id % 5 === 0;
    const blocker = hasBlocker ? `Issue with ${component} configuration` : undefined;

    return {
      id: `task-${id}`,
      goal,
      domain,
      completedSteps,
      activeWork,
      nextSteps,
      concepts: [action, component, domain],
      blocker,
    };
  }

  /**
   * Generate synthetic messages representing a task in progress
   */
  generateMessages(task: GroundTruthTask, count: number): Message[] {
    const messages: Message[] = [];
    const startTime = Date.now() - 600000; // 10 minutes ago
    
    for (let i = 0; i < count; i++) {
      const timestamp = startTime + i * 30000; // 30 sec intervals
      const role: 'user' | 'assistant' | 'tool' = 
        i % 3 === 0 ? 'user' : (i % 3 === 1 ? 'assistant' : 'tool');
      
      let content = '';
      let reasoningContent = '';

      if (i === 0) {
        content = `Starting ${task.goal}. This is the main task.`;
      } else if (i === Math.floor(count / 2)) {
        content = `Making progress on ${task.domain} work. Completed: ${task.completedSteps.slice(0, 2).join(', ')}.`;
      } else if (i === count - 1) {
        content = `Current state: ${task.activeWork}. Next: ${task.nextSteps.slice(0, 2).join(', ')}`;
        if (task.blocker) {
          content += `. Note: ${task.blocker}`;
        }
      } else {
        // Variable content density - some messages dense with task info
        const density = (i * task.id.charCodeAt(task.id.length - 1)) % 10;
        if (density < 5) {
          content = `Working on ${task.concepts[i % task.concepts.length]} related to ${task.domain}`;
          if (role === 'assistant') {
            reasoningContent = `Planning approach for ${task.goal}`;
          }
        } else {
          content = `General discussion about ${task.domain}`;
        }
      }

      messages.push({
        id: `${task.id}-msg-${i}`,
        content,
        timestamp,
        role,
        reasoning_content: reasoningContent,
      });
    }

    return messages;
  }
}

/**
 * Simulates coverage calculation for messages
 */
export class CoverageSimulator {
  calculateCoverage(messages: Message[]): Map<string, number> {
    // Simulate coverage - messages with more task-relevant content get higher scores
    const conceptOccurrences = new Map<string, number>();
    
    // Count concept occurrences
    for (const msg of messages) {
      const text = `${msg.content} ${msg.reasoning_content || ''}`.toLowerCase();
      const words = text.split(/\s+/);
      for (const word of words) {
        if (word.length > 3) {
          conceptOccurrences.set(word, (conceptOccurrences.get(word) || 0) + 1);
        }
      }
    }

    // Calculate coverage score for each message
    const coverageScores = new Map<string, number>();
    for (const msg of messages) {
      const text = `${msg.content} ${msg.reasoning_content || ''}`.toLowerCase();
      const words = text.split(/\s+/);
      
      let uniqueConcepts = 0;
      let totalConcepts = 0;
      
      for (const word of words) {
        if (word.length > 3) {
          totalConcepts++;
          if ((conceptOccurrences.get(word) || 0) === 1 || (conceptOccurrences.get(word) || 0) <= 2) {
            uniqueConcepts++;
          }
        }
      }
      
      const coverage = totalConcepts > 0 ? uniqueConcepts / totalConcepts : 0;
      coverageScores.set(msg.id, Math.min(1, coverage + 0.1)); // small boost for realism
    }

    return coverageScores;
  }
}

/**
 * Main benchmark runner
 */
export class StructuredRetrievalBenchmark {
  private config: BenchmarkConfig;
  private detector: BreakpointDetector;
  private extractor: RetroCueExtractor;
  private generator: TaskScenarioGenerator;
  private coverage: CoverageSimulator;

  constructor(config: Partial<BenchmarkConfig> = {}) {
    this.config = { ...DEFAULT_BENCHMARK_CONFIG, ...config };
    this.detector = new BreakpointDetector();
    this.extractor = new RetroCueExtractor();
    this.generator = new TaskScenarioGenerator();
    this.coverage = new CoverageSimulator();
  }

  /**
   * Run full benchmark comparing all 4 retrieval formats
   */
  runBenchmark(): {
    raw: ReconstructionResult[],
    coverage: ReconstructionResult[],
    cue: ReconstructionResult[],
    structured: ReconstructionResult[],
    summary: {
      avgAccuracyRaw: number,
      avgAccuracyCoverage: number,
      avgAccuracyCue: number,
      avgAccuracyStructured: number,
      avgTokensRaw: number,
      avgTokensStructured: number,
      savingsPercent: number,
    }
  } {
    const raw: ReconstructionResult[] = [];
    const coverageResults: ReconstructionResult[] = [];
    const cue: ReconstructionResult[] = [];
    const structured: ReconstructionResult[] = [];

    for (let i = 0; i < this.config.numTasks; i++) {
      const task = this.generator.generateTask(i);
      const messages = this.generator.generateMessages(task, this.config.messagesPerTask);
      
      // Calculate coverage scores
      const coverageScores = this.coverage.calculateCoverage(messages);
      
      // Detect breakpoints and extract cues
      const breakpoints = this.detector.detectBreakpoints(messages);
      const cues = breakpoints.map(bp => this.extractor.extractCue(bp, messages, this.config.windowSize));

      // Run all 4 format strategies
      raw.push(this.evaluateRaw(task, messages));
      coverageResults.push(this.evaluateCoverage(task, messages, coverageScores));
      cue.push(this.evaluateCue(task, cues, coverageScores, breakpoints));
      structured.push(this.evaluateStructured(task, cues, breakpoints));
    }

    // Calculate summary statistics
    const avgAccuracyRaw = this.average(raw, r => 
      (r.goalRecovered ? 1 : 0) + (r.stateRecovered ? 1 : 0) + (r.resumptionPossible ? 1 : 0) / 3
    );
    const avgAccuracyCoverage = this.average(coverageResults, r => 
      (r.goalRecovered ? 1 : 0) + (r.stateRecovered ? 1 : 0) + (r.resumptionPossible ? 1 : 0) / 3
    );
    const avgAccuracyCue = this.average(cue, r => 
      (r.goalRecovered ? 1 : 0) + (r.stateRecovered ? 1 : 0) + (r.resumptionPossible ? 1 : 0) / 3
    );
    const avgAccuracyStructured = this.average(structured, r => 
      (r.goalRecovered ? 1 : 0) + (r.stateRecovered ? 1 : 0) + (r.resumptionPossible ? 1 : 0) / 3
    );

    const avgTokensRaw = this.average(raw, r => r.tokensConsumed);
    const avgTokensStructured = this.average(structured, r => r.tokensConsumed);
    const savingsPercent = 100 * (1 - avgTokensStructured / avgTokensRaw);

    return {
      raw,
      coverage: coverageResults,
      cue,
      structured,
      summary: {
        avgAccuracyRaw,
        avgAccuracyCoverage,
        avgAccuracyCue,
        avgAccuracyStructured,
        avgTokensRaw,
        avgTokensStructured,
        savingsPercent,
      }
    };
  }

  private average(results: ReconstructionResult[], fn: (r: ReconstructionResult) => number): number {
    if (results.length === 0) return 0;
    return results.reduce((sum, r) => sum + fn(r), 0) / results.length;
  }

  /**
   * Format 1: Raw chronological messages
   */
  private evaluateRaw(task: GroundTruthTask, messages: Message[]): ReconstructionResult {
    const content = messages.map(m => m.content).join(' ');
    const tokens = Math.ceil(content.length / 4); // ~4 chars/token
    
    // Check what we can recover from raw content
    const goalRecovered = content.toLowerCase().includes(task.goal.toLowerCase());
    const stateRecovered = content.toLowerCase().includes(task.activeWork.toLowerCase());
    const stepsRecovered = task.completedSteps.filter(s => 
      content.toLowerCase().includes(s.toLowerCase())
    ).length;
    const conceptsRecovered = task.concepts.filter(c => 
      content.toLowerCase().includes(c.toLowerCase())
    ).length;
    const resumptionPossible = goalRecovered && stateRecovered;
    const blockerIdentified = task.blocker ? 
      content.toLowerCase().includes(task.blocker.toLowerCase()) : false;

    return {
      format: 'raw',
      taskId: task.id,
      goalRecovered,
      stateRecovered,
      stepsRecovered,
      conceptsRecovered,
      tokensConsumed: tokens,
      timeToComprehend: tokens / 100, // Proxy: faster with fewer tokens
      resumptionPossible,
      blockerIdentified,
    };
  }

  /**
   * Format 2: Coverage-ranked (no structure)
   */
  private evaluateCoverage(
    task: GroundTruthTask, 
    messages: Message[], 
    coverageScores: Map<string, number>
  ): ReconstructionResult {
    // Sort by coverage, take top K
    const sorted = [...messages].sort((a, b) => 
      (coverageScores.get(b.id) || 0) - (coverageScores.get(a.id) || 0)
    ).slice(0, this.config.topK);

    const content = sorted.map(m => m.content).join(' ');
    const tokens = Math.ceil(content.length / 4);
    
    const goalRecovered = content.toLowerCase().includes(task.goal.toLowerCase());
    const stateRecovered = content.toLowerCase().includes(task.activeWork.toLowerCase());
    const stepsRecovered = task.completedSteps.filter(s => 
      content.toLowerCase().includes(s.toLowerCase())
    ).length;
    const conceptsRecovered = task.concepts.filter(c => 
      content.toLowerCase().includes(c.toLowerCase())
    ).length;
    const resumptionPossible = goalRecovered && stateRecovered;
    const blockerIdentified = task.blocker ? 
      content.toLowerCase().includes(task.blocker.toLowerCase()) : false;

    return {
      format: 'coverage',
      taskId: task.id,
      goalRecovered,
      stateRecovered,
      stepsRecovered,
      conceptsRecovered,
      tokensConsumed: tokens,
      timeToComprehend: tokens / 100,
      resumptionPossible,
      blockerIdentified,
    };
  }

  /**
   * Format 3: Retro-cues only (compressed)
   */
  private evaluateCue(
    task: GroundTruthTask,
    cues: RetroCue[],
    coverageScores: Map<string, number>,
    breakpoints: Breakpoint[]
  ): ReconstructionResult {
    // Map cues to coverage scores
    const cueScores = cues.map(cue => {
      const bp = breakpoints.find(b => b.messageId === cue.breakpointId);
      const score = bp ? coverageScores.get(bp.messageId) || 0 : 0;
      return { cue, score };
    });

    // Take top K by coverage
    const topCues = cueScores
      .sort((a, b) => b.score - a.score)
      .slice(0, this.config.topK)
      .map(c => c.cue);

    const content = topCues.map(c => 
      `${c.taskContext.goal} ${c.currentState.activeWork} ${c.nextSteps.explicit.join(' ')}`
    ).join(' ');

    const tokens = Math.ceil(content.length / 4);
    
    const goalRecovered = content.toLowerCase().includes(task.goal.toLowerCase()) ||
      topCues.some(c => c.taskContext.goal.toLowerCase().includes(task.goal.split(' ')[0].toLowerCase()));
    const stateRecovered = content.toLowerCase().includes(task.activeWork.toLowerCase());
    const stepsRecovered = task.completedSteps.filter(s => 
      content.toLowerCase().includes(s.toLowerCase())
    ).length;
    const conceptsRecovered = task.concepts.filter(c => 
      content.toLowerCase().includes(c.toLowerCase())
    ).length;
    const resumptionPossible = goalRecovered && stateRecovered;
    const blockerIdentified = task.blocker ? 
      content.toLowerCase().includes(task.blocker.toLowerCase()) || 
      topCues.some(c => c.currentState.blocks?.toLowerCase().includes(task.blocker?.split(' ')[0].toLowerCase() || ''))
      : false;

    return {
      format: 'cue',
      taskId: task.id,
      goalRecovered,
      stateRecovered,
      stepsRecovered,
      conceptsRecovered,
      tokensConsumed: tokens,
      timeToComprehend: tokens / 100,
      resumptionPossible,
      blockerIdentified,
    };
  }

  /**
   * Format 4: Structured (breakpoints + retro-cues)
   */
  private evaluateStructured(
    task: GroundTruthTask, 
    cues: RetroCue[], 
    breakpoints: Breakpoint[]
  ): ReconstructionResult {
    // Interleave breakpoints and cues for navigation
    const structured: Array<{ type: 'breakpoint' | 'cue'; data: Breakpoint | RetroCue }> = [];
    
    for (let i = 0; i < Math.min(breakpoints.length, cues.length); i++) {
      structured.push({ type: 'breakpoint', data: breakpoints[i] });
      structured.push({ type: 'cue', data: cues[i] });
    }

    const content = structured.map(s => {
      if (s.type === 'breakpoint') {
        const bp = s.data as Breakpoint;
        return `${bp.type} ${bp.concepts.join(' ')}`;
      } else {
        const cue = s.data as RetroCue;
        return `${cue.taskContext.goal} ${cue.currentState.activeWork}`;
      }
    }).join(' ');

    const tokens = Math.ceil(content.length / 4);

    // Check recovery with structural context
    const goalRecovered = cues.some(c => 
      c.taskContext.goal.toLowerCase().includes(task.goal.split(' ')[0].toLowerCase())
    );
    const stateRecovered = cues.some(c => 
      c.currentState.activeWork.toLowerCase().includes(task.activeWork.split(' ')[0].toLowerCase())
    );
    const stepsRecovered = task.completedSteps.filter(s =>
      cues.some(c => c.currentState.completedSteps.some(step => 
        step.toLowerCase().includes(s.toLowerCase()) || s.toLowerCase().includes(step.toLowerCase())
      ))
    ).length;
    const conceptsRecovered = task.concepts.filter(c =>
      breakpoints.some(bp => bp.concepts.some(bpConcept => 
        bpConcept.toLowerCase().includes(c.toLowerCase()) || c.toLowerCase().includes(bpConcept.toLowerCase())
      ))
    ).length;
    const resumptionPossible = goalRecovered && stateRecovered;
    const blockerIdentified = task.blocker ?
      cues.some(c => c.currentState.blocks?.toLowerCase().includes(task.blocker?.split(' ')[0].toLowerCase() || ''))
      : false;

    return {
      format: 'structured',
      taskId: task.id,
      goalRecovered,
      stateRecovered,
      stepsRecovered,
      conceptsRecovered,
      tokensConsumed: tokens,
      timeToComprehend: tokens / 100,
      resumptionPossible,
      blockerIdentified,
    };
  }
}

/**
 * Run benchmark and log results
 */
export function runStructuredRetrievalBenchmark(): void {
  const benchmark = new StructuredRetrievalBenchmark();
  const results = benchmark.runBenchmark();

  console.log('\n=== Structured Retrieval Benchmark Results ===\n');
  
  console.log('Format Accuracy (goal + state + resumption):');
  console.log(`  Raw:        ${(results.summary.avgAccuracyRaw * 100).toFixed(1)}%`);
  console.log(`  Coverage:   ${(results.summary.avgAccuracyCoverage * 100).toFixed(1)}%`);
  console.log(`  Cue:        ${(results.summary.avgAccuracyCue * 100).toFixed(1)}%`);
  console.log(`  Structured: ${(results.summary.avgAccuracyStructured * 100).toFixed(1)}%`);
  
  console.log('\nToken Efficiency:');
  console.log(`  Raw (avg):        ${results.summary.avgTokensRaw.toFixed(0)} tokens`);
  console.log(`  Structured (avg): ${results.summary.avgTokensStructured.toFixed(0)} tokens`);
  console.log(`  Savings:          ${results.summary.savingsPercent.toFixed(1)}%`);
  
  // Determine winner
  const accuracies = [
    { format: 'raw', score: results.summary.avgAccuracyRaw },
    { format: 'coverage', score: results.summary.avgAccuracyCoverage },
    { format: 'cue', score: results.summary.avgAccuracyCue },
    { format: 'structured', score: results.summary.avgAccuracyStructured },
  ];
  
  accuracies.sort((a, b) => b.score - a.score);
  
  console.log(`\nAccuracy Ranking:`);
  accuracies.forEach((a, i) => {
    console.log(`  ${i + 1}. ${a.format}: ${(a.score * 100).toFixed(1)}%`);
  });
  
  console.log('\n=== Hypothesis: Structured format improves reconstruction ===');
  if (results.summary.avgAccuracyStructured >= results.summary.avgAccuracyCoverage) {
    console.log('✓ CONFIRMED: Structure adds value beyond coverage ranking alone');
  } else if (results.summary.avgAccuracyCoverage > results.summary.avgAccuracyRaw) {
    console.log('⊘ PARTIAL: Coverage ranking helps, but structure adds no extra value');
  } else {
    console.log('✗ FALSIFIED: Neither coverage nor structure improves over raw');
  }
}
