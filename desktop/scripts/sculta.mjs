import { copyFile, mkdir, readFile } from 'node:fs/promises';
import { join } from 'node:path';

export async function stageSculta(stage) {
  const source = join(import.meta.dirname, '../node_modules/sculta-3d');
  const destination = join(stage, 'sculta');
  for (const dir of ['bin', 'lib', 'wasm']) await mkdir(join(destination, dir), { recursive: true });
  for (const file of ['package.json', 'LICENSE', 'bin/sculta.mjs', 'bin/blend-bridge.mjs',
    'lib/index.mjs', 'lib/edge.mjs', 'wasm/sculta.wasm']) {
    await copyFile(join(source, file), join(destination, file));
  }
  const { version, license } = JSON.parse(await readFile(join(source, 'package.json'), 'utf8'));
  const url = 'https://github.com/wrong-nebula/sculta/archive/refs/tags/v' + version + '.tar.gz';
  return '\nsculta-3d@' + version + ' (' + license + ')\nCorresponding source: ' + url + '\n' +
    await readFile(join(source, 'LICENSE'), 'utf8');
}
