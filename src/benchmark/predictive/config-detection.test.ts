import { describe, it, expect, beforeEach } from "vitest";
import { ConfigDetector, ConfigBoostStrategy } from "./config-detection";

describe("ConfigDetector", () => {
  let detector: ConfigDetector;

  beforeEach(() => {
    detector = new ConfigDetector(0.6);
  });

  it("should detect environment variables", () => {
    const result = detector.detect("API_KEY=secret123");
    expect(result.isConfig).toBe(true);
  });

  it("should detect database env variables", () => {
    const result = detector.detect("DATABASE_URL=postgres://host/db");
    expect(result.isConfig).toBe(true);
  });

  it("should not detect operational content", () => {
    const result = detector.detect("Fixed the login bug today");
    expect(result.isConfig).toBe(false);
  });
});

describe("ConfigBoostStrategy", () => {
  it("should exist and be constructible", () => {
    const strategy = new ConfigBoostStrategy();
    expect(strategy.name).toBe("config_boost");
  });
});
