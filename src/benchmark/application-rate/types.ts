/**
 * Application Rate Benchmark Types
 * 
 * Tests the hypothesis: "Memory format affects application rate 
 * even when relevance is equal."
 */

/** Different formats of retrieved memory content */
export type MemoryFormat = "full_session" | "insight_capsule" | "l3_abstraction" | "keyword_summary";

/** A memory item in a specific format */
export interface FormattedMemory {
  id: string;
  format: MemoryFormat;
  content: string;
  /** Relevance score to current task (0-1) */
  relevance: number;
  /** Where this came from */
  source: string;
}

/** Simulated decision point where memory could affect behavior */
export interface DecisionPoint {
  id: string;
  description: string;
  /** Which path to take (indexed into availablePaths) */
  availablePaths: string[];
  /** Index of the optimal path (what a perfect agent would choose) */
  optimalPathIndex: number;
  /** Which tags make someone choose correctly */
  helpfulTags: string[];
}

/** Result of applying a memory at a decision point */
export interface ApplicationResult {
  decisionPoint: string;
  chosenPath: number;
  optimalPath: number;
  /** Did the memory change the choice (for better or worse)? */
  changedChoice: boolean;
  /** Did the memory improve the choice? */
  improvedChoice: boolean;
  /** How long did "processing" take (simulated) */
  processingTimeMs: number;
}

/** Metrics for a single memory format across multiple decisions */
export interface FormatMetrics {
  format: MemoryFormat;
  totalDecisions: number;
  changesMade: number;
  improvements: number;
  degradation: number;
  noChange: number;
  /** changesMade / totalDecisions */
  applicationRate: number;
  /** improvements / changesMade (or 0 if no changes) */
  effectivenessRate: number;
  /** improvements / totalDecisions */
  overallSuccessRate: number;
  averageProcessingTimeMs: number;
}

/** Comparison of all formats on the same decision sequence */
export interface FormatComparison {
  decisions: DecisionPoint[];
  results: Map<MemoryFormat, FormatMetrics>;
  /** Which format performed best? */
  bestFormat?: MemoryFormat;
  /** Statistical summary */
  significanceNotes: string[];
}
