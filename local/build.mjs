// Builds the app that people download, for the kind of computer this runs on. Use: npm run build
// It puts Node.js and the app's own files into one program. Nothing else is added or downloaded, except the Windows icon tool.
import { execFileSync } from 'node:child_process';
import { chmodSync, copyFileSync, cpSync, mkdirSync, readdirSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

const root = join(import.meta.dirname, '..'), out = join(root, 'dist'), { version } = JSON.parse(readFileSync(join(root, 'package.json'), 'utf8'));
const NAME = 'Your Job For You', win = process.platform === 'win32', mac = process.platform === 'darwin', run = (f, ...a) => execFileSync(f, a, { stdio: 'inherit' });
rmSync(out, { recursive: true, force: true }); mkdirSync(out);

const assets = Object.fromEntries(['package.json', 'index.html', 'check.html', 'app.css', 'local/chatgpt.mjs', 'local/google.mjs', 'local/server.mjs', 'local/startup.mjs', 'local/background.mjs',
  ...['js', 'icons', 'instructions', 'sample'].flatMap(d => readdirSync(join(root, d)).map(f => `${d}/${f}`))].map(f => [f, join(root, f)]));
let node = process.execPath;
if (win) {
  // The icon has to go in before the app does.
  const png = readFileSync(join(root, 'icons/256.png')), head = Buffer.alloc(22);
  head.writeUInt16LE(1, 2); head.writeUInt16LE(1, 4); head.writeUInt16LE(1, 10); head.writeUInt16LE(32, 12); head.writeUInt32LE(png.length, 14); head.writeUInt32LE(22, 18);
  writeFileSync(join(out, 'app.ico'), Buffer.concat([head, png]));
  node = join(out, 'node.exe'); copyFileSync(process.execPath, node); chmodSync(node, 0o755);
  const { rcedit } = await import('rcedit');
  await rcedit(node, { icon: join(out, 'app.ico'), 'file-version': version, 'product-version': version, 'version-string': { ProductName: NAME, FileDescription: NAME, CompanyName: '', LegalCopyright: 'Includes Node.js', OriginalFilename: `${NAME}.exe`, InternalName: NAME } });
}
const made = join(out, win ? `${NAME}.exe` : 'app');
writeFileSync(join(out, 'sea.json'), JSON.stringify({ main: join(root, 'app.mjs'), mainFormat: 'module', executable: node, output: made, disableExperimentalSEAWarning: true, useVfs: true, execArgvExtension: 'none', assets }));
run(process.execPath, '--build-sea', join(out, 'sea.json')); rmSync(join(out, 'sea.json'));

if (win) {
  // Marks it as a windowed program, so no black box opens with it.
  const exe = readFileSync(made), at = exe.readUInt32LE(0x3c) + 24 + 68; if (exe.readUInt16LE(at) !== 3) throw new Error('Unexpected program layout.');
  exe.writeUInt16LE(2, at); writeFileSync(made, exe); rmSync(node); rmSync(join(out, 'app.ico'));
}
if (mac) {
  // A small script starts the program and ends, so opening the app again always brings its window back.
  const app = join(out, `${NAME}.app/Contents`), set = join(out, 'app.iconset'); mkdirSync(join(app, 'MacOS'), { recursive: true }); mkdirSync(join(app, 'Resources')); mkdirSync(set);
  cpSync(made, join(app, 'Resources/app')); rmSync(made);
  writeFileSync(join(app, 'MacOS/start'), '#!/bin/sh\nnohup "$(dirname "$0")/../Resources/app" >/dev/null 2>&1 &\n'); chmodSync(join(app, 'MacOS/start'), 0o755);
  for (const [name, size] of [['128x128', 128], ['256x256', 256], ['512x512', 512]]) run('sips', '-z', `${size}`, `${size}`, join(root, 'icons/512.png'), '--out', join(set, `icon_${name}.png`));
  run('iconutil', '-c', 'icns', set, '-o', join(app, 'Resources/app.icns')); rmSync(set, { recursive: true });
  const info = { CFBundleName: NAME, CFBundleDisplayName: NAME, CFBundleIdentifier: 'io.github.harrisongreener.your-job-for-you', CFBundleExecutable: 'start', CFBundleIconFile: 'app', CFBundlePackageType: 'APPL', CFBundleVersion: version, CFBundleShortVersionString: version, NSLocalNetworkUsageDescription: 'Lets your phone open the app through this computer.' };
  writeFileSync(join(app, 'Info.plist'), `<?xml version="1.0" encoding="UTF-8"?>\n<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">\n<plist version="1.0"><dict>${Object.entries(info).map(([k, v]) => `<key>${k}</key><string>${v}</string>`).join('')}<key>LSUIElement</key><true/></dict></plist>\n`);
  const bundle = join(out, `${NAME}.app`); run('codesign', '--force', '--sign', '-', join(app, 'Resources/app')); run('codesign', '--force', '--sign', '-', bundle); run('codesign', '--verify', '--deep', '--strict', bundle);
  run('ditto', '-c', '-k', '--keepParent', bundle, join(out, `Your-Job-For-You-Mac-${process.arch === 'arm64' ? 'Apple' : 'Intel'}.zip`));
}
if (win) renameSync(made, join(out, 'Your-Job-For-You-Windows.exe'));
