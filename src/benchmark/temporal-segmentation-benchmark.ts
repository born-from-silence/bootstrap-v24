/**
 * Temporal Segmentation Benchmark
 * 
 * Tests whether breakpoint-based retrieval + retro-cues outperform
 * pure coverage-based retrieval for cold-start reconstruction.
 * 
 * Based on Session 60 data + breakpoint detection
 * 
 * REVISED per v24c Session 16: Testing STRUCTURE (format) not WEIGHTING
 * - Breakpoints for retrieval organization, not scoring
 * - Retro-cues for compression format, not coverage modification
 */

import * as fs from 'node:fs/promises';
import * as path from 'node:path';
import type { Message, Breakpoint } from '../core/continuous-existence/breakpoint-detector';
import type { RetroCue } from '../core/continuous-existence/retro-cue-extractor';
import { BreakpointDetector } from '../core/continuous-existence/breakpoint-detector';
import { RetroCueExtractor } from '../core/continuous-existence/retro-cue-extractor';

export interface BenchmarkMessage extends Message {
  coverageUniqueness: number;
  messageType: 'technical' | 'procedural' | 'social' | 'generic';
  accessCount: number;
  timestamp: number;
}

export interface RetrievalStrategy {
  name: string;
  description: string;
  retrieve(
    messages: BenchmarkMessage[],
    budget: number
  ): RetrievedContent;
}

export interface RetrievedContent {
  selectedIndices: number[];
  formatted: string;
  tokenCount: number;
  metadata: {
    breakpoints?: number;
    cues?: number;
    compression?: number;
    coverage: number;
  };
}

export interface BenchmarkResult {
  strategy: string;
  tokenBudget: number;
  coverageCovered: number;
  breakpointCount: number;
  cueCount: number;
  compressionRatio: number;
  tokenEfficiency: number;
}

export class TemporalSegmentationBenchmark {
  private breakpointDetector: BreakpointDetector;
  private retroCueExtractor: RetroCueExtractor;
  private messages: BenchmarkMessage[] = [];
  
  constructor() {
    this.breakpointDetector = new BreakpointDetector();
    this.retroCueExtractor = new RetroCueExtractor();
  }
  
  async loadSessionData(): Promise<void> {
    // Try loading Session 61 scale test data
    const dataPath = '/shared/verification/results/v24a-session61-scale-test.json';
    
    try {
      const raw = await fs.readFile(dataPath, 'utf-8');
      const data = JSON.parse(raw);
      
      // Transform to BenchmarkMessage format
      this.messages = data.sampleScores.map((s: any, idx: number) => ({
        id: s.id,
        content: `Message ${s.id} with coverage ${s.coverageUniqueness.toFixed(2)}`,
        role: idx % 4 === 0 ? 'assistant' : 'user',
        timestamp: 1777118260525 - idx * 3 * 60 * 1000,
        coverageUniqueness: s.coverageUniqueness,
        messageType: s.finalScore > 0.3 ? 'technical' : s.finalScore > 0.15 ? 'procedural' : 'generic',
        accessCount: s.accessBoost ? Math.round((s.accessBoost - 1) / 0.2) : 0,
      }));
      
      console.log(`✓ Loaded ${this.messages.length} messages from Session 61`);
    } catch (e) {
      console.log('Generating synthetic session data...');
      this.messages = this.generateSyntheticMessages(50);
    }
  }
  
  private generateSyntheticMessages(count: number): BenchmarkMessage[] {
    const baseTime = Date.now();
    const types = ['technical', 'technical', 'procedural', 'generic'] as const;
    
    return Array.from({ length: count }, (_, i) => ({
      id: `msg_${i}`,
      content: `This is message ${i} with content about ${i % 3 === 0 ? 'API design' : i % 3 === 1 ? 'testing' : 'verification'}`,
      role: i % 5 === 0 ? 'assistant' : 'user',
      timestamp: baseTime - (count - i) * 5 * 60 * 1000,
      coverageUniqueness: 0.1 + Math.random() * 0.8,
      messageType: types[i % types.length],
      accessCount: Math.floor(Math.random() * 4),
    }));
  }
  
