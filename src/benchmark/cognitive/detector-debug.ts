/**
 * Debug tool to understand detection scoring
 */
import { CognitiveCategoryDetector } from "./cognitive-categories";

const detector = new CognitiveCategoryDetector(0.5);

// Test cases
const testCases = [
  { content: "DATABASE_URL=postgres://localhost:5432/dev API_KEY=sk-abc123-secret PORT=8080", expected: "declarative" },
  { content: "Key Insight: The bottleneck is in retrieval. This shows that caching works.", expected: "episodic" },
  { content: "Our objective is to implement auth. The goal is role-based control.", expected: "procedural" },
  { content: "Must always validate inputs. Must never bypass security.", expected: "operational" },
];

console.log("=== Detection Debug ===");
for (const tc of testCases) {
  const result = detector.detect(tc.content);
  console.log(`\nContent: ${tc.content.substring(0, 50)}...`);
  console.log(`Expected: ${tc.expected}, Got: ${result.category}`);
  console.log(`Confidence: ${result.confidence.toFixed(3)}`);
  console.log(`IsCognitive: ${result.isCognitive}`);
  console.log(`Reason: ${result.reason}`);
}
