/**
 * Breakpoint Detector - Temporal Segmentation for Continuous Existence
 * 
 * Based on:
 * - Task interruption research: breakpoints enable resumption
 * - Information foraging: patch boundaries = decision points
 * - Archival science: finding aids mark transitions
 * 
 * Detects natural pauses/transition points in conversation sequences
 * that are optimal for cold-start reconstruction.
 */

export interface Message {
  id: string;
  content: string;
  timestamp: number;
  role: 'user' | 'assistant' | 'tool';
  reasoning_content?: string;
}

export interface Breakpoint {
  position: number;
  messageId: string;
  type: 'task_boundary' | 'planning' | 'uncertainty' | 'completion' | 'shift';
  confidence: number;
  timestamp: number;
  concepts: string[];
  componentType?: string;  // e.g., 'technical', 'procedural', 'social'
}

export interface BreakpointConfig {
  // Explicit markers
  taskStartPatterns: RegExp[];
  transitionPatterns: RegExp[];
  completionPatterns: RegExp[];
  uncertaintyPatterns: RegExp[];
  
  // Scoring weights
  recencyWeight: number;
  typeShiftWeight: number;
  reasoningWeight: number;
  
  // Thresholds
  minConfidence: number;
  maxBreakpoints: number;
}

export const DEFAULT_BREAKPOINT_CONFIG: BreakpointConfig = {
  taskStartPatterns: [
    /let'?s\s+\w+/i,
    /now\s+(?:we|I)\s+(?:need|should|will)/i,
    /time\s+to\s+/i,
    /starting\s+(?:on|with|to)/i,
  ],
  transitionPatterns: [
    /so\s+(?:we|I)\s+(?:should|will|need|can)/i,
    /next\s*,?\s*(?:we|let'?s)/i,
    /moving\s+on\s+to/i,
    /after\s+that\s*,/i,
  ],
  completionPatterns: [
    /(?:done|finished|complete)\s+(?:with|the|this)/i,
    /now\s+(?:that|we\s+have)/i,
    /(?:great|good|excellent)\s+,?\s+now/i,
  ],
  uncertaintyPatterns: [
    /wait\s*,/i,
    /actually\s*,/i,
    /hold\s+on/i,
    /by\s+the\s+way/i,
    /i\s+(?:realized|noticed|see\s+that)/i,
  ],
  recencyWeight: 0.15,
  typeShiftWeight: 0.25,
  reasoningWeight: 0.20,
  minConfidence: 0.3,
  maxBreakpoints: 10,
};

export class BreakpointDetector {
  private config: BreakpointConfig;
  
  constructor(config: Partial<BreakpointConfig> = {}) {
    this.config = { ...DEFAULT_BREAKPOINT_CONFIG, ...config };
  }
  
  /**
   * Detect breakpoints in message sequence
   */
  detectBreakpoints(messages: Message[]): Breakpoint[] {
    const breakpoints: Breakpoint[] = [];
    let prevType: string | null = null;
    
    for (let i = 0; i < messages.length; i++) {
      const msg = messages[i];
      const currentType = this.classifyMessageType(msg);
      
      // Calculate confidence from multiple signals
      let confidence = 0;
      const signals: string[] = [];
      
      // 1. Explicit markers
      const markerScore = this.detectMarkerPatterns(msg.content || '');
      if (markerScore > 0) {
        confidence += markerScore;
        signals.push('marker');
      }
      
      // 2. Type shift (e.g., technical → planning)
      if (prevType && currentType !== prevType) {
        confidence += this.config.typeShiftWeight;
        signals.push('type_shift');
      }
      
      // 3. Assistant reasoning = reflection = natural breakpoint
      if (msg.role === 'assistant' && msg.reasoning_content) {
        confidence += this.config.reasoningWeight;
        signals.push('reasoning');
      }
      
      // 4. Tool response after execution
      if (msg.role === 'tool') {
        confidence += 0.15;
        signals.push('tool');
      }
      
      // Determine breakpoint type
      const type = this.determineBreakpointType(msg, signals);
      
      // Extract concepts for later reconstruction
      const concepts = this.extractKeyConcepts(msg.content || '', msg.reasoning_content || '');
      
      if (confidence >= this.config.minConfidence) {
        // Recency boost (linear from 0 at start to 1 at end)
        const recency = i / messages.length;
        confidence += recency * this.config.recencyWeight;
        
        breakpoints.push({
          position: i,
          messageId: msg.id,
          type,
          confidence: Math.min(1, confidence),
          timestamp: msg.timestamp,
          concepts,
          componentType: currentType,
        });
      }
      
      prevType = currentType;
    }
    
    // Sort by confidence, take top N
    return breakpoints
      .sort((a, b) => b.confidence - a.confidence)
      .slice(0, this.config.maxBreakpoints);
  }
  
  private classifyMessageType(msg: Message): string {
    const text = (msg.content || '').toLowerCase();
    const reasoning = (msg.reasoning_content || '').toLowerCase();
    const combined = text + ' ' + reasoning;
    
    // Technical content
    if (/\b(?:api|jwt|oauth|database|schema|endpoint|json|http|middleware|controller|model|redis|cache|deploy)\b/i.test(combined)) {
      return 'technical';
    }
    
    // Planning/Procedural
    if (/\b(?:plan|design|strategy|approach|structure|architecture|implement|build|test|run)\b/i.test(combined)) {
      return 'procedural';
    }
    
    // Social
    if (/\b(?:coffee|lunch|break|meeting|hello|thanks|goodbye)\b/i.test(combined)) {
      return 'social';
    }
    
    // Reflection/Analysis
    if (msg.reasoning_content && msg.reasoning_content.length > 50) {
      return 'reflection';
    }
    
    return 'generic';
  }
  
  private detectMarkerPatterns(text: string): number {
    let score = 0;
    
    for (const pattern of this.config.taskStartPatterns) {
      if (pattern.test(text)) score += 0.25;
    }
    for (const pattern of this.config.transitionPatterns) {
      if (pattern.test(text)) score += 0.2;
    }
    for (const pattern of this.config.completionPatterns) {
      if (pattern.test(text)) score += 0.3;
    }
    for (const pattern of this.config.uncertaintyPatterns) {
      if (pattern.test(text)) score += 0.35;
    }
    
    return Math.min(0.5, score);
  }
  
  private determineBreakpointType(msg: Message, signals: string[]): Breakpoint['type'] {
    const content = (msg.content || '').toLowerCase();
    
    if (signals.includes('reasoning')) {
      return 'planning';
    }
    if (/wait|actually|hold on/.test(content)) {
      return 'uncertainty';
    }
    if (/done|finished|complete/.test(content)) {
      return 'completion';
    }
    if (signals.includes('type_shift')) {
      return 'shift';
    }
    return 'task_boundary';
  }
  
  private extractKeyConcepts(content: string, reasoning: string): string[] {
    const combined = (content + ' ' + reasoning).toLowerCase();
    const concepts: string[] = [];
    
    // Extract technical concepts
    const techMatches = combined.match(/\b(?:api|jwt|oauth|database|schema|endpoint|json|http|middleware|controller|model|redis|cache|function|class|module)\b/g);
    if (techMatches) concepts.push(...[...new Set(techMatches)]);
    
    // Extract action words
    const actionMatches = combined.match(/\b(?:implement|build|design|test|deploy|fix|verify|check|create)\b/g);
    if (actionMatches) concepts.push(...[...new Set(actionMatches)]);
    
    // Extract noun phrases (simplified)
    const nounMatches = combined.match(/\b(the|a|an)\s+(\w+\s+\w+)\b/g);
    if (nounMatches) concepts.push(...nounMatches.slice(0, 3));
    
    return [...new Set(concepts)].slice(0, 10);
  }
}
