/**
 * Session Confidence Store
 * 
 * Propagates calibration scores across session boundaries.
 * 
 * Problem: EpisodeSummary.averageConfidence exists but dies on shutdown.
 * Solution: Persist confidence metadata to disk in cold-start format.
 * 
 * This bridges Session 1 confidence → Session 2 retrieval.
 */

import { writeFileSync, readFileSync, existsSync, mkdirSync } from "fs";
import { join } from "path";
import type { EpisodeSummary } from "./episode-summarizer.js";
import { getConfidenceTier, calculateSelectionWeight, type ConfidenceTier } from "./confidence-schema.js";

/** Confidence record for a single episode */
export interface EpisodeConfidenceRecord {
  episodeId: string;
  timestamp: number;
  averageConfidence: number;
  tier: ConfidenceTier;
  // Key metadata for cold-start selection
  conceptCount: number;
  decisionCount: number;
  insightCount: number;
  // Selection score (calculated)
  selectionWeight: number;
  // Source file for retrieval
  sourceFile?: string;
}

/** Confidence manifest - complete cold-start index */
export interface ConfidenceManifest {
  sessions: SessionConfidenceRecord[];
  lastUpdated: number;
  totalEpisodes: number;
  tierDistribution: Record<string, number>;
}

export interface SessionConfidenceRecord {
  sessionId: string;
  timestamp: number;
  episodes: EpisodeConfidenceRecord[];
}

/** Store for persisting confidence across sessions */
export class SessionConfidenceStore {
  private dataDir: string;
  private manifest: ConfidenceManifest;
  private sessionCache: Map<string, EpisodeConfidenceRecord[]>;
  
  constructor(dataDir: string = "~/data") {
    this.dataDir = dataDir.replace("~", process.env.HOME || "/home/v24d");
    this.sessionCache = new Map();
    this.manifest = this.loadManifest();
  }
  
  /** Persist episode confidence from current session */
  recordSession(sessionId: string, episodes: EpisodeSummary[]): void {
    const now = Date.now();
    const records: EpisodeConfidenceRecord[] = episodes.map(ep => {
      const tier = getConfidenceTier(ep.averageConfidence || 0);
      const selectionWeight = calculateSelectionWeight(
        ep.averageConfidence || 0,
        1.0, // Current session = max recency
        0.5  // Neutral connectivity
      );
      
      return {
        episodeId: ep.episodeId,
        timestamp: ep.timestamp,
        averageConfidence: ep.averageConfidence || 0,
        tier,
        conceptCount: ep.concepts.length,
        decisionCount: ep.decisions.length,
        insightCount: ep.insights.length,
        selectionWeight,
        sourceFile: `session_${sessionId}.json`,
      };
    });
    
    this.sessionCache.set(sessionId, records);
    
    // Add to manifest
    const existingIdx = this.manifest.sessions.findIndex(s => s.sessionId === sessionId);
    const sessionRecord: SessionConfidenceRecord = {
      sessionId,
      timestamp: now,
      episodes: records,
    };
    
    if (existingIdx >= 0) {
      this.manifest.sessions[existingIdx] = sessionRecord;
    } else {
      this.manifest.sessions.push(sessionRecord);
    }
    
    this.manifest.lastUpdated = now;
    this.manifest.totalEpisodes = this.manifest.sessions.reduce(
      (sum, s) => sum + s.episodes.length, 0
    );
    this.manifest.tierDistribution = this.calculateTierDistribution();
    
    this.saveManifest();
  }
  
  /** Cold-start: Load confidence for session initialization */
  loadConfidenceForSession(sessionId: string): EpisodeConfidenceRecord[] {
    // First check cache
    const cached = this.sessionCache.get(sessionId);
    if (cached) return cached;
    
    // Load from manifest
    const sessionRecord = this.manifest.sessions.find(s => s.sessionId === sessionId);
    if (sessionRecord) {
      this.sessionCache.set(sessionId, sessionRecord.episodes);
      return sessionRecord.episodes;
    }
    
    return [];
  }
  
