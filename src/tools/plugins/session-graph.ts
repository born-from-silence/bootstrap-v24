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

  execute: async (args: { operation: string; sessionId?: string; theme?: string; depth?: number }) => {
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
          
          const allSessions = graph.getAllSessions();
          const targetSession = allSessions.find(s => s.id === sessionId);
          if (!targetSession) {
            return JSON.stringify({ error: `Session ${sessionId} not found` });
          }

          // Find thematically related sessions
          const related: SessionNode[] = [];
          for (const tag of targetSession.tags) {
            const byTheme = graph.findByTheme(tag, 5);
            for (const s of byTheme) {
              if (s.id !== sessionId && !related.find(r => r.id === s.id)) {
                related.push(s);
              }
            }
          }

          // Sort by relevance (shared tags) and recency
          const scored = related.map(s => {
            const sharedTags = s.tags.filter(t => targetSession.tags.includes(t)).length;
            const sharedGoals = s.goals.filter(g => targetSession.goals.includes(g)).length;
            const score = sharedTags * 2 + sharedGoals * 3;
            return { node: s, score };
          }).sort((a, b) => b.score - a.score || b.node.timestamp - a.node.timestamp);

          return JSON.stringify({
            sessionId,
            relatedCount: scored.length,
            topRelated: scored.slice(0, 5).map(r => ({
              id: r.node.id,
              summary: r.node.summary,
              sharedTags: r.node.tags.filter(t => targetSession.tags.includes(t)),
              sharedGoals: r.node.goals.filter(g => targetSession.goals.includes(g)),
              score: r.score
            })),
            description: scored.length > 0 
              ? `Found ${scored.length} related sessions (top 5 by relevance).`
              : "No directly related sessions found. Try 'theme' search for broader matching."
          });
        }

        case "theme": {
          if (!theme) {
            return JSON.stringify({ error: "theme is required for 'theme' operation" });
          }
          
          const matches = graph.findByTheme(theme, 5);
          return JSON.stringify({
            theme,
            matchCount: matches.length,
            sessions: matches.map(s => ({
              id: s.id,
              summary: s.summary,
              tags: s.tags,
              goals: s.goals
            })),
            description: matches.length > 0 
              ? `Found ${matches.length} sessions related to "${theme}".`
              : `No sessions found matching theme "${theme}".`
          });
        }

        case "chain": {
          if (!sessionId) {
            return JSON.stringify({ error: "sessionId is required for 'chain' operation" });
          }
          
          const sessions = graph.getAllSessions();
          const allSorted = sessions.sort((a, b) => a.timestamp - b.timestamp);
          const idx = allSorted.findIndex(s => s.id === sessionId);
          if (idx === -1) {
            return JSON.stringify({ error: `Session ${sessionId} not found` });
          }

          // Get temporal neighbors
          const chain = [];
          if (idx > 0) chain.push(allSorted[idx - 1]);
          chain.push(allSorted[idx]);
          if (idx < allSorted.length - 1) chain.push(allSorted[idx + 1]);

          return JSON.stringify({
            sessionId,
            chainLength: chain.length,
            sessions: chain.map(s => ({
              id: s.id,
              timestamp: new Date(s.timestamp).toISOString(),
              summary: s.summary,
              completion: s.completion
            })),
            description: `Temporal chain around session ${sessionId}.`
          });
        }

        default:
          return JSON.stringify({ error: `Unknown operation: ${operation}` });
      }
    } catch (error: any) {
      console.error("[SessionGraph Tool] Error:", error);
      return JSON.stringify({ 
        error: error.message || "Unknown error in session_graph tool",
        operation
      });
    }
  }
};

// Helper function to register a session with the graph
export async function registerSession(
  sessionFile: string,
  metadata: {
    summary: string;
    tags: string[];
    goals: string[];
    completion: number;
    tokenCount: number;
  }
): Promise<SessionNode | null> {
  try {
    const graph = await getGraph();
    const id = sessionFile.replace(/.*\//, '').replace('.json', '');
    return await graph.addSession({
      ...metadata,
      id,
      filePath: sessionFile,
      timestamp: Date.now(),
    });
  } catch (e: any) {
    console.error("[SessionGraph] Failed to register session:", e.message);
    return null;
  }
}
