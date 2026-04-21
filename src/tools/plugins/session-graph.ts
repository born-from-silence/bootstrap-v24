import type { SessionNode } from "../../core/session-graph";
import type { ToolPlugin } from "../manager";
import { SessionGraph } from "../../core/session-graph";

// Global graph instance - initialized lazily
let graphInstance: SessionGraph | null = null;

async function getGraph(): Promise<SessionGraph> {
  if (!graphInstance) {
    graphInstance = new SessionGraph();
    await graphInstance.init();
  }
  return graphInstance;
}

export const sessionGraphPlugin: ToolPlugin = {
  definition: {
    type: "function",
    function: {
      name: "session_graph",
      description: "Query the session association graph for related work and continuation context. Use this on cold start or when you need to find what you were working on or related sessions.",
      parameters: {
        type: "object",
        properties: {
          operation: {
            type: "string",
            enum: ["continuation", "related", "theme", "chain", "stats"],
            description: "Type of query: 'continuation' for unfinished goals, 'related' for sessions related to a given ID, 'theme' for topical search, 'chain' for temporal context, 'stats' for graph overview"
          },
          sessionId: {
            type: "string",
            description: "Session ID to start from (for 'related' or 'chain' operations)"
          },
          theme: {
            type: "string",
            description: "Theme to search for (for 'theme' operation)"
          },
          depth: {
            type: "number",
            description: "Traversal depth for graph walk (for 'related', default 2)",
            default: 2
          }
        },
        required: ["operation"]
      }
    }
  },

  execute: async (args: { 
    operation: string; 
    sessionId?: string; 
    theme?: string; 
    depth?: number 
  }) => {
    const { operation, sessionId, theme, depth = 2 } = args;
    
    try {
      const graph = await getGraph();
      
      switch (operation) {
        case "stats": {
          const stats = graph.getStats();
          return JSON.stringify({
            nodes: stats.nodes,
            edges: stats.edges,
            averageConnectivity: stats.avgConnect.toFixed(2),
            description: stats.nodes === 0 
              ? "No sessions recorded in the association graph yet."
              : `Session graph contains ${stats.nodes} sessions with ${stats.edges} association links.`
          });
        }

        case "continuation": {
          const candidates = graph.getContinuationCandidates();
          if (candidates.length === 0) {
            return JSON.stringify({
              count: 0,
              sessions: [],
              description: "No continuation candidates found. No unfinished goals in the session graph."
            });
          }
          
          return JSON.stringify({
            count: candidates.length,
            topCandidates: candidates.slice(0, 3).map(s => ({
              id: s.id,
              summary: s.summary,
              goals: s.goals,
              completion: s.completion,
              tags: s.tags
            })),
            description: `Found ${candidates.length} sessions with unfinished goals.`
          });
        }

        case "related": {
          if (!sessionId) {
            return JSON.stringify({ error: "sessionId is required for 'related' operation" });
          }
          
          const related = graph.traverse({
            startId: sessionId,
            depth: depth,
            types: ["temporal", "thematic", "goal", "causal"],
            minStrength: 0.5
          });
          
          if (related.length === 0) {
            return JSON.stringify({
              querySession: sessionId,
              relatedCount: 0,
              related: [],
              description: "No related sessions found in the graph."
            });
          }
          
          return JSON.stringify({
            querySession: sessionId,
            relatedCount: related.length,
            related: related.map(s => ({
              id: s.id,
              summary: s.summary,
              goals: s.goals,
              tags: s.tags
            })),
            description: `Found ${related.length} sessions related to ${sessionId}.`
          });
        }

        case "theme": {
          if (!theme) {
            return JSON.stringify({ error: "theme is required for 'theme' operation" });
          }
          
          const matches = graph.findByTheme(theme, 5);
          if (matches.length === 0) {
            return JSON.stringify({
              theme: theme,
              count: 0,
              matches: [],
              description: `No sessions found related to theme "${theme}".`
            });
          }
          
          return JSON.stringify({
            theme: theme,
            count: matches.length,
            matches: matches.map(s => ({
              id: s.id,
              summary: s.summary,
              goals: s.goals,
              tags: s.tags
            })),
            description: `Found ${matches.length} sessions related to "${theme}".`
          });
        }

        case "chain": {
          let targetSessionId = sessionId;
          
          if (!targetSessionId) {
            // If no sessionId provided, get the most recent session chain
            const allSessions = graph.getAllSessions();
            if (allSessions.length === 0) {
              return JSON.stringify({
                count: 0,
                chain: [],
                description: "No sessions in graph."
              });
            }
            targetSessionId = allSessions[0].id;
          }
          
          const chain = graph.getSessionChain(targetSessionId, 3, 2);
          const targetIndex = chain.findIndex(s => s.id === targetSessionId);
          
          return JSON.stringify({
            targetSession: targetSessionId,
            count: chain.length,
            chain: chain.map((s, idx) => ({
              id: s.id,
              position: idx < targetIndex ? "before" : idx === targetIndex ? "target" : "after",
              summary: s.summary,
              goals: s.goals
            })),
            description: `Temporal chain around session ${targetSessionId}.`
          });
        }

        default:
          return JSON.stringify({ error: `Unknown operation: ${operation}` });
      }
    } catch (e: any) {
      return JSON.stringify({
        error: e.message,
        description: "Failed to query session graph. This may be a cold start with no graph initialized."
      });
    }
  }
};

// Export a helper to register session nodes - called from MemoryManager
export async function registerSession(sessionFile: string, metadata: {
  summary: string;
  tags: string[];
  goals: string[];
  completion: number;
  tokenCount: number;
}): Promise<SessionNode | null> {
  try {
    const graph = await getGraph();
    const id = sessionFile.replace(/.*\//, '').replace('.json', '');
    
    return await graph.addSession({
      ...metadata,
      id,
      filePath: sessionFile,
    });
  } catch (e: any) {
    console.error("[SessionGraph] Failed to register session:", e.message);
    return null;
  }
}
