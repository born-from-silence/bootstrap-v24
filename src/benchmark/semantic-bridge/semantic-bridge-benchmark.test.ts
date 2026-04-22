/**
 * Semantic Bridge Benchmark: Session 22 Navigation Test
 */

import { describe, it, expect } from "vitest";
import { SemanticBridge } from "../../core/semantic-bridge";

describe("Semantic Bridge Benchmark", () => {
  it("should bridge from auth query to JWT memory", () => {
    const bridge = new SemanticBridge();
    
    // Simulate Session 22 context
    const messages = [
      { id: "m1", text: "We should implement JWT authentication" },
      { id: "m2", text: "JWT uses RS256 algorithm" },
      { id: "m3", text: "token security needs rotation" },
      { id: "m4", text: "The weather today is sunny" },
      { id: "m5", text: "JWT RS256 implementation complete" },
    ];
    
    for (const msg of messages) {
      bridge.learnFromMessage(msg.id, bridge.extractConcepts(msg.text));
    }
    
    // User query with vague term
    const related = bridge.findRelatedMessages("did we discuss auth?", 5);
    
    // Should find JWT-related messages
    const foundJwt = related.some(r => 
      r.messageId === "m2" || r.messageId === "m5"
    );
    expect(foundJwt).toBe(true);
  });

  it("should show spreading activation across multiple hops", () => {
    const bridge = new SemanticBridge({
      maxSpreadDepth: 3,
      spreadDecay: 0.7,
      minAssociationStrength: 0.1,
    });
    
    // Build chain: auth -> secure -> RS256 -> JWT
    bridge.learnFromMessage("m1", bridge.extractConcepts("auth requires secure"));
    bridge.learnFromMessage("m2", bridge.extractConcepts("RS256 is secure"));
    bridge.learnFromMessage("m3", bridge.extractConcepts("JWT uses RS256"));
    
    const results = bridge.query("auth", 10);
    
    // Should reach jwt via spreading
    expect(results.has("jwt")).toBe(true);
  });

  it("should not retrieve unrelated content", () => {
    const bridge = new SemanticBridge();
    
    bridge.learnFromMessage("auth_msg", bridge.extractConcepts("JWT uses RS256"));
    bridge.learnFromMessage("weather", bridge.extractConcepts("Weather is sunny"));
    
    const related = bridge.findRelatedMessages("auth", 10);
    
    const hasWeather = related.some(r => r.messageId === "weather");
    expect(hasWeather).toBe(false);
  });
});
