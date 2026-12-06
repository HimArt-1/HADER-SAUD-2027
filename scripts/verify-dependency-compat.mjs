import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createRequire } from 'node:module';
import { pathToFileURL } from 'node:url';
import { mkdtemp, mkdir, writeFile, readFile, rm, access, symlink } from 'node:fs/promises';
import { closeSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';

const require = createRequire(import.meta.url);
const builderRequire = createRequire(require.resolve('app-builder-lib'));
const installerRequire = createRequire(builderRequire.resolve('electron-winstaller/package.json'));
const temp = installerRequire('temp');
const cleanup = createRequire(installerRequire.resolve('temp'))('rimraf');
const exists = (file) => access(file).then(() => true, () => false);

test('desktop ASAR archives remain readable by the Windows installer', async (t) => {
  const root = await mkdtemp(path.join(tmpdir(), 'hader-asar-'));
  t.after(() => rm(root, { recursive: true, force: true }));
  const source = path.join(root, 'source');
  await mkdir(source);
  const manifest = JSON.stringify({ name: 'hader-test', version: '1.0.0' });
  await writeFile(path.join(source, 'package.json'), manifest);
  const asar = await import(pathToFileURL(builderRequire.resolve('@electron/asar')).href);
  const archive = path.join(root, 'app.asar');
  await asar.createPackage(source, archive);
  assert.ok(asar.listPackage(archive).includes('/package.json'));
  assert.equal(installerRequire('@electron/asar').extractFile(archive, 'package.json').toString(), manifest);
  const universal = await import(pathToFileURL(builderRequire.resolve('@electron/universal')).href);
  assert.equal(typeof universal.makeUniversalApp, 'function');
});

test('desktop tar archives still support create and extract', async (t) => {
  const root = await mkdtemp(path.join(tmpdir(), 'hader-tar-'));
  t.after(() => rm(root, { recursive: true, force: true }));
  const source = path.join(root, 'source');
  const output = path.join(root, 'output');
  await mkdir(source);
  await mkdir(output);
  await writeFile(path.join(source, 'payload.txt'), 'حاضر');
  const tar = builderRequire('tar');
  const archive = path.join(root, 'app.tar.gz');
  await tar.create({ file: archive, cwd: source, gzip: true }, ['payload.txt']);
  await tar.extract({ file: archive, cwd: output });
  assert.equal(await readFile(path.join(output, 'payload.txt'), 'utf8'), 'حاضر');
});

test('Windows installer temp files and directories are cleaned asynchronously and synchronously', async () => {
  const { createTempDir } = installerRequire('./lib/temp-utils.js');
  const dir = await createTempDir('hader-installer-');
  await writeFile(path.join(dir, 'artifact.txt'), 'temporary build output');
  const file = temp.openSync('hader-installer-file-');
  closeSync(file.fd);
  await temp.cleanup();
  assert.equal(await exists(dir), false);
  assert.equal(await exists(file.path), false);
  const syncDir = temp.mkdirSync('hader-sync-');
  temp.cleanupSync();
  assert.equal(await exists(syncDir), false);
});

test('temporary cleanup treats glob characters literally and does not follow symlinks', async (t) => {
  const root = await mkdtemp(path.join(tmpdir(), 'hader-cleanup-'));
  t.after(() => rm(root, { recursive: true, force: true }));
  const retained = path.join(root, 'retained.txt');
  const target = path.join(root, 'literal[abc]{1,2}');
  await writeFile(retained, 'keep');
  await mkdir(target);
  await symlink(retained, path.join(target, 'link'));
  await new Promise((resolve, reject) => cleanup(target, { maxBusyTries: 6 }, err => err ? reject(err) : resolve()));
  assert.equal(await exists(target), false);
  assert.equal(await readFile(retained, 'utf8'), 'keep');
  cleanup.sync(target, { maxBusyTries: 6 }); // Already removed paths are harmless.
  assert.throws(() => cleanup.sync(path.parse(root).root), /non-root/);
  await assert.rejects(new Promise((resolve, reject) => cleanup('relative-path', {}, err => err ? reject(err) : resolve())), /absolute/);
});

test('Workbox precaching respects absolute ignores when the build path contains braces', async (t) => {
  const root = await mkdtemp(path.join(tmpdir(), 'hader-{fixture}-'));
  t.after(() => rm(root, { recursive: true, force: true }));
  await mkdir(path.join(root, 'private'));
  await writeFile(path.join(root, 'index.html'), '<main>حاضر</main>');
  await writeFile(path.join(root, 'private', 'excluded.html'), 'must not be cached');
  const { getManifest } = require('workbox-build');
  const result = await getManifest({
    globDirectory: root,
    globPatterns: ['**/*.html'],
    globIgnores: [path.join(root, 'private/**')],
  });
  assert.deepEqual(result.manifestEntries.map(entry => entry.url), ['index.html']);
  assert.deepEqual(result.warnings, []);
});
