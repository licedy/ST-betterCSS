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

// 静态校验从 index.js 出发的全部 ES Module 导入路径与具名导出绑定，杜绝浏览器端 SyntaxError: does not provide an export named
function extractExportedNames(src, filePath) {
  const names = new Set();
  const declRe = /\bexport\s+(?:async\s+function|function|const|let|var|class)\s+([A-Za-z_$][\w$]*)/g;
  let m;
  while ((m = declRe.exec(src)) !== null) {
    names.add(m[1]);
  }
  const listRe = /\bexport\s*\{([^}]*)\}(?:\s*from\s*['"]([^'"]+)['"])?/g;
  while ((m = listRe.exec(src)) !== null) {
    const items = m[1].split(',').map((s) => s.trim()).filter(Boolean);
    for (const item of items) {
      const parts = item.split(/\s+as\s+/);
      const exported = (parts[1] || parts[0]).trim();
      if (exported) names.add(exported);
    }
  }
  const starRe = /\bexport\s*\*\s*from\s*['"]([^'"]+)['"]/g;
  while ((m = starRe.exec(src)) !== null) {
    const subPath = path.resolve(path.dirname(filePath), m[1]);
    if (fs.existsSync(subPath)) {
      for (const n of extractExportedNames(fs.readFileSync(subPath, 'utf8'), subPath)) {
        names.add(n);
      }
    }
  }
  if (/\bexport\s+default\b/.test(src)) {
    names.add('default');
  }
  return names;
}

const visitedModules = new Set();
function verifyModuleGraph(entryFile) {
  if (visitedModules.has(entryFile)) return;
  visitedModules.add(entryFile);
  const rawSrc = fs.readFileSync(entryFile, 'utf8');
  const cleanSrc = rawSrc
    .replace(/\/\*[\s\S]*?\*\//g, '')
    .replace(/^\s*\/\/.*$/gm, '');
  const dir = path.dirname(entryFile);
  const importRe = /\bimport\s+(?:([\s\S]*?)\s+from\s+)?['"]([^'"]+)['"]/g;
  let m;
  while ((m = importRe.exec(cleanSrc)) !== null) {
    const clause = (m[1] || '').trim();
    const spec = m[2];
    if (!spec.startsWith('.')) {
      throw new Error(`非法非相对路径静态导入: ${path.relative(rootDir, entryFile)} -> "${spec}"`);
    }
    const targetFile = path.resolve(dir, spec);
    if (!fs.existsSync(targetFile)) {
      throw new Error(`找不到导入模块文件: ${path.relative(rootDir, entryFile)} -> "${spec}"`);
    }
    const exported = extractExportedNames(fs.readFileSync(targetFile, 'utf8'), targetFile);
    const namedMatch = clause.match(/\{([\s\S]*?)\}/);
    if (namedMatch) {
      const specs = namedMatch[1].split(',').map((s) => s.trim()).filter(Boolean);
      for (const sp of specs) {
        const importedName = sp.split(/\s+as\s+/)[0].trim();
        if (importedName && !exported.has(importedName)) {
          throw new Error(
            `具名导出不匹配: ${path.relative(rootDir, entryFile)} 导入了 "${importedName}"，但 ${path.relative(rootDir, targetFile)} 未导出该名称`
          );
        }
      }
    }
    verifyModuleGraph(targetFile);
  }
}

verifyModuleGraph(path.join(rootDir, manifest.js));

// 真实 V8 ES Module 链接与顶层加载校验（100% 捕获具名导入拼写、循环引用死区与顶层异常）
execFileSync(
  process.execPath,
  [
    '--input-type=module',
    '-e',
    `
      const noop = () => {};
      const elStub = () => ({
        style: { setProperty: noop, removeProperty: noop, getPropertyPriority: () => '' },
        classList: { add: noop, remove: noop, contains: () => false },
        appendChild: noop, removeChild: noop, setAttribute: noop, getAttribute: () => '',
        addEventListener: noop, removeEventListener: noop,
        querySelectorAll: () => [], querySelector: () => null,
      });
      globalThis.window = globalThis;
      globalThis.document = {
        readyState: 'complete',
        head: elStub(), body: elStub(), documentElement: elStub(),
        getElementById: () => null, querySelector: () => null, querySelectorAll: () => [],
        createElement: elStub, addEventListener: noop, removeEventListener: noop,
      };
      Object.defineProperty(globalThis, 'navigator', {
        value: { userAgent: 'Mozilla/5.0', maxTouchPoints: 0, platform: 'Win32' },
        configurable: true,
      });
      globalThis.screen = { width: 1920, height: 1080 };
      globalThis.localStorage = { getItem: () => null, setItem: noop, removeItem: noop, length: 0, key: () => null };
      globalThis.MutationObserver = class { observe() {} disconnect() {} };
      await import(${JSON.stringify('./' + manifest.js)});
      process.exit(0);
    `,
  ],
  { cwd: rootDir, stdio: 'pipe' }
);

console.log(`[ST-betterCSS Check] OK: v${manifest.version}, checked ${jsFiles.length} JS files (${visitedModules.size} linked & V8-instantiated ESM modules).`);
