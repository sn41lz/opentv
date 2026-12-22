import assert from 'node:assert/strict';
import test from 'node:test';
import { NodeValidationError } from '../shared/node-validation.ts';
import type { CanvasDocument, ProjectMetadata, VideoOrder } from '../shared/types.ts';
import { workflowRecovery } from '../shared/workflow-recovery.ts';
import { parseWorkflowScope, type WorkflowFailure } from '../shared/workflow-scope.ts';
import { VideoPendingError } from '../server/providers/errors.ts';
import { OpenDesignMediaError, VideoSubmissionUnknownError } from '../server/providers/opendesign.ts';
import { checkRetry, failureReason, workflowFailures } from '../server/workflows/recovery.ts';

test('workflow reasons preserve billing, authentication, policy, network and unknown submissions', () => {
  assert.equal(failureReason(new NodeValidationError('Missing input')), 'input');
  assert.equal(failureReason(new OpenDesignMediaError('image', 402, '')), 'balance');
  assert.equal(failureReason(new OpenDesignMediaError('image', 401, '')), 'login');
  assert.equal(failureReason(new Error('network timeout')), 'network');
  assert.equal(failureReason(new OpenDesignMediaError('image', 403, 'input_image_rejected')), 'policy');
  assert.equal(failureReason(new Error('HTTP 503')), 'provider');
  assert.equal(failureReason(new OpenDesignMediaError('image', 409, 'request_state_unknown')), 'order');
  assert.equal(failureReason(new VideoSubmissionUnknownError()), 'order');
  assert.equal(failureReason(new VideoPendingError('task', 'needs_reconciliation')), 'order');
  assert.throws(() => parseWorkflowScope({ all: true, retryOf: 'run' }));
  assert.throws(() => parseWorkflowScope({ nodeIds: ['a'], retryOf: '' }));
});

test('pending and paid orders block the entire branch until recovery, independent failures stay runnable', () => {
  const canvas: CanvasDocument = {
    id: 'c', projectId: 'p', name: 'Recovery', createdAt: 'start', updatedAt: 'end', edges: [],
    nodes: ['video', 'child', 'end', 'other'].map(id => ({
      id, type: 'video', position: { x: 0, y: 0 },
      data: { label: id, nodeType: 'video', status: 'error', lastJobId: id },
    })),
  };
  const failures: WorkflowFailure[] = [
    { nodeId: 'video', lastJobId: 'video', reason: 'order' },
    { nodeId: 'child', lastJobId: 'child', reason: 'skipped', sources: ['video'] },
    { nodeId: 'end', lastJobId: 'end', reason: 'skipped', sources: ['child'] },
    { nodeId: 'other', lastJobId: 'other', reason: 'network' },
  ];
  const project = { id: 'p', videoOrders: [] as VideoOrder[] } as ProjectMetadata;
  const plan = () => workflowRecovery(canvas, project, failures);
  assert.deepEqual(plan().retry, ['other']);
  const order = { id: 'order', jobId: 'video', nodeId: 'video', canvasId: 'c', status: 'pending' } as VideoOrder;
  project.videoOrders!.push(order);
  assert.equal(plan().orders.get('video'), 'order');
  const job = { id: 'run', kind: 'workflow', status: 'error', projectId: 'p', canvasId: 'c',
    startedAt: 'start', finishedAt: 'end', progress: 100, workflowFailures: failures } as const;
  assert.throws(() => checkRetry(job, ['child'], project, canvas));
  assert.throws(() => checkRetry(job, ['video'], project, canvas));
  assert.throws(() => checkRetry(undefined, ['other'], project, canvas));
  const remaining = workflowFailures([], new Map(), new Set(), new Set(['other']), new Map(), failures);
  assert.deepEqual(remaining, failures.slice(0, 3));
  order.status = 'succeeded';
  assert.deepEqual(plan().retry, ['other']);
  order.status = 'saved';
  assert.deepEqual(plan().retry, ['child', 'end', 'other']);
  order.status = 'failed';
  assert.deepEqual(plan().retry, ['video', 'child', 'end', 'other']);
  canvas.nodes[0].data.lastJobId = 'newer';
  assert.deepEqual(plan().retry, ['other']);
});
