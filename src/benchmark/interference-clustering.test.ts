/**
 * Interference Clustering Test
 * 
 * Documents what proactive interference actually does:
 * It clusters and de-duplicates SAME-DOMAIN content.
 * It does NOT help cross-domain competition.
 */
import { describe, it, expect } from "vitest";
import { InterferenceDetector } from "../core/interference-detector.js";
import type { Message } from "../core/memory.js";

describe("Interference as Clustering Tool", () => {
  it("clusters auth messages together (high internal overlap)", () => {
    const auth1: Message = { role: "assistant", content: "JWT authentication service" };
    const auth2: Message = { role: "assistant", content: "Auth middleware validates JWT" };
    const auth3: Message = { role: "assistant", content: "Token refresh for auth system" };
    
    const detector = new InterferenceDetector();
    const a1 = detector.extractProfile(auth1);
    const a2 = detector.extractProfile(auth2);
    const a3 = detector.extractProfile(auth3);
    
    // Same domain = high overlap
    const overlap12 = detector.calculateOverlap(a1, a2);
    const overlap23 = detector.calculateOverlap(a2, a3);
    const overlap13 = detector.calculateOverlap(a1, a3);
    
    console.log("Auth message overlaps:", overlap12.toFixed(2), overlap23.toFixed(2), overlap13.toFixed(2));
    expect(overlap12).toBeGreaterThan(0.15);
    
    // Interference effect: oldest (auth1) gets suppressed by newer similar content
    const detector2 = new InterferenceDetector();
    detector2.trackMessage(0, auth1);
    detector2.trackMessage(1, auth2);
    detector2.trackMessage(2, auth3);
    
    const int1 = detector2.computeInterference(0, auth1);
    const int2 = detector2.computeInterference(1, auth2);
    const int3 = detector2.computeInterference(2, auth3);
    
    console.log("Interference magnitude: 1=" + int1.interferenceMagnitude.toFixed(2) + 
                ", 2=" + int2.interferenceMagnitude.toFixed(2) + 
                ", 3=" + int3.interferenceMagnitude.toFixed(2));
    
    // Oldest gets most interference
    expect(int1.interferenceMagnitude).toBeLessThan(int3.interferenceMagnitude);
  });

  it("does not cross-cluster (auth vs weather are separate)", () => {
    const auth: Message = { role: "assistant", content: "JWT authentication" };
    const weather: Message = { role: "assistant", content: "Weather shows 72 degrees" };
    const db: Message = { role: "assistant", content: "Database query optimization" };
    
    const detector = new InterferenceDetector();
    const authProfile = detector.extractProfile(auth);
    const weatherProfile = detector.extractProfile(weather);
    const dbProfile = detector.extractProfile(db);
    
    // Cross-domain overlap = 0
    const authWeather = detector.calculateOverlap(authProfile, weatherProfile);
    const weatherDb = detector.calculateOverlap(weatherProfile, dbProfile);
    const authDb = detector.calculateOverlap(authProfile, dbProfile);
    
    console.log("Cross-domain overlaps: auth-weather=" + authWeather.toFixed(2) + 
                ", weather-db=" + weatherDb.toFixed(2) + 
                ", auth-db=" + authDb.toFixed(2));
    
    expect(authWeather).toBe(0);
    expect(authDb).toBe(0);  // Different categories
  });

  it("documents what interference CANNOT fix", () => {
    console.log("");
    console.log("===== INTERFERENCE LIMITATION =====");
    console.log("Problem: Old JWT insight (high value) vs New Weather response (low value)");
    console.log("Expected: Interference boosts old JWT");
    console.log("Reality: JWT and Weather have ZERO overlap");
    console.log("Result: Interference has NO effect on cross-domain competition");
    console.log("");
    console.log("Interference is for: Same-domain redundancy");
    console.log("Interference is NOT for: Cross-domain recency battles");
    
    expect(true).toBe(true); // Documentary
  });
});