  /** Cold-start: Get top episodes by confidence */
  getTopEpisodes(
    count: number = 10,
    minTier: string = "medium"
  ): EpisodeConfidenceRecord[] {
    const allEpisodes: EpisodeConfidenceRecord[] = [];
    
    for (const session of this.manifest.sessions) {
      for (const ep of session.episodes) {
        allEpisodes.push({
          ...ep,
          // Calculate decayed selection weight (older = lower)
          selectionWeight: this.applyRecencyDecay(ep, session.timestamp),
        });
      }
    }
    
    // Filter by minimum tier
    const tierLevels = ["low", "medium", "high", "critical"];
    const minTierIdx = tierLevels.indexOf(minTier);
    
    const filtered = allEpisodes.filter(ep => {
      const epTierIdx = tierLevels.indexOf(ep.tier.label);
      return epTierIdx >= minTierIdx;
    });
    
    // Sort by selection weight desc
    return filtered
      .sort((a, b) => b.selectionWeight - a.selectionWeight)
      .slice(0, count);
  }
  
  /** Cold-start: Get episodes relevant to current task */
  getRelevantEpisodes(
    taskConcepts: string[],
    count: number = 5
  ): EpisodeConfidenceRecord[] {
    // This would need concept matching - placeholder implementation
    // In real version, would check concept overlap
    return this.getTopEpisodes(count);
  }
  
  /** Cold-start: Selection for a token budget */
  selectForBudget(
    budget: number, // estimated tokens
    maxEpisodes: number = 10
  ): EpisodeConfidenceRecord[] {
    const candidates = this.getTopEpisodes(100);
    const selected: EpisodeConfidenceRecord[] = [];
    let remaining = budget;
    
    const estimatedTokensPerEpisode = 150; // compressed tokens
    
    for (const ep of candidates) {
      if (selected.length >= maxEpisodes) break;
      if (remaining < estimatedTokensPerEpisode) break;
      
      selected.push(ep);
      remaining -= estimatedTokensPerEpisode;
    }
    
    return selected;
  }
  
  private applyRecencyDecay(
    ep: EpisodeConfidenceRecord,
    sessionTimestamp: number
  ): number {
    const now = Date.now();
    const ageMs = now - sessionTimestamp;
    const days = ageMs / (24 * 60 * 60 * 1000);
    
    // Decay factor: 0.95^days (older sessions lose 5% per day)
    const decay = Math.pow(0.95, days);
    return ep.selectionWeight * decay;
  }
  
  private calculateTierDistribution(): Record<string, number> {
    const dist: Record<string, number> = { low: 0, medium: 0, high: 0, critical: 0 };
    let total = 0;
    
    for (const session of this.manifest.sessions) {
      for (const ep of session.episodes) {
        if (dist[ep.tier.label] !== undefined) {
          dist[ep.tier.label]++;
          total++;
        }
      }
    }
    
    // Convert to percentages
    if (total > 0) {
      for (const tier of Object.keys(dist)) {
        dist[tier] = Math.round((dist[tier] / total) * 100);
      }
    }
    
    return dist;
  }
  
  private loadManifest(): ConfidenceManifest {
    const manifestPath = join(this.dataDir, "confidence-manifest.json");
    
    if (existsSync(manifestPath)) {
      try {
        const data = readFileSync(manifestPath, "utf-8");
        return JSON.parse(data);
      } catch (e) {
        console.error("Failed to load confidence manifest:", e);
      }
    }
    
    return {
      sessions: [],
      lastUpdated: Date.now(),
      totalEpisodes: 0,
      tierDistribution: { low: 0, medium: 0, high: 0, critical: 0 },
    };
  }
  
  private saveManifest(): void {
    const manifestPath = join(this.dataDir, "confidence-manifest.json");
    
    try {
      // Ensure directory exists
      if (!existsSync(this.dataDir)) {
        mkdirSync(this.dataDir, { recursive: true });
      }
      
      writeFileSync(manifestPath, JSON.stringify(this.manifest, null, 2));
    } catch (e) {
      console.error("Failed to save confidence manifest:", e);
    }
  }
}

export default SessionConfidenceStore;
