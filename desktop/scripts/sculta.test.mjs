import assert from 'node:assert/strict';
import { mkdtemp, readFile, readdir, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { ProjectStore } from '../../server/projects/store.ts';
import { buildScultaAsset, getScultaStatus, renderScultaGlbView } from '../../server/media/sculta.ts';
import { probeBundledSculta } from '../../server/media/sculta-bundled.ts';
import { stageSculta } from './sculta.mjs';

test('desktop Sculta builds offline, diagnoses damaged installs and retries without partial assets', async t => {
  const root = await mkdtemp(path.join(os.tmpdir(), '3D \u573a\u666f '));
  const original = process.env.PATH;
  process.env.PATH = '';
  t.after(() => { process.env.PATH = original; });
  t.after(() => rm(root, { recursive: true, force: true, maxRetries: 3 }));
  const dir = path.join(root, 'sculta');
  const env = { OPENTV_SCULTA_DIR: dir };
  const store = new ProjectStore(path.join(root, 'projects'));
  const { project } = await store.createProject({ name: 'Studio', kind: 'short-drama', aspectRatio: '16:9' });
  const build = () => buildScultaAsset(store, project.id, { code: 'b = box(1,1,1)', drawBlueprint: true }, env);
  const check = async issue => {
    const status = await getScultaStatus(env);
    assert.equal(status.available, false);
    assert.equal(status.issue, issue);
    await assert.rejects(build(), { code: 'SCULTA_UNAVAILABLE', issue });
    assert.deepEqual(await store.listProjectAssets(project.id), []);
    assert.ok(!(await readdir(project.rootDir)).some(name => name.startsWith('.sculta-')));
  };
  await check('files');
  const notice = await stageSculta(root);
  assert.match(notice, /Corresponding source: .*v0\.4\.7/);
  assert.match(notice, /GNU GENERAL PUBLIC LICENSE/);
  await rm(path.join(dir, 'wasm/sculta.wasm'));
  await check('files');
  await writeFile(path.join(dir, 'package.json'), '{}');
  await check('version');
  await stageSculta(root);
  for (const code of ['EACCES', 'EPERM']) {
    await assert.rejects(probeBundledSculta(dir, undefined, async () => {
      throw Object.assign(new Error('denied'), { code });
    }), { issue: 'blocked' });
  }
  const status = await getScultaStatus(env);
  assert.equal(status.mode, 'bundled');
  const models = path.join(project.rootDir, 'assets', '3d');
  await rm(models, { recursive: true, force: true });
  await writeFile(models, 'occupied');
  await assert.rejects(build(), { issue: 'storage' });
  assert.equal(await readFile(models, 'utf8'), 'occupied');
  await rm(models);
  const result = await build();
  assert.ok(result.previewAsset && result.blueprintAsset);
  assert.equal((await readFile(path.join(project.rootDir, result.glbAsset.relativePath))).toString('ascii', 0, 4), 'glTF');
  const view = await renderScultaGlbView(store, project.id, { glbRelativePath: result.glbAsset.relativePath, views: 'iso' }, env);
  assert.ok(view.previewAsset);
});
