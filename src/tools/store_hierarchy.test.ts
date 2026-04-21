import { describe, it, expect, beforeAll } from "vitest";
import {
  storeHierarchy,
  getHierarchyContext,
  retrieveHierarchy,
} from "./store_hierarchy";

describe("Hierarchy Store Tool", () => {
  beforeAll(async () => {});

  it("should store content and return an id", async () => {
    const content = "Test memory content about implementing a feature";
    const id = await storeHierarchy(content);
    
    expect(id).toBeTruthy();
    expect(id.startsWith("mem_")).toBe(true);
  });

  it("should retrieve stored content in summary mode", async () => {
    const content = "Pattern: Functions should handle errors gracefully";
    const id = await storeHierarchy(content, "test_retrieve");
    
    const summary = await retrieveHierarchy(id, "summary");
    
    expect(summary).toBeTruthy();
  });

  it("should retrieve raw content", async () => {
    const content = "Raw test content";
    const id = await storeHierarchy(content, "test_raw");
    
    const raw = await retrieveHierarchy(id, "raw");
    
    expect(raw).toBeTruthy();
    expect(raw).toContain("Raw test content");
  });

  it("should return cold start context", async () => {
    // Store multiple memories
    await storeHierarchy("Action: Test procedural lesson", "test_1");
    await storeHierarchy("Pattern: Test semantic pattern", "test_2");
    
    const context = await getHierarchyContext();
    
    expect(typeof context).toBe("string");
  });

  it("should compress content into levels", async () => {
    const content = `I discovered that error handling needs improvement.
    The system should check for null values.
    
    Pattern: Defensive programming prevents runtime errors.
    
    Action: Always validate inputs before processing.`;
    
    const id = await storeHierarchy(content, "test_levels");
    const full = await retrieveHierarchy(id, "full");
    
    expect(full).toBeTruthy();
    expect(full).toContain("Level");
  });
});