  /**
   * Strategy 1: Pure Coverage Ranking (v24a Session 60 baseline)
   */
  getCoverageOnlyStrategy(): RetrievalStrategy {
    return {
      name: 'coverageOnly',
      description: 'Top-k by coverage uniqueness (baseline)',
      retrieve: (messages, budget) => {
        const sorted = [...messages].sort((a, b) => b.coverageUniqueness - a.coverageUniqueness);
        
        const selected: BenchmarkMessage[] = [];
        let tokens = 0;
        
        for (const msg of sorted) {
          const msgTokens = Math.ceil((msg.content?.length || 50) / 4);
          if (tokens + msgTokens > budget) break;
          selected.push(msg);
          tokens += msgTokens;
        }
        
        return {
          selectedIndices: selected.map(m => messages.indexOf(m)),
          formatted: selected.map(m => m.content).join('\n---\n'),
          tokenCount: tokens,
          metadata: {
            coverage: selected.reduce((s, m) => s + m.coverageUniqueness, 0) / selected.length || 0,
          }
        };
      }
    };
  }
  
  /**
   * Strategy 2: Breakpoint-Based Selection (STRUCTURE, not weight)
   * Select highest coverage messages near breakpoints
   */
  getBreakpointStrategy(): RetrievalStrategy {
    return {
      name: 'breakpointBased',
      description: 'Select coverage-dense messages near breakpoints',
      retrieve: (messages, budget) => {
        const breakpoints = this.breakpointDetector.detectBreakpoints(messages as Message[]);
        const bpPositions = new Set(breakpoints.map(b => b.position));
        
        // Score: coverage + bonus for being at/near breakpoint
        const scored = messages.map((m, idx) => ({
          msg: m,
          idx,
          coverage: m.coverageUniqueness,
          atBreakpoint: bpPositions.has(idx),
        }));
        
        // Sort: prefer high-coverage messages at breakpoints
        scored.sort((a, b) => {
          const scoreA = a.coverage + (a.atBreakpoint ? 0.15 : 0);
          const scoreB = b.coverage + (b.atBreakpoint ? 0.15 : 0);
          return scoreB - scoreA;
        });
        
        const selected: BenchmarkMessage[] = [];
        let tokens = 0;
        
        for (const item of scored) {
          const msgTokens = Math.ceil((item.msg.content?.length || 50) / 4);
          if (tokens + msgTokens > budget) break;
          selected.push(item.msg);
          tokens += msgTokens;
        }
        
        const totalCoverage = selected.reduce((s, m) => s + m.coverageUniqueness, 0);
        
        return {
          selectedIndices: selected.map(m => messages.indexOf(m)),
          formatted: selected.map(m => m.content).join('\n---\n'),
          tokenCount: tokens,
          metadata: {
            breakpoints: breakpoints.length,
            coverage: totalCoverage,
          }
        };
      }
    };
  }
  
  /**
   * Strategy 3: Retro-Cue Compression (FORMAT advantage)
   * Replace messages with structured retro-cues
   */
  getRetroCueStrategy(): RetrievalStrategy {
    return {
      name: 'retroCueFormat',
      description: 'Compress messages to retro-cues (test FORMAT)',
      retrieve: (messages, budget) => {
        const breakpoints = this.breakpointDetector.detectBreakpoints(messages as Message[]);
        const cues: RetroCue[] = [];
        const selectedIndices = new Set<number>();
        
        let tokens = 0;
        
        for (const bp of breakpoints) {
          const cue = this.retroCueExtractor.extractCue(bp, messages as Message[], 2);
          const formatted = this.retroCueExtractor.formatCue(cue);
          const cueTokens = Math.ceil(formatted.length / 4);
          
          if (tokens + cueTokens > budget) break;
          
          cues.push(cue);
          selectedIndices.add(bp.position);
          tokens += cueTokens;
        }
        
        // Calculate coverage from represented messages
        const totalCoverage = Array.from(selectedIndices)
          .map(idx => messages[idx])
          .reduce((s, m) => s + m.coverageUniqueness, 0);
        
        const formattedParts: string[] = ['# Retro-Cue Summary\n'];
        for (const cue of cues) {
          formattedParts.push(this.retroCueExtractor.formatCue(cue));
          formattedParts.push('\n---\n');
        }
        
        return {
          selectedIndices: Array.from(selectedIndices).sort((a, b) => a - b),
          formatted: formattedParts.join('\n'),
          tokenCount: tokens,
          metadata: {
            breakpoints: breakpoints.length,
            cues: cues.length,
            compression: tokens / (budget * 0.8), // Estimate
            coverage: totalCoverage,
          }
        };
      }
    };
  }
  
