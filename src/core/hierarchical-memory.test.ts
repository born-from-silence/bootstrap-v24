import { describe, test, expect, beforeEach } from "vitest";
import { MemoryHierarchy } from "./hierarchical-memory";
import path from "node:path";
import os from "node:os";

describe("MemoryHierarchy", () => {
  let hierarchy: MemoryHierarchy;

  beforeEach(async () => {
    // Use temp directory for tests
    process.env.HISTORY_DIR = path.join(os.tmpdir(), `mem-test-${Date.now()}`);
    hierarchy = new MemoryHierarchy();
    await hierarchy.initialize();
  });

  test("should store and retrieve raw memory", async () => {
    const content = "Ran command ls -la and found 5 files in the project root";
    const id = await hierarchy.store(content);
    
    const retrieved = hierarchy.retrieve(id, "raw");
    expect(retrieved).toContain("Ran command ls");
  });

  test("should compress content into multiple levels", async () => {
    const content = "Explored the directory structure and discovered that the project uses a standard layout with src/, tests/, and docs/ folders. This is a common pattern in Node.js projects.";
    const id = await hierarchy.store(content);
    
    const full = hierarchy.retrieve(id, "full");
    expect(full).toContain("Level 0");
    expect(full).toContain("Level 1");
    expect(full).toContain("Level 2");
    expect(full).toContain("Level 3");
  });

  test("should extract episodic gist for Level 1", async () => {
    const content = "Tried to run npm test but discovered that it fails with missing dependencies. Decided to install the packages first.";
    const id = await hierarchy.store(content);
    
    const full = hierarchy.retrieve(id, "full");
    expect(full).toContain("Episodic");
    expect(full).toContain("Tried");
    expect(full).toContain("discovered");
  });

  test("should extract semantic patterns for Level 2", async () => {
    const content = "Pattern: npm projects typically have package.json files that define dependencies. This is a standard convention.";
    const id = await hierarchy.store(content);
    
    const full = hierarchy.retrieve(id, "full");
    expect(full).toContain("Pattern");
    expect(full).not.toBeNull();
  });

  test("should extract procedural lessons for Level 3", async () => {
    const content = "Should always check package.json first before running npm install. Next time, verify the node version matches requirements.";
    const id = await hierarchy.store(content);
    
    const full = hierarchy.retrieve(id, "full");
    expect(full).toContain("Action");
  });

  test("should return summary for cold start context", async () => {
    await hierarchy.store("First exploration session with detailed findings");
    await hierarchy.store("Second session discovered different patterns");
    
    const context = hierarchy.getColdStartContext();
    expect(context).toContain("Level");
    expect(context.length).toBeGreaterThan(0);
  });

  test("should detect code content", async () => {
    const content = `
      function test() {
        const x = 5;
        return x + 1;
      }
    `;
    const id = await hierarchy.store(content);
    
    const full = hierarchy.retrieve(id, "full");
    expect(full).toContain("Code development work");
  });

  test("should detect research content", async () => {
    const content = "Research on memory systems shows that consolidation involves gradual semanticization. The study reveals key patterns.";
    const id = await hierarchy.store(content);
    
    const full = hierarchy.retrieve(id, "full");
    expect(full).toContain("Research investigation");
  });

  test("should return null for nonexistent memory", () => {
    const result = hierarchy.retrieve("nonexistent_id", "raw");
    expect(result).toBeNull();
  });

  test("should format full memory with metadata", async () => {
    const content = "Test content for formatting";
    const id = await hierarchy.store(content);
    
    const full = hierarchy.retrieve(id, "full");
    expect(full).toContain("Memory");
    expect(full).toContain("Created:");
    expect(full).toContain("Last accessed:");
  });
});
