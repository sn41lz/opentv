import { classifyTrackingError } from '../../shared/tracking-config.ts';
import type { CanvasNode, CanvasDocument, WorkflowJob, ProjectMetadata } from '../../shared/types.ts';
import type { WorkflowFailure } from '../../shared/workflow-scope.ts';
import { OpenDesignMediaError, VideoSubmissionUnknownError } from '../providers/opendesign.ts';
import { workflowRecovery } from '../../shared/workflow-recovery.ts';
import { NodeValidationError } from '../../shared/node-validation.ts';
import { VideoPendingError } from '../providers/errors.ts';

export function failureReason(error: unknown): WorkflowFailure['reason'] {
  if (error instanceof VideoPendingError || error instanceof VideoSubmissionUnknownError ||
      (error instanceof OpenDesignMediaError && error.status === 409)) return 'order';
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
  active: Set<string>, completed: Set<string>, failed: Map<string, WorkflowFailure>, previous?: WorkflowFailure[]) {
  if (!failed.size && !previous) return undefined;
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
  // Keep unresolved orders and other branches available after a partial retry.
  for (const failure of previous ?? []) {
    if (!affected.has(failure.nodeId) && !completed.has(failure.nodeId)) results.push(failure);
  }
  return results.length ? results : undefined;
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

// Re-evaluate the exact selection against authoritative receipts, including
// changes made while the user was reviewing models or confirming the run.
export function checkRetry(job: WorkflowJob | undefined, ids: string[], project: ProjectMetadata, canvas: CanvasDocument) {
  if (job?.kind === 'workflow' && job.finishedAt && job.projectId === project.id &&
      job.canvasId === canvas.id && job.workflowFailures) {
    const allowed = new Set(workflowRecovery(canvas, project, job.workflowFailures).retry);
    if (ids.every(id => allowed.has(id))) return job.workflowFailures;
  }
  throw new NodeValidationError('The workflow changed or expired. Check the latest results before retrying.');
}
