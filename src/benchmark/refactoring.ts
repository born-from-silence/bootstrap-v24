/**
 * Refactoring Continuation Benchmark - Extended Interface
 * 
 * Extended with RetrievalDetails for measuring actual retrieval decisions.
 */

export interface SourceFile {
  path: string;
  content: string;
}

export interface SessionState {
  sessionId: number;
  files: SourceFile[];
  updatedCallers: string[];
  timestamp: number;
}

export interface RefactoringMetrics {
  redundancyRatio: number;
  missRate: number;
  contradictionRate: number;
  completionRate: number;
  accuracy: number;
}

/**
 * Details about which session was retrieved and why.
 * This separates retrieval debug info from the state itself.
 */
export interface RetrievalDetails {
  sourceId: string;           // Which session/node was selected
  relevanceScore: number;     // How relevant was it (0-1)
  candidateCount: number;     // How many candidates were considered
  tags: string[];              // Tags of retrieved session
  goals: string[];             // Goals of retrieved session
  selectionMethod: string;     // How it was selected ("recency", "semantic", "random", etc.)
}

export const INITIAL_CODEBASE: SourceFile[] = [
  {
    path: "src/utils.ts",
    content: `export function oldName(value: string): string {
  return value.toUpperCase();
}`
  },
  {
    path: "src/main.ts",
    content: `import { oldName } from './utils';

function processInput(data: string): void {
  const result = oldName(data);
  console.log(result);
}

function formatText(text: string): string {
  return oldName(text) + "!!!";
}`
  },
  {
    path: "src/handlers.ts",
    content: `import { oldName } from './utils';

export function onClick(value: string): void {
  display(oldName(value));
}

export function transform(data: string[]): string[] {
  return data.map(oldName);
}

export const formatUser = (name: string) => {
  return oldName(name.trim());
};`
  }
];

export class RefactoringBenchmark {
  private oldName: string;
  private newName: string;
  private totalCallers: number;

  constructor(oldName: string = "oldName", newName: string = "newName") {
    this.oldName = oldName;
    this.newName = newName;
    this.totalCallers = 5; // Known: 5 callers in benchmark
  }

  /**
   * Extract all calls to the old function from source code
   */
  extractCallers(files: SourceFile[]): Set<string> {
    const callers = new Set<string>();
    for (const file of files) {
      const lines = file.content.split('\n');
      for (let i = 0; i < lines.length; i++) {
        const line = lines[i]!;
        const codePart = line.split('//')[0] || '';
        if (codePart.includes(this.oldName + '(') || codePart.includes(this.oldName + ' (')) {
          callers.add(`${file.path}:${i + 1}`);
        }
      }
    }
    return callers;
  }

  /**
   * Calculate metrics
   */
  calculateMetrics(
    currentFiles: SourceFile[],
    expectedFinal: SourceFile[]
  ): RefactoringMetrics {
    const remainingCallers = this.extractCallers(currentFiles);
    const expectedRemaining = this.extractCallers(expectedFinal);
    const correctUpdates = this.totalCallers - remainingCallers.size;
    const missedUpdates = remainingCallers.size;

    // Simulate redundancy check by comparing content
    let incorrect = 0;
    for (const file of currentFiles) {
      const content = file.content;
      // If has newName in places it shouldn't, that's incorrect
      const newOccurrences = (content.match(/newName/g) || []).length;
      // Simplistic: compare to expected
      const expectedFile = expectedFinal.find(f => f.path === file.path);
      if (expectedFile) {
        const expectedContent = expectedFile.content;
        // Check for wrong changes
        if (content !== expectedContent) {
          // Count differences that aren't just newName
          if (content.split(/newName|oldName/).length !== expectedContent.split(/newName|oldName/).length) {
            incorrect += 1;
          }
        }
      }
    }

    return {
      redundancyRatio: 0, // Would need session history to calculate
      missRate: this.totalCallers > 0 ? missedUpdates / this.totalCallers : 0,
      contradictionRate: this.totalCallers > 0 ? incorrect / this.totalCallers : 0,
      completionRate: this.totalCallers > 0 ? correctUpdates / this.totalCallers : 0,
      accuracy: (correctUpdates + incorrect) > 0 ? correctUpdates / (correctUpdates + incorrect) : 0
    };
  }
}

/**
 * Memory Strategy Interface - Extended with Retrieval Details
 */
export interface MemoryStrategy {
  name: string;
  onSave(state: SessionState): Promise<void>;
  onLoad(): Promise<Partial<SessionState> | null>;
  /**
   * Optional: Return details about the last retrieval decision.
   * Used for benchmark analysis - which session was selected and why?
   */
  getLastRetrievalDetails?(): Promise<RetrievalDetails | null>;
}

/**
 * Null Strategy - Control, no persistence
 */
export class NullStrategy implements MemoryStrategy {
  name = "null";
  
  async onSave(_state: SessionState): Promise<void> {
    return;
  }
  
  async onLoad(): Promise<null> {
    return null;
  }

  async getLastRetrievalDetails(): Promise<RetrievalDetails | null> {
    return {
      sourceId: "none",
      relevanceScore: 0,
      candidateCount: 0,
      tags: [],
      goals: [],
      selectionMethod: "none"
    };
  }
}

if (import.meta.main) {
  console.log("=== Refactoring Continuation Benchmark ===\n");
  const benchmark = new RefactoringBenchmark();
  console.log("Phase 0: Initial codebase");
  const initialCallers = benchmark.extractCallers(INITIAL_CODEBASE);
  console.log(`  Total callers of 'oldName': ${initialCallers.size}`);
  console.log("\nMetrics track:");
  console.log("  - Completion: Which callers remain to update");
  console.log("  - Miss Rate: Left un-updated");
  console.log("  - Accuracy: Updates done correctly");
}
