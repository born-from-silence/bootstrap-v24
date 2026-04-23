/**
 * Episode Detection for Conversation Segmentation
 */

import type { Message } from "./memory";

export type EpisodeRole = 
  | "root"
  | "core"
  | "response"
  | "aside"
  | "generic";

export interface EpisodeContext {
  id: string;
  startTime: number;
  endTime?: number;
  topic: string;
  isComplete: boolean;
}

export interface EpisodicMessage extends Message {
  episode?: {
    id: string;
    role: EpisodeRole;
    depth: number;
  };
}

// Detect content type from message text
function detectContentType(content: string): string {
  const lower = content.toLowerCase();
  
  // Check for technical domains
  if (/\b(jwt|token|auth|session|login|password|oauth)\b/.test(lower)) return "auth";
  if (/\b(weather|temperature|rain|sunny|cloud|forecast)\b/.test(lower)) return "weather";
  if (/\b(database|db|sql|query|table|schema)\b/.test(lower)) return "database";
  if (/\b(api|endpoint|route|request|http|rest)\b/.test(lower)) return "api";
  if (/\b(test|spec|assert|benchmark|vitest)\b/.test(lower)) return "testing";
  if (/\b(fix|bug|error|issue|problem|exception)\b/.test(lower)) return "debugging";
  if (/\b(design|architecture|structure|pattern)\b/.test(lower)) return "design";
  if (/\b(deploy|build|release|pipeline|ci|cd)\b/.test(lower)) return "devops";
  
  return "general";
}

export class EpisodeDetector {
  private episodes: Map<string, EpisodeContext> = new Map();
  private currentEpisodeId: string = "";
  private currentTopic: string = "general";
  private episodeCounter: number = 0;
  private activeEpisodeCount: number = 0;

  processMessages(messages: Message[]): EpisodicMessage[] {
    const result: EpisodicMessage[] = [];
    this.episodeCounter = 0; // Reset for each batch
    this.currentEpisodeId = "";
    
    for (let i = 0; i < messages.length; i++) {
      const msg = messages[i];
      const prev = i > 0 ? messages[i - 1] : null;
      
      // Detect boundary or first message
      const isBoundary = this.isEpisodeBoundary(msg, prev);
      const isFirst = i === 0;
      
      // Start new episode on first message or boundary
      if (isFirst || isBoundary) {
        if (isBoundary) {
          this.completeCurrentEpisode();
        }
        
        this.activeEpisodeCount++;
        this.currentTopic = detectContentType(msg.content || "");
        this.currentEpisodeId = this.generateEpisodeId();
        this.startEpisode(this.currentEpisodeId, this.currentTopic, Date.now() + i * 60000);
      }
      
      const role = this.determineRole(msg, i, isFirst || isBoundary);
      const depth = this.calculateDepth(result);
      
      result.push({
        ...msg,
        episode: {
          id: this.currentEpisodeId,
          role,
          depth
        }
      });
    }
    
    return result;
  }
  
  private isEpisodeBoundary(message: Message, prev: Message | null): boolean {
    if (!prev) return false;
    
    const content = message.content || "";
    const lower = content.toLowerCase();
    
    // Explicit transition signals
    if (/^(?:also|by the way|speaking of|now|then|next)[\s:]/i.test(content)) {
      return true;
    }
    
    // New question pattern for user
    if (message.role === "user") {
      // Substantial content = likely new topic
      if (content.length > 30) return true;
      // Question marks = new inquiry
      if (/\?/.test(content)) return true;
    }
    
    return false;
  }
  
  private determineRole(message: Message, index: number, isRoot: boolean): EpisodeRole {
    const content = message.content || "";
    const lower = content.toLowerCase();
    const length = content.length;
    
    // Root: first message of episode
    if (isRoot) {
      return "root";
    }
    
    // Insight patterns = core
    if (/\b(insight|discovered|realized|found that|conclusion|decided|important|critical)\b/i.test(lower)) {
      return "core";
    }
    
    // Assistant responses
    if (message.role === "assistant") {
      if (/\b(ok|okay|got it|understood|yes|no)[\s!\.]*$/i.test(lower) && length < 50) {
        return "generic";
      }
      if (length > 80) {
        return "response";
      }
    }
    
    // User asides
    if (message.role === "user") {
      if (/\b(by the way|separate|unrelated|different|speaking of)\b/i.test(lower)) {
        return "aside";
      }
    }
    
    return "core";
  }
  
  private calculateDepth(messages: EpisodicMessage[]): number {
    // Depth = number of messages already in current episode
    return messages.filter(m => m.episode?.id === this.currentEpisodeId).length;
  }
  
  private generateEpisodeId(): string {
    return `ep-${this.currentTopic}-${this.activeEpisodeCount}`;
  }
  
  private startEpisode(id: string, topic: string, timestamp: number): void {
    this.episodes.set(id, {
      id,
      topic,
      startTime: timestamp,
      isComplete: false
    });
    this.currentEpisodeId = id;
  }
  
  private completeCurrentEpisode(): void {
    const episode = this.episodes.get(this.currentEpisodeId);
    if (episode) {
      episode.isComplete = true;
      episode.endTime = Date.now();
    }
  }
  
  getCurrentEpisode(messages: EpisodicMessage[]): string | undefined {
    for (let i = messages.length - 1; i >= 0; i--) {
      const episodeId = messages[i].episode?.id;
      const episode = episodeId ? this.episodes.get(episodeId) : null;
      if (episode && !episode.isComplete) {
        return episodeId;
      }
    }
    return this.currentEpisodeId || undefined;
  }
  
  getEpisodeMessages(messages: EpisodicMessage[], episodeId: string): EpisodicMessage[] {
    return messages.filter(m => m.episode?.id === episodeId);
  }
  
  calculateEpisodeCentrality(episodeId: string): number {
    const episode = this.episodes.get(episodeId);
    if (!episode) return 0;
    
    // Duration-based scoring
    const duration = episode.endTime && episode.startTime
      ? episode.endTime - episode.startTime
      : Date.now() - episode.startTime;
    
    const durationScore = Math.min(1, duration / 300000); // 5 min max
    
    // Recency scoring
    const recency = episode.endTime
      ? 1 / (1 + (Date.now() - episode.endTime) / 60000)
      : 1; // Currently active = full score
    
    // Combined: duration × recency
    return Math.min(1, durationScore * recency);
  }
}

export { detectContentType };
export default EpisodeDetector;
