import assert from 'node:assert/strict';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { ProviderService } from '../server/providers/store.ts';

test('BYOK tests and previews read metadata only and never echo upstream errors', async t => {
  const dir = await mkdtemp(join(tmpdir(), 'byok-'));
  t.after(() => rm(dir, { recursive: true, force: true }));
  const config = join(dir, 'config.json');
  const kinds = ['atlascloud', 'fal', 'wavespeed', 'openai-compatible'];
  await writeFile(config, JSON.stringify({ providers: kinds.map(kind => ({
    id: kind, kind, baseUrl: 'https://catalog.invalid', enabled: true, apiKey: 'fixture-saved',
  })) }));
  const service = new ProviderService(config);
  let status = 200;
  const calls: string[] = [];
  t.mock.method(globalThis, 'fetch', async (url: string, init: RequestInit) => {
    calls.push((init.method ?? 'GET') + ' ' + new URL(url).pathname);
    if (status !== 200) return Response.json({ error: { message: 'private upstream detail' } }, { status });
    return Response.json({ data: [{ id: 'chat' }] });
  });
  for (const input of [{}, { apiKey: 'fixture-draft' }, { catalogOnly: true }]) {
    assert.equal((await service.testProvider('atlascloud', input)).ok, true);
  }
  assert.deepEqual(calls, Array(3).fill('GET /api/v1/models'));
  for (status of [401, 402, 403, 404]) {
    for (const kind of kinds) {
      for (const catalogOnly of [true, false]) {
        const result = await service.testProvider(kind, { catalogOnly });
        assert.equal(result.ok, false);
        assert.match(result.message, new RegExp('HTTP ' + status));
        assert.doesNotMatch(JSON.stringify(result), /fixture-|private upstream/);
      }
    }
  }
  assert.ok(calls.every(call => /^GET .*\/models$/.test(call)));
  t.mock.method(globalThis, 'fetch', async () => new Response('<html>sign in</html>'));
  assert.equal((await service.testProvider('openai-compatible')).ok, false);
});

test('compatible probes retain only recognized error codes, even if the provider echoes private values', async t => {
  const { testCompatibleConnection, generateCompatibleText } = await import('../server/providers/compatible.ts');
  const baseUrl = 'https://relay.invalid/v1';
  const apiKey = 'fixture-private';
  let code = 'model_not_found';
  t.mock.method(globalThis, 'fetch', async () => Response.json({ error: { code, message: apiKey } }, { status: 400 }));
  for (code of ['model_not_found', 'insufficient_quota', 'insufficient_balance', 'untrusted']) {
    const result = await testCompatibleConnection({ baseUrl, apiKey });
    assert.equal(result.message, code === 'untrusted' ? 'Catalog HTTP 400' : code);
  }
  code = 'model_not_found';
  await assert.rejects(generateCompatibleText({ baseUrl, apiKey, model: 'fixture-model', messages: [] }),
    (error: Error) => error.message.includes(code) && !error.message.includes(apiKey));
});
