import { describe, test, expect } from "vitest";
import { capsulePlugin } from "./capsule";

describe("Capsule Tool", () => {
  test("capsule interface is properly defined", () => {
    expect(capsulePlugin.definition.type).toBe("function");
    expect(capsulePlugin.definition.function.name).toBe("context_capsule");
  });
  
  test("stats action returns expected format", async () => {
    const result = await capsulePlugin.execute({
      action: "stats"
    } as any);
    
    // Should return a string, even if no capsules exist
    expect(typeof result).toBe("string");
  });
});
