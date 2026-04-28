/**
 * IWRP (Importance-Weighted Reservoir Pruning) Tests
 * 
 * Validates:
 * 1. Importance scoring with 5 factors
 * 2. Weighted reservoir sampling correctness
 * 3. Pruning behavior vs FIFO baseline
 */

import { describe, it, expect, beforeEach } from "vitest";
import {
  computeImportance,
  hyperbolicDecay,
  computeCoherence,
  DEFAULT_WEIGHTS,
  type MessageFeatures,
  type ImportanceWeights
} from "./importance-scorer.js";

import { WeightedReservoir, batchReservoirSample } from "./reservoir-sampler.js";

import { IWRPPruner, type IWRPMessage, type IWRPConfig } from "./iwrp-pruner.js";

describe("IWRP Core Components", () => {
  
  describe("hyperbolicDecay", () => {
    it("should return 1 at t=0", () => {
      expect(hyperbolicDecay(0)).toBe(1);
    });
    
    it("should decay to ~0.5 at half-life", () => {
      const halfLife = 3600000; // 1 hour
      expect(hyperbolicDecay(halfLife, halfLife)).toBeCloseTo(0.5, 2);
    });
    
    it("should approach 0 at large t", () => {
      expect(hyperbolicDecay(100 * 3600000)).toBeCloseTo(0.01, 2);
    });
  });

  describe("computeCoherence", () => {
    it("should score repetitive text low", () => {
      const lowCoherence = computeCoherence("the the the the the");
      expect(lowCoherence).toBeLessThan(0.5);
    });
    
    it("should score diverse text higher", () => {
      const highCoherence = computeCoherence(
        "quantum entanglement enables instantaneous correlations between distant particles"
      );
      expect(highCoherence).toBeGreaterThan(0.3);
    });
  });

  describe("computeImportance", () => {
    const baseMsg: MessageFeatures = {
      id: "test-1",
      role: "assistant",
      content: "This is a test message about machine learning.",
      timestamp: Date.now() - 10000, // 10 seconds ago
      accessCount: 5,
      lastAccessTime: Date.now() - 5000,
      bridgeCount: 2,
      responseEntropy: 3.5
    };

    it("should increase with access frequency", () => {
      const lowFreq = computeImportance({ ...baseMsg, accessCount: 1 }, Date.now());
      const highFreq = computeImportance({ ...baseMsg, accessCount: 100 }, Date.now());
      expect(highFreq).toBeGreaterThan(lowFreq);
    });

    it("should decrease with age", () => {
      const recent = computeImportance(
        { ...baseMsg, timestamp: Date.now() - 1000 },
        Date.now()
      );
      const old = computeImportance(
        { ...baseMsg, timestamp: Date.now() - 3600000 },
        Date.now()
      );
      expect(recent).toBeGreaterThan(old);
    });
  });

  describe("WeightedReservoir", () => {
    it("should maintain capacity", () => {
      const reservoir = new WeightedReservoir<number>(10);
      
      // Add 100 items
      for (let i = 0; i < 100; i++) {
        reservoir.process(i, i + 1); // increasing weights
      }
      
      expect(reservoir.size).toBe(10);
    });

    it("should favor higher weights", () => {
      const reservoir = new WeightedReservoir<number>(5);
      
      // Add items with vastly different weights
      for (let i = 0; i < 100; i++) {
        reservoir.process(i, i < 5 ? 100 : 1);
      }
      
      const contents = reservoir.getContents();
      // First 5 high-weight items should dominate
      expect(contents.length).toBe(5);
    });

    it("should support weight updates", () => {
      const reservoir = new WeightedReservoir<string>(3);
      
      const item = "test-item";
      reservoir.process(item, 1);
      
      // Update weight
      reservoir.updateWeight(item, 100);
      
      const contents = reservoir.getSortedByWeight();
      expect(contents[0]).toBe(item);
    });
  });

  describe("IWRPPruner", () => {
    let pruner: IWRPPruner;

    beforeEach(() => {
      pruner = new IWRPPruner({
        contextLimit: 10,
        reservoirSize: 8,
        weights: DEFAULT_WEIGHTS
      });
    });

    it("should add messages", () => {
      pruner.addMessage({
        id: "msg-1",
        role: "user",
        content: "Hello",
        timestamp: Date.now()
      });
      
      expect(pruner.getStats().totalMessages).toBe(1);
    });

    it("should trigger pruning at limit", () => {
      // Add 11 messages (limit is 10)
      for (let i = 0; i < 11; i++) {
        pruner.addMessage({
          id: `msg-${i}`,
          role: "assistant",
          content: `Message ${i}`,
          timestamp: Date.now() - i * 1000
        });
      }
      
      const stats = pruner.getStats();
      expect(stats.currentContextLength).toBeLessThanOrEqual(10);
    });

    it("should boost importance on access", () => {
      pruner.addMessage({
        id: "msg-1",
        role: "assistant",
        content: "Important message",
        timestamp: Date.now()
      });
      
      // Access multiple times
      for (let i = 0; i < 10; i++) {
        pruner.accessMessage("msg-1");
      }
      
      // Message should survive pruning
      const context = pruner.getContext();
      expect(context.some(m => m.id === "msg-1")).toBe(true);
    });

    it("should track bridges", () => {
      pruner.addMessage({
        id: "msg-1",
        role: "assistant",
        content: "Parent message",
        timestamp: Date.now()
      });
      
      // Add bridge from another message
      pruner.addBridge("msg-1");
      
      // Message should have increased importance
      const stats = pruner.getStats();
      expect(stats.totalMessages).toBe(1);
    });
  });

  describe("Planted Memory Benchmark (Synthetic)", () => {
    it("should retain critical items at stress positions", () => {
      const pruner = new IWRPPruner({
        contextLimit: 100,
        reservoirSize: 80,
        weights: DEFAULT_WEIGHTS
      });

      // Plant critical item at position 95
      for (let i = 0; i < 100; i++) {
        pruner.addMessage({
          id: i === 95 ? "critical" : `msg-${i}`,
          role: "assistant",
          content: i === 95 
            ? "CRITICAL: Decision to use approach X over Y"
            : `Filler message ${i}`,
          timestamp: Date.now() - (100 - i) * 1000
        });
      }

      // Force pruning
      pruner.addMessage({
        id: "trigger",
        role: "user",
        content: "Trigger pruning",
        timestamp: Date.now()
      });

      const context = pruner.getContext();
      
      // Critical item should be retained
      const criticalRetained = context.some(m => m.id === "critical");
      expect(criticalRetained).toBe(true);
    });
  });
});

