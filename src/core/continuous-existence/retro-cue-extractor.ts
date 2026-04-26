/**
 * Retro-Cue Extractor - Task Resumption Handles
 * 
 * Based on:
 * - Working memory retro-cue research: cues enable targeted retrieval
 * - Task interruption: resumption requires task context + current state + next steps
 * - Archive finding aids: provide context and structure
 * 
 * Extracts structured "retro-cues" from breakpoint messages that enable
cold-start task resumption.
 */

import type { Message, Breakpoint } from './breakpoint-detector';

export interface RetroCue {
  breakpointId: string;
  position: number;
  
  // Task resumption components
  taskContext: {
    goal: string;
    domain: string;
    prerequisites: string[];
  };
  
  currentState: {
    completedSteps: string[];
    activeWork: string;
    blocks?: string;
  };
  
  nextSteps: {
    explicit: string[];
    inferred: string[];
  };
  
  // Navigation hints
  relatedConcepts: string[];
  timestamp: number;
  tokenEstimate: number;
}

export interface ExtractionConfig {
  maxCueTokens: number;
  extractNextSteps: boolean;
  inferMissing: boolean;
}

export const DEFAULT_EXTRACTION_CONFIG: ExtractionConfig = {
  maxCueTokens: 150,
  extractNextSteps: true,
  inferMissing: true,
};

export class RetroCueExtractor {
  private config: ExtractionConfig;
  
  constructor(config: Partial<ExtractionConfig> = {}) {
    this.config = { ...DEFAULT_EXTRACTION_CONFIG, ...config };
  }
  
  /**
   * Extract retro-cue from breakpoint and surrounding context
   */
  extractCue(breakpoint: Breakpoint, messages: Message[], windowSize: number = 3): RetroCue {
    const startIdx = Math.max(0, breakpoint.position - windowSize);
    const endIdx = Math.min(messages.length, breakpoint.position + windowSize + 1);
    const context = messages.slice(startIdx, endIdx);
    
    const contentThread = context.map(m => m.content || '').join(' ');
    const reasoningThread = context
      .filter(m => m.reasoning_content)
      .map(m => m.reasoning_content || '')
      .join(' ');
    
    return {
      breakpointId: breakpoint.messageId,
      position: breakpoint.position,
      taskContext: this.extractTaskContext(contentThread, reasoningThread),
      currentState: this.extractCurrentState(contentThread, reasoningThread, breakpoint.type),
      nextSteps: this.extractNextSteps(contentThread, reasoningThread, breakpoint.type),
      relatedConcepts: breakpoint.concepts,
      timestamp: breakpoint.timestamp,
      tokenEstimate: this.estimateTokens(contentThread, reasoningThread),
    };
  }
  
  private extractTaskContext(content: string, reasoning: string): RetroCue['taskContext'] {
    const combined = content + ' ' + reasoning;
    
    // Extract goal
    const goalMatch = combined.match(/(?:goal|objective|task|aim)\s+(?:is\s+)?(?:to\s+)?([^.;]+)/i) ||
                      combined.match(/(?:we|I)\s+(?:need|should|will)\s+(?:to\s+)?([^.;]+)/i);
    const goal = goalMatch ? goalMatch[1].trim().slice(0, 100) : 'unknown task';
    
    // Detect domain
    let domain = 'general';
    if (/\b(?:api|database|jwt|oauth|endpoint|json|http)\b/i.test(combined)) {
      domain = 'technical';
    } else if (/\b(?:design|plan|architecture|structure)\b/i.test(combined)) {
      domain = 'planning';
    } else if (/\b(?:benchmark|test|validate|verify)\b/i.test(combined)) {
      domain = 'validation';
    }
    
    // Extract prerequisites
    const prerequisites: string[] = [];
    const prereqMatches = combined.match(/(?:requires?|needs?|prerequisite)\s+([^.;]+)/gi);
    if (prereqMatches) {
      prereqMatches.forEach(m => {
        const cleaned = m.replace(/(?:requires?|needs?|prerequisite)/i, '').trim();
        if (cleaned.length > 5) prerequisites.push(cleaned.slice(0, 80));
      });
    }
    
    return { goal: goal.slice(0, 150), domain, prerequisites: prerequisites.slice(0, 5) };
  }
  
