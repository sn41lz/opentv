import type { CanvasDocument, ProjectMetadata } from './types.ts';
import { outstandingVideoOrder } from './video-order-inputs.ts';
import { unchangedRejectedImage } from './rejected-image.ts';
import type { WorkflowFailure } from './workflow-scope.ts';

export function workflowRecovery(canvas: CanvasDocument, project: ProjectMetadata, failures: WorkflowFailure[]) {
  const nodes = new Map(canvas.nodes.map(node => [node.id, node]));
  const blocked = new Set<string>();
  const retry: string[] = [];
  const groups = new Map<WorkflowFailure['reason'], string[]>();
  const orders = new Map<string, string>();
  for (const { nodeId, lastJobId, reason, sources } of failures) {
    const node = nodes.get(nodeId);
    if (!node || node.data.lastJobId !== lastJobId) {
      if (node?.data.status !== 'completed') blocked.add(nodeId);
      continue;
    }
    const order = outstandingVideoOrder(project, canvas.id, nodeId);
    const receipt = !lastJobId ? undefined : project.videoOrders?.findLast(o => o.canvasId === canvas.id &&
      o.nodeId === nodeId && (o.jobId ?? o.id) === lastJobId);
    if (!order && (receipt?.status === 'saved' || node.data.status === 'completed')) continue;
    const pending = order || node.data.status === 'waiting' || (reason === 'order' && receipt?.status !== 'failed');
    const category = pending ? 'order' : node.data.errorCode === 'input_image_rejected' ? 'policy'
      : reason === 'order' ? 'provider' : reason;
    if (order) orders.set(nodeId, order.id);
    if (pending || node.data.status === 'queued' || node.data.status === 'running' || sources?.some(id => blocked.has(id)) || unchangedRejectedImage(canvas, node, project.entities)) {
      blocked.add(nodeId);
    } else {
      retry.push(nodeId);
    }
    const ids = groups.get(category) ?? [];
    ids.push(nodeId);
    groups.set(category, ids);
  }
  return { groups, retry, orders };
}
