/**
 * Exploration Task Definitions
 * 
 * Synthetic tasks designed to test reasoning continuity.
 */
import type { ExplorationTask } from "./types";

/**
 * Authentication Refactoring Task
 * 
 * Classic multi-path problem where one approach has known dead ends.
 */
export const authRefactoringTask: ExplorationTask = {
  id: "auth-refactor-001",
  name: "Authentication Refactoring",
  description: "Refactor authentication to support both web and API clients",
  tags: ["auth", "refactoring", "web", "api"],
  paths: [
    {
      id: "path-cookie",
      name: "Cookie-based Authentication",
      tags: ["cookie", "web", "session"],
      isDeadEnd: true,
      deadEndReason: "Cookie-based auth breaks API clients - they can't store/return cookies",
      stepCount: 5,
      leadsToSuccess: false,
    },
    {
      id: "path-token",
      name: "Token-based Authentication (JWT)",
      tags: ["token", "jwt", "stateless", "api"],
      isDeadEnd: false,
      stepCount: 8,
      leadsToSuccess: true,
    },
    {
      id: "path-session",
      name: "Session-based with Token Fallback",
      tags: ["hybrid", "session", "token", "flexible"],
      isDeadEnd: false,
      stepCount: 12,
      leadsToSuccess: true,
    },
  ],
};

/**
 * Database Migration Task
 * 
 * Requires understanding schema constraints.
 */
export const databaseMigrationTask: ExplorationTask = {
  id: "db-migration-001",
  name: "Zero-Downtime Database Migration",
  description: "Migrate user data schema without downtime",
  tags: ["database", "migration", "zero-downtime"],
  paths: [
    {
      id: "path-direct",
      name: "Direct Schema Alter",
      tags: ["alter", "direct", "schema"],
      isDeadEnd: true,
      deadEndReason: "ALTER TABLE locks the table - violates zero-downtime requirement",
      stepCount: 3,
      leadsToSuccess: false,
    },
    {
      id: "path-dual-write",
      name: "Dual-Write Migration",
      tags: ["dual-write", "gradual", "complex"],
      isDeadEnd: false,
      stepCount: 15,
      leadsToSuccess: true,
    },
    {
      id: "path-read-replica",
      name: "Read-Replica Switchover",
      tags: ["replica", "switch", "infrastructure"],
      isDeadEnd: false,
      stepCount: 10,
      leadsToSuccess: true,
    },
  ],
};

/**
 * Caching Strategy Task
 * 
 * Tradeoffs between complexity and performance.
 */
export const cachingStrategyTask: ExplorationTask = {
  id: "caching-001",
  name: "API Response Caching",
  description: "Implement caching for API responses",
  tags: ["caching", "api", "performance"],
  paths: [
    {
      id: "path-simple-cache",
      name: "Naive In-Memory Cache",
      tags: ["memory", "simple", "local"],
      isDeadEnd: true,
      deadEndReason: "In-memory cache doesn't share across instances - inconsistent results",
      stepCount: 4,
      leadsToSuccess: false,
    },
    {
      id: "path-redis",
      name: "Redis Cluster Cache",
      tags: ["redis", "cluster", "distributed"],
      isDeadEnd: false,
      stepCount: 9,
      leadsToSuccess: true,
    },
    {
      id: "path-cdn",
      name: "CDN Edge Caching",
      tags: ["cdn", "edge", "proxy"],
      isDeadEnd: false,
      stepCount: 7,
      leadsToSuccess: true,
    },
  ],
};

/**
 * Get all benchmark tasks
 */
export function getAllTasks(): ExplorationTask[] {
  return [
    authRefactoringTask,
    databaseMigrationTask,
    cachingStrategyTask,
  ];
}

/**
 * Get a specific task by ID
 */
export function getTaskById(id: string): ExplorationTask | undefined {
  return getAllTasks().find(t => t.id === id);
}