  private extractCurrentState(
    content: string,
    reasoning: string,
    breakpointType: Breakpoint['type']
  ): RetroCue['currentState'] {
    const combined = content + ' ' + reasoning;
    
    // Completed steps
    const completedSteps: string[] = [];
    const completeMatches = combined.match(/\b(?:completed|finished|done|built|implemented|fixed)\s+([^.;]+)/gi);
    if (completeMatches) {
      completeMatches.forEach(m => {
        const cleaned = m.replace(/\b(?:completed|finished|done|built|implemented|fixed)\b/gi, '').trim();
        if (cleaned.length > 5) completedSteps.push(cleaned.slice(0, 60));
      });
    }
    
    // Active work
    const activeMatch = combined.match(/\b(?:currently|now|working on|focusing on)\s+([^.;]+)/i) ||
                        combined.match(/\b(\w+ing\s+(?:the|a|an)\s+[^.;]+)/i);
    const activeWork = activeMatch ? activeMatch[1].slice(0, 100).trim() : 'Unknown active work';
    
    // Blocks (if uncertainty/completion breakpoint)
    let blocks: string | undefined;
    if (breakpointType === 'uncertainty' || /blocked|stuck|error|issue|problem|fail/i.test(combined)) {
      const blockMatch = combined.match(/\b(?:blocked by|stuck on|error with|issue with)\s+([^.;]+)/i) ||
                          combined.match(/\b(?:can't|cannot|unable to|fails?)\s+([^.;]+)/i);
      if (blockMatch) {
        blocks = blockMatch[1].slice(0, 100).trim();
      }
    }
    
    return {
      completedSteps: completedSteps.slice(0, 5),
      activeWork,
      blocks,
    };
  }
  
  private extractNextSteps(
    content: string,
    reasoning: string,
    breakpointType: Breakpoint['type']
  ): RetroCue['nextSteps'] {
    const combined = content + ' ' + reasoning;
    const explicit: string[] = [];
    const inferred: string[] = [];
    
    // Explicit next steps
    const nextMatches = combined.match(/\b(?:next|then)\s*,?\s*(?:we|I)\s*(?:will|should|need to|can)?\s*([^.;]+)/gi);
    if (nextMatches) {
      nextMatches.forEach(m => {
        const cleaned = m.replace(/\b(?:next|then)\b/gi, '').trim();
        if (cleaned.length > 5) explicit.push(cleaned.slice(0, 80));
      });
    }
    
    // Future tense markers
    const futureMatches = combined.match(/\b(?:will|plan to|going to)\s+(\w+(?:\s+\w+){1,8})/gi);
    if (futureMatches) {
      futureMatches.forEach(m => {
        explicit.push(m.slice(0, 80));
      });
    }
    
    // Inferred from context
    if (this.config.inferMissing && explicit.length < 2) {
      // If we see "wait" or "actually" at uncertainty breakpoint, inference = resolve blocker
      if (breakpointType === 'uncertainty') {
        inferred.push('Resolve identified blocker');
        inferred.push('Continue previous task path');
      }
      // If completion, inference = pick up next task
      if (breakpointType === 'completion') {
        inferred.push('Identify next task segment');
        inferred.push('Review task progress');
      }
    }
    
    return { explicit: [...new Set(explicit)].slice(0, 5), inferred: inferred.slice(0, 3) };
  }
  
  private estimateTokens(content: string, reasoning: string): number {
    // ~4 chars per token
    const total = content.length + reasoning.length;
    return Math.ceil(total / 4);
  }
  
  /**
   * Format retro-cue into prompt-safe string
   */
  formatCue(cue: RetroCue): string {
    const parts: string[] = [];
    
    parts.push(`## Task Context`);
    parts.push(`Goal: ${cue.taskContext.goal}`);
    parts.push(`Domain: ${cue.taskContext.domain}`);
    if (cue.taskContext.prerequisites.length > 0) {
      parts.push(`Prerequisites: ${cue.taskContext.prerequisites.join(', ')}`);
    }
    
    parts.push(`\n## Current State`);
    if (cue.currentState.completedSteps.length > 0) {
      parts.push(`Completed: ${cue.currentState.completedSteps.slice(0, 3).join('; ')}`);
    }
    parts.push(`Active: ${cue.currentState.activeWork}`);
    if (cue.currentState.blocks) {
      parts.push(`BLOCKER: ${cue.currentState.blocks}`);
    }
    
    parts.push(`\n## Next Steps`);
    const allSteps = [...cue.nextSteps.explicit, ...cue.nextSteps.inferred].slice(0, 4);
    if (allSteps.length > 0) {
      parts.push(allSteps.join('; '));
    } else {
      parts.push('(determine from context)');
    }
    
    parts.push(`\n## Key Terms`);
    parts.push(cue.relatedConcepts.slice(0, 8).join(', '));
    
    return parts.join('\n');
  }
}
