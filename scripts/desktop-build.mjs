#!/usr/bin/env node

import { spawnSync } from 'node:child_process';
import { chmodSync, copyFileSync, existsSync, globSync, mkdirSync, readFileSync, renameSync, rmSync } from 'node:fs';
import { homedir, platform } from 'node:os';
import { basename, join, resolve } from 'node:path';

const root = resolve(import.meta.dirname, '..');
const isWindows = platform() === 'win32';
const isLinux = platform() === 'linux';

for (const name of ['.env.local', '.env']) {
  const envFile = resolve(root, name);
  if (existsSync(envFile)) process.loadEnvFile(envFile);
}

const bundleArgs = process.argv.slice(2);

const LINUXDEPLOY_EXCLUDED_LIBRARIES = [
  'libgst*',
  'libglib-2.0.so*',
  'libgobject-2.0.so*',
  'libgio-2.0.so*',
  'libgmodule-2.0.so*',
  'libgthread-2.0.so*',
  'libmount.so*',
  'libblkid.so*',
  'libselinux.so*',
].join(';');

function run(command, args, env = process.env) {
  const result = spawnSync(command, args, {
    cwd: root,
    env,
    stdio: 'inherit',
    shell: isWindows,
  });
  if (result.status !== 0) {
    process.exit(result.status ?? 1);
  }
}

function tauriArgs(bundleArgs, cargoArgs = []) {
  const args = ['exec', 'tauri', 'build', ...bundleArgs];
  if (cargoArgs.length > 0) {
    args.push('--', ...cargoArgs);
  }
  return args;
}

// Rename into place so a running AppImage keeps its old file instead of failing with ETXTBSY.
function copyAppImage(images, outputDir) {
  const { version } = JSON.parse(readFileSync(resolve(root, 'package.json'), 'utf-8'));
  const image = images.find((path) => basename(path).startsWith(`Zinga_${version}_`));
  if (!image) {
    process.stderr.write(`No AppImage found for version ${version}.\n`);
    process.exit(1);
  }
  const outputName = process.env.ZINGA_APPIMAGE_OUTPUT_NAME?.trim().replace(/\.AppImage$/, '');
  const targetDir = resolve(root, outputDir.replace(/^~(?=\/|$)/, homedir()));
  const target = join(targetDir, outputName ? `${outputName}.AppImage` : basename(image));
  const temp = `${target}.tmp`;
  mkdirSync(targetDir, { recursive: true });
  try {
    copyFileSync(image, temp);
    chmodSync(temp, 0o755);
    renameSync(temp, target);
  } finally {
    rmSync(temp, { force: true });
  }
  process.stdout.write(`Copied AppImage to ${target}\n`);
}

const env = { ...process.env };
if (process.env.CI) {
  env.CI = 'true';
}

const cargoArgs = (process.env.ZINGA_CARGO_ARGS || '')
  .split(/\s+/)
  .map((part) => part.trim())
  .filter(Boolean);

if (isLinux) {
  env.LINUXDEPLOY_EXCLUDED_LIBRARIES = LINUXDEPLOY_EXCLUDED_LIBRARIES;
  run('pnpm', tauriArgs(bundleArgs, cargoArgs), env);

  const targetDir = process.env.CARGO_TARGET_DIR || resolve(root, 'src-tauri/target');
  const images = globSync(`${targetDir.replaceAll('\\', '/')}/release/bundle/appimage/*.AppImage`);
  if (images.length === 0) {
    process.stderr.write('No AppImage artifacts found to patch.\n');
    process.exit(1);
  }
  run('sh', ['scripts/fix-appimage.sh', ...images], env);
  const outputDir = process.env.ZINGA_APPIMAGE_OUTPUT_DIR?.trim();
  if (outputDir) copyAppImage(images, outputDir);
  process.exit(0);
}

if (isWindows) {
  // Official GStreamer Windows MSIs are often unavailable from CI mirrors.
  // Ship NSIS without the local-player feature; UPnP/ffmpeg still works.
  const windowsCargoArgs = cargoArgs.length > 0 ? cargoArgs : ['--no-default-features'];
  run('pnpm', tauriArgs(bundleArgs.length > 0 ? bundleArgs : ['-b', 'nsis'], windowsCargoArgs), env);
  process.exit(0);
}

run('pnpm', tauriArgs(bundleArgs, cargoArgs), env);
