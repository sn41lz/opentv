import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { mkdtemp } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { createServer } from '../server/index.ts';
import { browserTestConfig } from './helpers/browser.ts';
import { manageOpenDesignFixture } from './opendesign-fixture.ts';

for (const locale of ['zh-CN', 'en-US'] as const) test('workflow failures ' + locale, async t => {
  const { executablePath, screenshots } = browserTestConfig;
  if (!executablePath || !existsSync('web/dist/index.html')) return t.skip('Requires build and Chrome');
  const home = await mkdtemp(path.join(os.tmpdir(), 'workflow-retry-'));
  const fixture = manageOpenDesignFixture(t, home);
  fixture.setEnvironment({ HOME: home, PATH: browserTestConfig.path, OPENTV_TELEMETRY: '0' });
  const studio = await createServer({
    projectsDir: path.join(home, 'projects'), configPath: path.join(home, 'config.json'),
    templatesPath: path.join(home, 'templates.json'), enableWatcher: false, tracking: { spmA: null },
  });
  fixture.trackStudio(studio);
  await studio.providers.updateUserSettings({ locale });
  const { store } = studio;
  const { project, canvas } = await store.createProject({ name: 'Night train' });
  for (const [i, label] of ['Platform', 'Departure', 'Window'].entries()) {
    await store.addNode(project.id, canvas.id, {
      id: 'image-' + i, type: 'image', position: { x: 50 + i * 410, y: 150 },
      data: { label, prompt: 'Night train at a quiet station', status: i === 2 ? 'idle' : 'error',
        errorMessage: ['Network timeout', 'content_policy_violation'][i] },
    });
  }
  await store.updateCanvas(project.id, canvas.id, { edges: [{ id: 'next', source: 'image-0', target: 'image-2' }] });
  const { url } = await studio.listen(0, '127.0.0.1');
  const browser = await fixture.launchBrowser({ executablePath, args: ['--no-sandbox', '--disable-gpu'] });
  const page = await browser.newPage();
  page.setDefaultTimeout(8000);
  await page.setViewport({ width: 1440, height: 900 });
  await page.goto(url + '/projects/' + project.id + '/canvas/' + canvas.id);
  await page.waitForSelector('.react-flow__node');
  const now = new Date().toISOString();
  studio.executor.finishJob({ id: 'run', projectId: project.id, canvasId: canvas.id, kind: 'workflow',
    status: 'error', progress: 0, startedAt: now, finishedAt: now, error: 'Network timeout',
    workflowFailures: [{ nodeId: 'image-0', reason: 'network' }, { nodeId: 'image-1', reason: 'policy' },
      { nodeId: 'image-2', reason: 'skipped', sources: ['image-0'] }] });
  await page.evaluate(() => document.fonts.ready);
  await page.waitForSelector('.otv-recovery');
  assert.match(await page.$eval('.otv-recovery', el => el.textContent ?? ''), /\(3\)/);
  if (screenshots) await page.screenshot({ path: path.join(screenshots, 'after-' + locale + '.png') });
  await page.click('.otv-recovery-list button');
  await page.waitForSelector('.react-flow__node.selected[data-id="image-0"]');
  await page.setViewport({ width: 640, height: 800 });
  assert.ok(await page.$eval('.otv-recovery', el => el.scrollWidth <= el.clientWidth));
  await page.close();
});
