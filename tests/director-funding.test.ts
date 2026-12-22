import assert from 'node:assert/strict';
import { once } from 'node:events';
import { existsSync } from 'node:fs';
import { mkdir, mkdtemp, writeFile } from 'node:fs/promises';
import { createServer as httpServer } from 'node:http';
import { tmpdir } from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { confirmedShortfall, previewDirectorFunding } from '../server/agents/director-funding.ts';
import { createServer } from '../server/index.ts';
import { browserTestConfig, resolveChromeBinary } from './helpers/browser.ts';
import { manageOpenDesignFixture } from './opendesign-fixture.ts';

const empty = {
  schemaVersion: 1, workspaceId: 'studio', workspaceMemberId: 'member', modelId: 'director',
  balanceUsd: '0.0000', funding: 'gateway', fundingCheck: 'insufficient', taskCheck: 'insufficient',
};

test('only an explicit, current shortfall for this model and workspace blocks a turn', () => {
  const blocked = (patch: object) => confirmedShortfall({ ...empty, ...patch }, 'studio', 'director');
  assert.ok(blocked({}));
  assert.ok(blocked({ balanceUsd: '-0.02' }));
  for (const field of Object.keys(empty)) assert.equal(blocked({ [field]: undefined }), false, field);
  for (const patch of [
    { balanceUsd: '0.0001' }, { balanceUsd: '' }, { workspaceId: 'other' }, { modelId: 'other' },
    { funding: 'coding_plan' }, { fundingCheck: 'available' }, { taskCheck: 'ready' },
    { taskCheck: 'requires_recovery' }, { fundingSnapshot: { validUntil: '2020-01-01T00:00:00Z' } },
  ]) assert.equal(blocked(patch), false);
});

