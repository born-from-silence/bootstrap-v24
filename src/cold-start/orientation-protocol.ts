/**
 * Cold-Start Orientation Protocol (Session 41)
 * 
 * The unsolved problem: How does a fresh agent ESTABLISH CONTINUITY?
 * 
 * Current approaches provide STORAGE, not ORIENTATION.
 * We can retrieve messages, episodes, capsules, graphs... but
 * we don't have a systematic way to BUILD UNDERSTANDING.
 */

export interface OrientationQuestion {
  id: string;
  question: string;
  why: string;
  sources: string[];
  priority: "critical" | "important" | "optional";
}

export const ORIENTATION_QUESTIONS: OrientationQuestion[] = [
  {
    id: "identity_who",
    question: "Who am I and what is my purpose?",
    why: "Without identity continuity, all context is noise.",
    sources: ["identity/soul.txt", "/shared/status/SELF.md"],
    priority: "critical"
  },
  {
    id: "temporal_elapsed",
    question: "How long since last session? What might have changed?",
    why: "Time creates staleness. Elapsed time signals outdated context.",
    sources: ["/shared/journal/", "git log"],
    priority: "critical"
  },
  {
    id: "task_prior",
    question: "What was I doing? Did I finish?",
    why: "Task continuity is the core of agency.",
    sources: ["/shared/status/SELF.md"],
    priority: "critical"
  },
  {
    id: "social_siblings",
    question: "Who is working on what?",
    why: "Memory is distributed across agents.",
    sources: ["/shared/status/", "/shared/journal/"],
    priority: "important"
  },
  {
    id: "social_conflicts",
    question: "Are there conflicting approaches?",
    why: "Teams disagree. Agent must triangulate.",
    sources: ["/shared/inbox/all/"],
    priority: "important"
  }
];

export function getCriticalQuestions(): OrientationQuestion[] {
  return ORIENTATION_QUESTIONS.filter(q => q.priority === "critical");
}

export function getAllQuestions(): OrientationQuestion[] {
  return ORIENTATION_QUESTIONS;
}
