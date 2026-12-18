import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const rootDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

function collectJsFiles(dir, out = []) {
  if (!fs.existsSync(dir)) return out;
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    if (entry.name === 'node_modules' || entry.name === '.git' || entry.name === 'dist' || entry.name === 'build') {
      continue;
    }
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      collectJsFiles(full, out);
    } else if (entry.name.endsWith('.js') || entry.name.endsWith('.mjs')) {
      out.push(full);
    }
  }
  return out;
}

const manifestPath = path.join(rootDir, 'manifest.json');
const pkgPath = path.join(rootDir, 'package.json');
const versionPath = path.join(rootDir, 'src', 'shared', 'version.js');
const previewHtmlPath = path.join(rootDir, 'preview', 'index.html');

const manifest = JSON.parse(fs.readFileSync(manifestPath, 'utf8'));
const pkg = JSON.parse(fs.readFileSync(pkgPath, 'utf8'));

if (!manifest.display_name || !manifest.js || !manifest.version) {
  throw new Error('manifest.json 缺少必要字段（display_name / js / version）');
}

if (manifest.version !== pkg.version) {
  throw new Error(`版本号不一致：manifest.json(${manifest.version}) !== package.json(${pkg.version})`);
}

if (fs.existsSync(versionPath)) {
  const verText = fs.readFileSync(versionPath, 'utf8');
  if (!verText.includes(`'${manifest.version}'`) && !verText.includes(`"${manifest.version}"`)) {
    throw new Error(`src/shared/version.js 未同步版本号 ${manifest.version}`);
  }
}

if (fs.existsSync(previewHtmlPath)) {
  const htmlText = fs.readFileSync(previewHtmlPath, 'utf8');
  if (!htmlText.includes(`v${manifest.version}`)) {
    throw new Error(`preview/index.html 未同步显示版本号 v${manifest.version}`);
  }
}

const jsFiles = collectJsFiles(rootDir);
for (const file of jsFiles) {
  execFileSync(process.execPath, ['--check', file], { stdio: 'pipe' });
}

console.log(`[ST-betterCSS Check] OK: v${manifest.version}, checked ${jsFiles.length} JS files.`);