test('director retains a blocked home draft and checks fresh funding once on double Continue', { timeout: 90000 }, async t => {
  const executablePath = resolveChromeBinary();
  const webDistDir = path.resolve(import.meta.dirname, '../web/dist');
  if (!executablePath || !existsSync(path.join(webDistDir, 'index.html'))) return t.skip('Requires browser and built UI');
  const home = await mkdtemp(path.join(tmpdir(), 'director-funding-'));
  const fixture = manageOpenDesignFixture(t, home);
  const amr = path.join(home, '.amr');
  fixture.setEnvironment({
    HOME: home, USERPROFILE: home, LOCALAPPDATA: home, XDG_CONFIG_HOME: home,
    AMR_HOME: amr, OPENTV_HOME: path.join(home, '.opentv'), OPENTV_TELEMETRY: '0',
    OPENTV_VELA_BIN: path.join(home, 'no-vela'),
  });
  const workspace = { workspaceId: 'studio', workspaceType: 'personal', workspaceName: 'Studio', isDefault: true,
    workspaceMemberId: 'member', role: 'owner', lifecycleState: 'active' };
  let mode = 'empty';
  const queries: string[] = [];
  let completions = 0;
  const link = httpServer((req, res) => {
    const target = req.url ?? '';
    const json = (body: unknown) => res.end(JSON.stringify(body));
    if (target.endsWith('/workspaces')) return json({ items: [workspace] });
    if (target.endsWith('/current')) return json(workspace);
    if (target.endsWith('/snapshot')) return json({ ...workspace, wallet: { balanceUsd: '0' } });
    if (target.includes('/funding-check?')) {
      queries.push(target);
      if (mode === 'timeout') return;
      if (mode === 'failure') return res.writeHead(503).end();
      return json(mode === 'empty' ? empty : { ...empty, balanceUsd: '2.00', taskCheck: 'ready', fundingCheck: 'available' });
    }
    if (target === '/v1/models') return json({ data: [{ id: 'director', default: true }] });
    if (target !== '/v1/chat/completions') return res.writeHead(404).end();
    completions++;
    res.writeHead(200, { 'Content-Type': 'text/event-stream' });
    const choices = [{ index: 0, delta: { role: 'assistant', content: 'Scene 1 · Sunrise' }, finish_reason: 'stop' }];
    res.end('data: ' + JSON.stringify({ id: 'chat', model: 'director', choices }) + '\n\ndata: [DONE]\n\n');
  });
  fixture.trackUpstream(link);
  link.listen(0, '127.0.0.1');
  await once(link, 'listening');
  const address = link.address();
  assert.ok(address && typeof address !== 'string');
  const apiUrl = 'http://127.0.0.1:' + address.port;
  await mkdir(amr);
  await writeFile(path.join(amr, 'config.json'), JSON.stringify({
    profiles: { prod: { controlKey: 'fixture', runtimeKey: 'fixture-runtime', user: { id: 'member' }, apiUrl, linkUrl: apiUrl } },
  }));
  const handle = await createServer({
    projectsDir: path.join(home, 'projects'), configPath: path.join(home, 'config.json'),
    templatesPath: path.join(home, 'templates.json'), enableWatcher: false, webDistDir,
  });
  fixture.trackStudio(handle);
  const { url } = await handle.listen(0, '127.0.0.1');
  const account = await handle.providers.getAccountStatus();
  assert.equal(account.workspaceId, 'studio');
  for (mode of ['failure', 'timeout']) {
    assert.equal((await previewDirectorFunding(handle.providers, true, 'opendesign:director', true)).blocked, false);
  }
  assert.equal(queries.length, 2);
  mode = 'empty';
  assert.equal((await previewDirectorFunding(handle.providers, true, 'byok:custom:director', true)).blocked, false);
  assert.equal((await previewDirectorFunding(handle.providers, true, 'opendesign:director', true, 'old-scope')).blocked, false);
  assert.equal((await previewDirectorFunding(handle.providers, false, 'opendesign:director', false)).blocked, false);
  assert.equal(queries.length, 2);
  queries.length = 0;
  const browser = await fixture.launchBrowser({ executablePath, args: ['--no-sandbox', '--disable-gpu'] });
  for (const [locale, draft, title, local, key] of [
    ['en-US', 'Plan a sunrise scene by the sea', 'Insufficient balance', 'Use a local agent', 'Use my API key'],
    ['zh-CN', '为海边日出设计一组分镜', '余额不足', '用本机 Agent', '用自己的密钥'],
  ] as const) {
    await handle.providers.updateUserSettings({ locale });
    mode = 'empty';
    completions = 0;
    queries.length = 0;
    const page = await browser.newPage();
    await page.setViewport({ width: 1440, height: 900 });
    page.setDefaultTimeout(20000);
    await page.setRequestInterception(true);
    const turns: string[] = [];
    const payloads: Array<{ mentions: unknown[]; attachments: unknown[] }> = [];
    page.on('request', req => {
      const { origin, pathname } = new URL(req.url());
      if (origin !== url) return req.abort();
      if (pathname.endsWith('/turn')) {
        turns.push(req.url());
        payloads.push(JSON.parse(req.postData()!));
      }
      if (pathname === '/api/skills') return req.respond({ contentType: 'application/json', body: JSON.stringify({
        source: { stale: false }, hosts: [], skills: [{ id: 'storyboard-script-breakdown', titleEn: 'Storyboard', titleZh: '分镜',
          slashCommand: '/storyboard', enabled: true }],
      }) });
      if (pathname === '/api/models') {
        const model = { id: 'opendesign:director', name: 'Director', displayName: 'Director', modality: 'text',
          isDefault: true, providerKind: 'opendesign-account', providerId: 'opendesign-account', categories: [] };
        return req.respond({ contentType: 'application/json', body: JSON.stringify([model]) });
      }
      return req.continue();
    });

    await page.goto(url, { waitUntil: 'domcontentloaded' });
    await page.waitForSelector('[data-testid="home-agent-picker"][data-value="opendesign:director"]');
    await page.keyboard.press('Escape');
    await page.type('[data-testid="home-composer-input"]', '/');
    await page.locator('[data-testid="home-slash-skill-storyboard-script-breakdown"]').click();
    const file = path.join(home, 'scene.txt');
    await writeFile(file, 'Sunrise');
    const upload = await page.waitForSelector('input[data-testid="home-attach-files-input"]');
    await upload!.uploadFile(file);
    await page.type('[data-testid="home-composer-input"]', draft);
    await page.keyboard.press('Enter');
    const card = '[data-testid="director-funding"]';
    await page.waitForSelector(card);
    assert.equal(completions, 0);
    assert.equal(turns.length, 1);
    assert.deepEqual(queries, ['/api/v1/workspaces/studio/billing/funding-check?modelId=director']);
    const session = await (await fetch(turns[0].slice(0, -5))).json();
    assert.deepEqual(session.session.messages, []);
    assert.equal(await page.$eval('.otv-agent-composer textarea', el => (el as HTMLTextAreaElement).value), draft);
    const capture = async (name: string) => {
      if (browserTestConfig.screenshots) await page.screenshot({ path: path.join(browserTestConfig.screenshots, locale + '-' + name + '.png') });
    };
    assert.match(await page.$eval('.otv-agent-composer', el => el.textContent ?? ''), /scene.txt/);
    assert.ok(await page.$eval(card, (el, text) => el.textContent?.includes(text), title));
    await capture('blocked');
    const action = (label: string) => page.$eval('[data-testid="director-funding"]', (el, name) => {
      const button = [...el.querySelectorAll('button')].find(item => item.textContent === name);
      if (!button) throw new Error('Missing recovery action');
      button.click();
    }, label);
    await action(local);
    await page.waitForSelector('[data-testid="agent-composer-model-picker"][aria-expanded="true"]');
    await page.keyboard.press('Escape');
    await action(key);
    await page.waitForFunction(() => location.pathname.includes('settings'));
    await page.goBack();
    await page.waitForSelector(card);
    await page.waitForFunction(() => document.querySelector('.otv-agent-composer')?.textContent?.includes('scene.txt'));
    assert.equal(turns.length, 1);
    assert.equal(completions, 0);
    mode = 'funded';
    await page.$eval(card + ' button:last-child', el => { (el as HTMLButtonElement).click(); (el as HTMLButtonElement).click(); });
    await page.waitForFunction(() => document.body.innerText.includes('Scene 1')).catch(async error => { await capture('failed'); throw error; });
    await page.waitForSelector(card, { hidden: true });
    assert.equal(queries.length, 2);
    assert.equal(turns.length, 2);
    assert.equal(completions, 1);
    assert.equal(payloads[0].attachments.length, 1);
    assert.equal(payloads[0].mentions.length, 1);
    assert.equal((payloads[0].mentions[0] as { kind: string }).kind, 'skill');
    assert.deepEqual(payloads[1].attachments, payloads[0].attachments);
    assert.deepEqual(payloads[1].mentions, payloads[0].mentions);
    await capture('continued');
    await page.close();
  }
});
