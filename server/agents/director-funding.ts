import { agentModelRequest } from '../../shared/agent-model-id.ts';
import { DEFAULT_MODEL_BY_MODALITY } from '../../shared/model-defaults.ts';
import { fetchOpenDesignJson, getOpenDesignBearer, OPENDESIGN_WORKSPACES_PATH } from '../providers/opendesign.ts';
import type { ProviderService } from '../providers/store.ts';

// Allow one regional round trip. Even a stalled catalog or account lookup
// must not hold the composer for a second. Link still owns final admission.
const deadlineMs = 800;

export function confirmedShortfall(data: unknown, workspaceId: string, modelId: string) {
  if (!data || typeof data !== 'object') return false;
  const row = data as Record<string, unknown>;
  const snapshot = row.fundingSnapshot as { validUntil?: string } | undefined;
  return row.schemaVersion === 1 && row.workspaceId === workspaceId && row.modelId === modelId &&
    typeof row.workspaceMemberId === 'string' && Boolean(row.workspaceMemberId.trim()) &&
    row.fundingCheck === 'insufficient' && row.taskCheck === 'insufficient' && row.funding === 'gateway' &&
    (snapshot === undefined || Date.parse(snapshot?.validUntil ?? '') > Date.now()) &&
    typeof row.balanceUsd === 'string' && /^-?\d+(\.\d+)?$/.test(row.balanceUsd) &&
    Number.isFinite(Number(row.balanceUsd)) && Number(row.balanceUsd) <= 0;
}

async function resolvePlatform(providers: ProviderService, requested: string, pi: boolean, signal: AbortSignal) {
  const request = agentModelRequest(requested);
  if (request.providerId) return;
  if (pi) {
    const { selectAgentModel } = await import('./pi-models.ts');
    signal.throwIfAborted();
    const { source, model } = await selectAgentModel(providers, requested === 'default' ? '' : requested, signal);
    if (source.id !== 'opentv-vela') return;
    return { modelId: model.id, workspaceId: await source.workspaceId?.() };
  }
  const { model, provider } = await providers.resolveModel(request.model, 'text', undefined, signal, {
    requireTextModel: Boolean(request.model && request.model !== DEFAULT_MODEL_BY_MODALITY.text),
  });
  if (provider.kind !== 'opendesign-account') return;
  return { modelId: model.id.replace(/^opendesign:/, ''), workspaceId: (await providers.getAgentLinkProfile('turn'))?.workspaceId };
}

async function check(providers: ProviderService, requested: string, pi: boolean, scope: string | undefined, signal: AbortSignal) {
  const route = await resolvePlatform(providers, requested, pi, signal);
  if (!route?.workspaceId || !route.modelId || signal.aborted) return false;
  const { workspaceId, modelId } = route;
  const account = () => providers.getOpenDesignScopeOptions().then(options => getOpenDesignBearer(options, scope));
  const before = await account();
  if (before?.workspaceId !== workspaceId || signal.aborted) return false;
  const url = before.apiUrl + OPENDESIGN_WORKSPACES_PATH + '/' + encodeURIComponent(workspaceId) +
    '/billing/funding-check?modelId=' + encodeURIComponent(modelId);
  const result = await fetchOpenDesignJson(url, before.token, { workspaceId, signal });
  if (!result.ok || signal.aborted || !confirmedShortfall(result.data, workspaceId, modelId)) return false;
  const after = await account();
  return after?.workspaceId === workspaceId && after.token === before.token && !signal.aborted;
}

export async function directorShortfall(providers: ProviderService, requested: string, pi: boolean, scope?: string) {
  const controller = new AbortController();
  const deadline = Promise.withResolvers<boolean>();
  const timer = setTimeout(() => { controller.abort(); deadline.resolve(false); }, deadlineMs);
  try {
    return await Promise.race([check(providers, requested, pi, scope, controller.signal), deadline.promise]);
  } catch {
    // fail-open: only a confirmed model-specific shortfall can block sending.
    return false;
  } finally {
    clearTimeout(timer);
  }
}
