import { CognitiveCategoryDetector } from "./cognitive-categories";

// Test detection patterns
const testContent = "Policy: ALL auth changes REQUIRE security review before deployment.";
const detector = new CognitiveCategoryDetector(0.5);

const result = detector.detect(testContent);

console.log("=== POLICY DETECTION TEST ===");
console.log("Content:", testContent);
console.log("Detected category:", result.category);
console.log("Confidence:", result.confidence);
console.log("Boost:", result.boostMultiplier);

// Test with lower threshold
const detector2 = new CognitiveCategoryDetector(0.2);
const result2 = detector2.detect(testContent);
console.log("\nWith threshold 0.2:");
console.log("Detected category:", result2.category);
console.log("Confidence:", result2.confidence);

// Test if multiple patterns match
console.log("\n=== PATTERN MATCHING ANALYSIS ===");
const patterns = [
  { pattern: /\bmust\s+(?:always|never)\s+\w+/i, desc: "Must constraint" },
  { pattern: /\balways\s+(?:\w+\s+)?(?:before|after|when|validate|check|use)\b/i, desc: "Always constraint" },
  { pattern: /\b(?:constraint|restriction|limitation)\s*(?:is|:)\b/i, desc: "Constraint def" },
  { pattern: /\b(?:policy|rule|standard|guideline)\s*[:\-]?\s*\w+/i, desc: "Policy" },
];

let score = 0;
for (const p of patterns) {
  const matches = p.pattern.test(testContent);
  console.log(`${p.desc}: ${matches ? 'MATCH' : 'no match'}`);
  if (matches) score += 0.85;
}
console.log("\nTotal raw score:", score);
console.log("After normalize (/3):", Math.min(score/3, 1));
