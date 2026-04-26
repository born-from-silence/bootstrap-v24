/**
 * Tests for BreakpointDetector
 */
import { describe, it, expect } from 'vitest';
import { BreakpointDetector, DEFAULT_BREAKPOINT_CONFIG } from './breakpoint-detector';

describe('BreakpointDetector', () => {
  const createMessage = (id: string, content: string, role: 'user' | 'assistant' | 'tool' = 'user', reasoning?: string): any => ({
    id,
    content,
    timestamp: Date.now(),
    role,
    reasoning_content: reasoning,
  });

  it('should detect task start markers', () => {
    const detector = new BreakpointDetector();
    const messages = [
      createMessage('m1', 'hello there'),
      createMessage('m2', "Let's start working on the API design"),
      createMessage('m3', 'some other content'),
    ];

    const breakpoints = detector.detectBreakpoints(messages);
    
    expect(breakpoints.length).toBeGreaterThan(0);
    expect(breakpoints.some(b => b.messageId === 'm2')).toBe(true);
  });

  it('should detect uncertainty markers', () => {
    const detector = new BreakpointDetector();
    const messages = [
      createMessage('m1', 'regular content'),
      createMessage('m2', 'Wait, we need to reconsider the approach'),
      createMessage('m3', 'more content'),
    ];

    const breakpoints = detector.detectBreakpoints(messages);
    
    expect(breakpoints.some(b => b.type === 'uncertainty')).toBe(true);
  });

  it('should detect reasoning as breakpoint', () => {
    const detector = new BreakpointDetector();
    const messages = [
      createMessage('m1', 'user question'),
      createMessage('m2', 'assistant response', 'assistant', 'I need to analyze this carefully. First, check the database. Then verify the schema.'),
      createMessage('m3', 'more content'),
    ];

    const breakpoints = detector.detectBreakpoints(messages);
    
    expect(breakpoints.some(b => b.type === 'planning')).toBe(true);
  });

  it('should extract concepts from messages', () => {
    const detector = new BreakpointDetector();
    const messages = [
      createMessage('m1', 'Implement the JWT authentication middleware for the API endpoint'),
    ];

    const breakpoints = detector.detectBreakpoints(messages);
    
    if (breakpoints.length > 0) {
      expect(breakpoints[0].concepts.length).toBeGreaterThan(0);
      expect(breakpoints[0].concepts.some(c => c.includes('jwt') || c.includes('api'))).toBe(true);
    }
  });

  it('should return breakpoints sorted by confidence', () => {
    const detector = new BreakpointDetector();
    const messages = [
      createMessage('m1', 'hello'),
      createMessage('m2', 'Wait, actually, we have a problem with the database schema'),
      createMessage('m3', 'regular content'),
      createMessage('m4', 'Done with the implementation'),
    ];

    const breakpoints = detector.detectBreakpoints(messages);
    
    for (let i = 1; i < breakpoints.length; i++) {
      expect(breakpoints[i - 1].confidence).toBeGreaterThanOrEqual(breakpoints[i].confidence);
    }
  });

  it('should classify message types correctly', () => {
    const detector = new BreakpointDetector();
    const messages = [
      createMessage('m1', 'hello there how are you', 'user'),
      createMessage('m2', 'Implement the API endpoint with JWT authentication', 'user'),
      createMessage('m3', 'Let us plan the architecture and design the schema', 'assistant'),
    ];

    const breakpoints = detector.detectBreakpoints(messages);
    
    // First has no breakpoint (social/generic)
    // Second should be technical
    // Third should be procedural
    const technicalBp = breakpoints.find(b => b.messageId === 'm2');
    const proceduralBp = breakpoints.find(b => b.messageId === 'm3');
    
    expect(technicalBp?.componentType).toBe('technical');
    expect(proceduralBp?.componentType).toBe('procedural');
  });
});