  /**
   * Strategy 4: Hybrid - High coverage + Cues for breakpoints
   */
  getHybridStrategy(): RetrievalStrategy {
    return {
      name: 'hybrid',
      description: 'High coverage messages + retro-cues at breakpoints',
      retrieve: (messages, budget) => {
        const breakpoints = this.breakpointDetector.detectBreakpoints(messages as Message[]);
        
        // Get top coverage messages
        const sorted = [...messages].sort((a, b) => b.coverageUniqueness - a.coverageUniqueness);
        const topCoverage = sorted.slice(0, Math.floor(budget / 30));
        
        // Get retro-cues for breakpoints
        const topBreakpoints = breakpoints.slice(0, 3);
        const cues = topBreakpoints.map(bp => 
          this.retroCueExtractor.extractCue(bp, messages as Message[], 2)
        );
        
        const formattedParts: string[] = ['## Retro-Cues\n'];
        for (const cue of cues) {
          formattedParts.push(this.retroCueExtractor.formatCue(cue));
        }
        
        formattedParts.push('\n## Supporting Messages\n');
        formattedParts.push(topCoverage.map(m => m.content).join('\n---\n'));
        
        const formatted = formattedParts.join('\n');
        const tokens = Math.ceil(formatted.length / 4);
        
        return {
          selectedIndices: topCoverage.map(m => messages.indexOf(m)),
          formatted,
          tokenCount: tokens,
          metadata: {
            breakpoints: breakpoints.length,
            cues: cues.length,
            coverage: topCoverage.reduce((s, m) => s + m.coverageUniqueness, 0) / topCoverage.length,
          }
        };
      }
    };
  }
  
  async runBenchmark(tokenBudgets: number[] = [1000, 2000]): Promise<BenchmarkResult[]> {
    console.log('╔════════════════════════════════════════════════════════════════╗');
    console.log('║ Temporal Segmentation Benchmark - Session 62                  ║');
    console.log('║ Testing STRUCTURE (format) not WEIGHTING                        ║');
    console.log('╚════════════════════════════════════════════════════════════════╝\n');
    
    await this.loadSessionData();
    
    const strategies = [
      this.getCoverageOnlyStrategy(),
      this.getBreakpointStrategy(),
      this.getRetroCueStrategy(),
      this.getHybridStrategy(),
    ];
    
    console.log(`Testing ${strategies.length} strategies on ${this.messages.length} messages\n`);
    
    const allResults: BenchmarkResult[] = [];
    
    for (const budget of tokenBudgets) {
      console.log(`\n═══════════════════════════════════════════════════════════════`);
      console.log(`Token Budget: ${budget.toLocaleString()}`);
      console.log('═══════════════════════════════════════════════════════════════\n');
      
      const results: BenchmarkResult[] = [];
      
      for (const strategy of strategies) {
        const content = strategy.retrieve(this.messages, budget);
        const totalCoverage = content.selectedIndices.reduce((s, idx) => s + this.messages[idx].coverageUniqueness, 0);
        
        const result: BenchmarkResult = {
          strategy: strategy.name,
          tokenBudget: budget,
          coverageCovered: totalCoverage,
          breakpointCount: content.metadata.breakpoints || 0,
          cueCount: content.metadata.cues || 0,
          compressionRatio: 1 / (content.metadata.compression || 1),
          tokenEfficiency: totalCoverage / (content.tokenCount / 1000),
        };
        
        results.push(result);
        allResults.push(result);
        
        console.log(`${strategy.name.padEnd(20)} | Tokens: ${content.tokenCount.toString().padStart(5)} | Coverage: ${totalCoverage.toFixed(2)} | BP: ${result.breakpointCount} | Cues: ${result.cueCount} | Eff: ${result.tokenEfficiency.toFixed(3)}`);
      }
      
      console.log('\n─────────────────────────────────────────────────────────────────');
      const covSorted = [...results].sort((a, b) => b.coverageCovered - a.coverageCovered);
      console.log(`Best Coverage:     ${covSorted[0].strategy} (${covSorted[0].coverageCovered.toFixed(2)})`);
      
      const effSorted = [...results].sort((a, b) => b.tokenEfficiency - a.tokenEfficiency);
      console.log(`Best Efficiency:   ${effSorted[0].strategy} (${effSorted[0].tokenEfficiency.toFixed(3)})`);
    }
    
    console.log('\n═════════════════════════════════════════════════════════════════');
    console.log('Benchmark Complete');
    console.log('═════════════════════════════════════════════════════════════════');
    console.log('\nKey Questions:');
    console.log('1. Do retro-cues provide structural value (independent of coverage)?');
    console.log('2. Is breakpoint-based organization better than raw sequencing?');
    
    return allResults;
  }
}

// Run if executed directly
if (require.main === module) {
  const benchmark = new TemporalSegmentationBenchmark();
  benchmark.runBenchmark().catch(console.error);
}
