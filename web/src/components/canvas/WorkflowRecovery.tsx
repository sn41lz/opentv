import React, { useRef, useState } from 'react';
import { Alert } from 'open-design-ui/alert';
import { Button } from 'open-design-ui/button';
import { useAppStore } from '@/store/useAppStore';
import { workflowRecovery } from '@/store/workflowRecovery';
import { recoveryCopy } from '@/i18n/workflow-failure';

export function WorkflowRecovery() {
  const canvas = useAppStore(s => s.getActiveCanvas());
  const project = useAppStore(s => s.getActiveProject());
  const jobs = useAppStore(s => s.jobs);
  const copy = recoveryCopy[useAppStore(s => s.locale)];
  const [dismissed, dismiss] = useState<string>();
  const [busy, setBusy] = useState(false);
  const cursor = useRef(new Map<string, number>());
  if (!canvas || !project) return null;
  const local = jobs.filter(j => j.projectId === project.id && j.canvasId === canvas.id);
  const job = local.find(j => j.kind === 'workflow');
  if (!job?.workflowFailures?.length || job.id === dismissed || !job.finishedAt) return null;
  const { groups, retry, orders } = workflowRecovery(canvas, project, job.workflowFailures);
  if (!groups.size) return null;
  const disabled = busy || local.some(j => !j.finishedAt && j.cancellable) ||
    canvas.nodes.some(n => n.data.status === 'running' || n.data.status === 'queued');
  const run = async (order?: string) => {
    setBusy(true);
    const state = useAppStore.getState();
    try {
      if (order) await state.recoverVideoOrder(order);
      else if (retry.length) await state.runWorkflow({ nodeIds: retry });
    } finally {
      setBusy(false);
    }
  };
  return (
    <div className="otv-toast-stack otv-workflow-errors" onDoubleClick={e => e.stopPropagation()}>
      <Alert className="otv-toast otv-recovery" variant="error" compact closable closeLabel={copy.close}
        onClose={() => dismiss(job.id)}
        description={
          <span className="otv-recovery-list">
            {[...groups].map(([reason, ids]) => (
              <Button key={reason} type="button" size="xs" variant="ghost" title={copy.locate} onClick={() => {
                const index = cursor.current.get(reason) ?? 0;
                useAppStore.getState().requestFocusNode(ids[index % ids.length]);
                cursor.current.set(reason, index + 1);
              }}>{copy[reason]} ({ids.length})</Button>
            ))}
            {orders.size > 0 && (
              <Button type="button" size="xs" variant="secondary" disabled={disabled}
                onClick={() => void run(orders.values().next().value)}>{copy.query}</Button>
            )}
            {retry.length > 0 && (
              <Button type="button" size="xs" variant="secondary" disabled={disabled}
                onClick={() => void run()}>{copy.retry} ({retry.length})</Button>
            )}
          </span>
        }
      />
    </div>
  );
}
