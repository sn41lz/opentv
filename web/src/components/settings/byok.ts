import { compatibleApiBase } from '../../../../shared/video-references.ts';
import type { ProviderKind } from '../../../../shared/types.ts';
import { byok } from '../../i18n/byok.ts';
import type { Locale } from '../../i18n/locale.ts';

const models = new Map([
  ['https://api.openai.com/v1', 'gpt-4.1-mini'],
  ['https://openrouter.ai/api/v1', 'openai/gpt-4.1-mini'],
  ['https://generativelanguage.googleapis.com/v1beta/openai', 'gemini-3.8-flash'],
  ['https://api.deepseek.com/v1', 'deepseek-v4-flash'],
  ['https://api.deepseek.com', 'deepseek-v4-flash'],
]);

const presetHosts = new Set(Array.from(models.keys(), base => new URL(base).hostname));

export function cleanEndpoint(raw: string) {
  const trimmed = raw.trim();
  return /^https?:\/\/[^/?#]+[^?#]*$/i.test(trimmed) ? trimmed.replace(/\/+$/, '') : trimmed;
}

export function suggestedModel(kind: ProviderKind, raw: string) {
  return kind === 'openai-compatible' ? models.get(compatibleApiBase(cleanEndpoint(raw))) : undefined;
}

export function endpointHint(kind: ProviderKind, raw: string, locale: Locale) {
  if (!raw.trim() || kind === 'local-video') return;
  const t = byok[locale];
  const url = URL.parse(compatibleApiBase(cleanEndpoint(raw)));
  if (!url || !['http:', 'https:'].includes(url.protocol) || url.username || url.password) return t.invalid;
  const { hostname, pathname } = url;
  if (/\/(?:models|chat\/completions|completions|images\/generations|responses|audio\/speech|v1\/v1)$/i.test(pathname)) return t.path;
  const compatible = kind === 'openai-compatible';
  if (hostname === 'api.openai.com' && compatible && pathname === '/') return t.version;
  if (presetHosts.has(hostname)) {
    if (!compatible || !models.has(cleanEndpoint(url.href))) return t.protocol;
  }
  if ((hostname === 'api.atlascloud.ai' && kind !== 'atlascloud') ||
      (hostname === 'api.wavespeed.ai' && kind !== 'wavespeed') ||
      (hostname === 'queue.fal.run' && kind !== 'fal')) return t.protocol;
}

export function probeHint(message: string, raw: string, kind: ProviderKind, locale: Locale) {
  const t = byok[locale];
  if (/HTTP 401|API key is required|Invalid API key/i.test(message)) return t.key;
  if (/HTTP 403/.test(message)) return t.denied;
  if (/HTTP 402|insufficient[_ ](?:balance|quota|credits)/i.test(message)) return t.balance;
  if (/model_not_found/i.test(message)) return t.missing;
  if (kind === 'openai-compatible' && /HTTP 404/.test(message) && URL.parse(raw)?.pathname === '/' && !suggestedModel(kind, raw)) return t.version + ' ' + t.unverified;
  if (/HTTP (404|405|501)|returned 0 models|Failed to fetch the model catalog/.test(message)) return t.unverified;
  if (/Invalid model catalog|HTTP (400|415|422)/.test(message)) return t.protocol;
}
