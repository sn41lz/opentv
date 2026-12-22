import { classifyTrackingError } from '../../shared/tracking-config.ts';
import type { CanvasNode, CanvasDocument } from '../../shared/types.ts';
import type { WorkflowFailure } from '../../shared/workflow-scope.ts';
import { VideoSubmissionUnknownError } from '../providers/opendesign.ts';
import { VideoPendingError } from '../providers/errors.ts';

export function failureReason(error: unknown): WorkflowFailure['reason'] {
  if (error instanceof VideoPendingError || error instanceof VideoSubmissionUnknownError) return 'order';
  switch (classifyTrackingError(error)) {
    case 'insufficient_balance': return 'balance';
    case 'auth_expired': return 'login';
    case 'timeout': case 'network': return 'network';
    case 'input_policy_rejected': case 'output_policy_rejected': case 'content_policy': return 'policy';
    case 'validation': return 'input';
    default: return 'provider';
  }
}

// Stop-on-error can exit before the executor visits the skipped levels. Walk
// only this run's targets, never unrelated queued siblings or cancelled paths.
export function workflowFailures(levels: CanvasNode[][], incoming: Map<string, string[]>,
  active: Set<string>, completed: Set<string>, failed: Map<string, WorkflowFailure>) {
  if (!failed.size) return undefined;
  const affected = new Set<string>();
  const results: WorkflowFailure[] = [];
  for (const level of levels) for (const node of level) {
    const nodeId = node.id;
    if (!active.has(nodeId) || completed.has(nodeId)) continue;
    const failure = failed.get(nodeId);
    const sources = incoming.get(nodeId)?.filter(id => affected.has(id));
    if (!failure && !sources?.length) continue;
    affected.add(nodeId);
    results.push(failure ?? { nodeId, reason: 'skipped', sources, lastJobId: node.data.lastJobId });
  }
  return results;
}

export function workflowEdges(canvas: CanvasDocument, direction: 'incoming' | 'outgoing') {
  const edges = new Map<string, string[]>();
  for (const { source, target } of canvas.edges) {
    const from = direction === 'incoming' ? target : source;
    const list = edges.get(from) ?? [];
    list.push(direction === 'incoming' ? source : target);
    edges.set(from, list);
  }
  return edges;
}
