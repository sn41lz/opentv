import childProcess from 'node:child_process';
import fs from 'node:fs/promises';
import { syncBuiltinESMExports } from 'node:module';
import { generationDiagnostics } from '../../server/failure-diagnostics.ts';
import isolateSculta from './isolate-sculta.cjs';
import assert from 'node:assert/strict';
import { mkdtemp, readFile, readdir, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { ProjectStore } from '../../server/projects/store.ts';
import { buildScultaAsset, getScultaStatus, renderScultaGlbView } from '../../server/media/sculta.ts';
import { prepareScultaFolders, probeBundledSculta } from '../../server/media/sculta-bundled.ts';
import { stageSculta } from './sculta.mjs';

test('desktop Sculta builds offline, diagnoses damaged installs and retries without partial assets', async t => {
  const root = await mkdtemp(path.join(os.tmpdir(), '3D \u573a\u666f '));
  t.after(await isolateSculta());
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
  assert.ok(notice.includes(await readFile(path.join(dir, 'NOTICE.txt'), 'utf8')));
  assert.match(notice, /GNU GENERAL PUBLIC LICENSE/);
  await rm(path.join(dir, 'wasm/sculta.wasm'));
  await check('files');
  await writeFile(path.join(dir, 'package.json'), 'null');
  await check('version');
  await stageSculta(root);
  await assert.rejects(probeBundledSculta(dir, undefined, async () => ({
    exitCode: 0, stdout: 'bad response', stderr: '',
  })), { issue: 'runtime' });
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

test('version probes are optional and native selection depends on a working eval', async t => {
  const root = await mkdtemp(path.join(os.tmpdir(), 'sculta-native-'));
  t.after(() => rm(root, { recursive: true, force: true, maxRetries: 3 }));
  await stageSculta(root);
  const env = { SCULTA_BIN: process.execPath };
  const bundled = { ...env, OPENTV_SCULTA_DIR: path.join(root, 'sculta') };
  const spawn = childProcess.spawn;
  let version = 'throw';
  let broken = false;
  const mock = t.mock.method(childProcess, 'spawn', (file, args, opts) => {
    if (file === process.execPath && args[0] === '--version') {
      if (version === 'throw') throw Object.assign(new Error('missing interpreter'), { code: 'ENOENT' });
      return spawn(file, ['-e', 'console.log(process.argv[1]);process.exitCode=Number(process.argv[2])',
        version, version === 'usage' ? '1' : '0'], opts);
    }
    if (file === process.execPath && args[0] === 'eval') {
      return spawn(file, ['-e', 'process.stdin.resume();console.log(JSON.stringify({ok:process.argv[1]==="yes"}))',
        broken ? 'no' : 'yes'], opts);
    }
    return spawn(file, args, opts);
  });
  syncBuiltinESMExports();
  t.after(() => { mock.mock.restore(); syncBuiltinESMExports(); });
  for (version of ['throw', 'usage']) {
    const status = await getScultaStatus(env);
    assert.equal(status.mode, 'native');
    assert.equal(status.version, undefined);
  }
  for (version of ['sculta-cli 0.4.7', 'sculta v0.4.7']) {
    const status = await getScultaStatus(bundled);
    assert.equal(status.mode, 'native');
    assert.equal(status.version, version);
  }
  broken = true;
  assert.equal((await getScultaStatus(bundled)).mode, 'bundled');
});

test('Sculta storage errors retain their OS codes and diagnostic categories', async t => {
  const root = await mkdtemp(path.join(os.tmpdir(), 'sculta-storage-'));
  t.after(() => rm(root, { recursive: true, force: true, maxRetries: 3 }));
  let code;
  const mock = t.mock.method(fs, 'open', async () => { throw Object.assign(new Error('private path'), { code }); });
  syncBuiltinESMExports();
  t.after(() => { mock.mock.restore(); syncBuiltinESMExports(); });
  for (code of ['ENOSPC', 'EDQUOT', 'EACCES', 'EPERM', 'EROFS']) {
    await assert.rejects(prepareScultaFolders(root, ['3d']), error => {
      assert.equal(error.code, code);
      assert.match(error.message, /^Sculta setup \[storage\]/);
      assert.doesNotMatch(error.message, /private path/);
      const props = generationDiagnostics({ nodeType: 'stage3d', modelProvider: 'sculta',
        outcome: 'failure', scultaStage: 'build', error });
      assert.equal(props.failure_reason, ['ENOSPC', 'EDQUOT'].includes(code) ? 'disk_full' : 'permission');
      return true;
    });
  }
});