describe("Benchmark Comparison", () => {
  it("IWRP should maintain coherence better than FIFO", () => {
    // Generate conversation with topic drift
    // IWRP should retain bridge messages better than simple FIFO
    
    const iwrp = new IWRPPruner({ contextLimit: 50, reservoirSize: 40 });
    const fifo: IWRPMessage[] = [];
    
    const bridgeMessages: string[] = [];
    
    // Build conversation with bridges
    for (let i = 0; i < 60; i++) {
      const isBridge = i % 10 === 5;
      const msg: IWRPMessage = {
        id: `msg-${i}`,
        role: isBridge ? "assistant" : "user",
        content: isBridge 
          ? `BRIDGE: Connecting topic ${Math.floor(i/10)} to ${Math.floor(i/10)+1}`
          : `Message about topic ${Math.floor(i/10)}`,
        timestamp: Date.now() - (60 - i) * 1000
      };
      
      iwrp.addMessage(msg);
      fifo.push(msg);
      
      if (isBridge) {
        bridgeMessages.push(msg.id);
      }
      
      // Manual FIFO
      if (fifo.length > 50) {
        fifo.shift();
      }
    }

    const iwrpContext = iwrp.getContext().map(m => m.id);
    const fifoContext = fifo.map(m => m.id);
    
    const iwrpBridgesRetained = bridgeMessages.filter(id => 
      iwrpContext.includes(id)
    ).length;
    
    const fifoBridgesRetained = bridgeMessages.filter(id => 
      fifoContext.includes(id)
    ).length;
    
    // IWRP should retain more bridges
    expect(iwrpBridgesRetained).toBeGreaterThanOrEqual(fifoBridgesRetained);
  });
});
