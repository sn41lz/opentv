import assert from 'node:assert/strict';
import { test } from 'node:test';
import { cleanEndpoint, endpointHint, probeHint, suggestedModel } from '../web/src/components/settings/byok.ts';
import { byok } from '../web/src/i18n/byok.ts';
import { locales } from '../web/src/i18n/locale.ts';
import { formatUserError } from '../web/src/utils/errorDisplay.ts';

const kind = 'openai-compatible';

test('suggestions follow the actual official endpoint and leave custom gateways alone', () => {
  for (const [endpoint, id] of [
    ['https://api.openai.com/v1', 'gpt-4.1-mini'],
    ['https://api.deepseek.com/v1', 'deepseek-v4-flash'],
    ['https://generativelanguage.googleapis.com/v1beta/openai', 'gemini-3.8-flash'],
    ['https://openrouter.ai/api/v1', 'openai/gpt-4.1-mini'],
    ['https://openrouter.ai', 'openai/gpt-4.1-mini'],
  ]) {
    assert.equal(suggestedModel(kind, ' ' + endpoint + '/// '), id);
    assert.equal(endpointHint(kind, endpoint, 'en-US'), undefined);
    assert.equal(suggestedModel('fal', endpoint), undefined);
  }
  assert.equal(cleanEndpoint(' https://relay.invalid/prefix/v1/// '), 'https://relay.invalid/prefix/v1');
  assert.equal(cleanEndpoint('https://relay.invalid/v1?route=/'), 'https://relay.invalid/v1?route=/');
  assert.equal(suggestedModel(kind, 'https://api.openai.com.invalid/v1'), undefined);
  assert.equal(endpointHint(kind, 'http://localhost:8188', 'en-US'), undefined);
});

for (const locale of locales) {
  test('BYOK field and access diagnostics in ' + locale, () => {
    const copy = byok[locale];
    const url = 'https://api.openai.com';
    assert.equal(endpointHint(kind, url, locale), copy.version);
    assert.equal(endpointHint(kind, url + '/v1/chat/completions/', locale), copy.path);
    assert.equal(endpointHint('fal', url + '/v1', locale), copy.protocol);
    assert.equal(endpointHint(kind, 'ftp://example.invalid', locale), copy.invalid);
    const hint = (message: string) => probeHint(message, url + '/v1', kind, locale);
    assert.equal(hint('Catalog HTTP 401'), copy.key);
    assert.equal(hint('Catalog HTTP 403'), copy.denied);
    assert.equal(hint('Catalog HTTP 402'), copy.balance);
    assert.equal(hint('Catalog HTTP 405'), copy.unverified);
    assert.equal(hint('Invalid model catalog.'), copy.protocol);
    assert.equal(hint('model_not_found'), copy.missing);
    assert.equal(formatUserError('Compatible chat failed (HTTP 404): model_not_found', locale), copy.missing);
    assert.equal(formatUserError('Compatible chat failed (HTTP 403)', locale), copy.denied);
  });
}
