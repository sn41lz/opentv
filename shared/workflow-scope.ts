export type WorkflowScope = { nodeIds: string[]; retryOf?: string } | { all: true };

export type VideoSpec = { durationSec: number; resolution: string; syncBinding?: string };
export type ExpectedVideoSpecs = Record<string, VideoSpec>;

// A lost, malformed or empty selection must never turn into a full-canvas run.
export function parseWorkflowScope(raw: { nodeIds?: unknown; all?: unknown; retryOf?: unknown }): WorkflowScope {
  const ids = raw?.nodeIds;
  const retryOf = raw?.retryOf;
  if (retryOf !== undefined && (typeof retryOf !== 'string' || !retryOf.trim() || raw.all !== undefined)) {
    throw new Error('A retry requires a previous workflow and explicit node IDs.');
  }
  if (raw?.all === true && ids === undefined) return { all: true };
  if (raw?.all === undefined && Array.isArray(ids) && ids.length > 0 &&
      [...ids].every(id => typeof id === 'string' && id.length > 0 && id.trim() === id) &&
      new Set(ids).size === ids.length) {
    return { nodeIds: [...ids], ...(retryOf ? { retryOf } : {}) };
  }
  throw new Error('Specify non-empty, unique nodeIds or all: true, never both.');
}

export interface WorkflowFailure {
  nodeId: string;
  lastJobId?: string;
  reason: 'input' | 'balance' | 'login' | 'network' | 'policy' | 'provider' | 'order' | 'skipped';
  sources?: string[];
}
