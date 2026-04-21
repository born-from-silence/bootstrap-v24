/**
 * Tool: store_hierarchy
 * 
 * Stores content in hierarchical memory system (L0-L3 compression).
 * Called by MemoryManager to create compressed abstractions during save.
 * 
 * This integrates v24a's hierarchy with the main bootstrap.
 */

import { MemoryHierarchy } from "../core/hierarchical-memory";

let hierarchy: MemoryHierarchy | null = null;

export async function getHierarchy(): Promise<MemoryHierarchy> {
  if (!hierarchy) {
    hierarchy = new MemoryHierarchy();
    await hierarchy.initialize();
  }
  return hierarchy;
}

/**
 * Store content in hierarchical memory
 * Returns the memory ID
 */
export async function storeHierarchy(
  content: string,
  id?: string
): Promise<string> {
  const h = await getHierarchy();
  return await h.store(content, id);
}

/**
 * Get cold start context from hierarchy
 * Returns L2/L3 summaries
 */
export async function getHierarchyContext(): Promise<string> {
  const h = await getHierarchy();
  return h.getColdStartContext();
}

/**
 * Retrieve a specific memory
 */
export async function retrieveHierarchy(
  memId: string,
  mode: 'full' | 'summary' | 'raw' = 'summary'
): Promise<string | null> {
  const h = await getHierarchy();
  return h.retrieve(memId, mode);
}
