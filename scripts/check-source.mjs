import fs from 'node:fs/promises';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const projectRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const ignoredDirectories = new Set([
  '.git',
  '.build',
  '.cache',
  'App',
  'dist',
  'node_modules',
  'release',
  '发布版'
]);
const errors = [];

async function walk(directory) {
  const files = [];
  const entries = await fs.readdir(directory, { withFileTypes: true });
  for (const entry of entries) {
    if (ignoredDirectories.has(entry.name)) continue;
    const fullPath = path.join(directory, entry.name);
    if (entry.isDirectory()) {
      files.push(...await walk(fullPath));
    } else if (entry.isFile()) {
      files.push(fullPath);
    }
  }
  return files;
}

for (const relativePath of ['package.json', 'package-lock.json']) {
  const fullPath = path.join(projectRoot, relativePath);
  try {
    JSON.parse(await fs.readFile(fullPath, 'utf8'));
  } catch (error) {
    errors.push(`${relativePath}: ${error.message}`);
  }
}

const packageJson = JSON.parse(await fs.readFile(path.join(projectRoot, 'package.json'), 'utf8'));
if (packageJson.main !== 'src/main/main.js') {
  errors.push('package.json main entry is invalid');
}
if (packageJson.license !== 'MIT') {
  errors.push('package.json license must be MIT');
}
if (packageJson.private !== true) {
  errors.push('package.json must remain private to prevent accidental npm publication');
}

const files = await walk(projectRoot);
const javascriptFiles = files.filter((file) => file.endsWith('.js') || file.endsWith('.mjs'));
for (const file of javascriptFiles) {
  const result = spawnSync(process.execPath, ['--check', file], { encoding: 'utf8' });
  if (result.status !== 0) {
    errors.push(`${path.relative(projectRoot, file)}: ${result.stderr.trim()}`);
  }
}

const powershellFiles = files.filter((file) => file.endsWith('.ps1'));
for (const file of powershellFiles) {
  const escapedPath = file.replaceAll("'", "''");
  const result = spawnSync(
    'powershell.exe',
    [
      '-NoProfile',
      '-NonInteractive',
      '-Command',
      `$null = [scriptblock]::Create([IO.File]::ReadAllText('${escapedPath}'))`
    ],
    { encoding: 'utf8' }
  );
  if (result.status !== 0) {
    errors.push(`${path.relative(projectRoot, file)}: ${result.stderr.trim()}`);
  }
}

const requiredFiles = [
  'README.md',
  'LICENSE',
  'SECURITY.md',
  'docs/使用说明.html',
  'docs/screenshots/main-ui.png',
  'build/icon.png',
  'build/icon.ico',
  'src/main/main.js',
  'src/main/preload.js',
  'src/renderer/index.html',
  'src/renderer/styles.css',
  'src/renderer/app.js'
];

for (const relativePath of requiredFiles) {
  try {
    await fs.access(path.join(projectRoot, relativePath));
  } catch {
    errors.push(`${relativePath}: required file is missing`);
  }
}

const secretPatterns = [
  /sk-[A-Za-z0-9_-]{20,}/g,
  /ghp_[A-Za-z0-9]{20,}/g,
  /github_pat_[A-Za-z0-9_]{20,}/g,
  /AKIA[0-9A-Z]{16}/g
];

for (const file of files.filter((item) => /\.(js|mjs|json|md|html|css|ps1|yml|yaml|txt)$/i.test(item))) {
  const content = await fs.readFile(file, 'utf8');
  for (const pattern of secretPatterns) {
    if (pattern.test(content)) {
      errors.push(`${path.relative(projectRoot, file)}: possible hard-coded credential`);
    }
    pattern.lastIndex = 0;
  }
}

if (errors.length) {
  console.error('Source validation failed:');
  for (const error of errors) console.error(`- ${error}`);
  process.exit(1);
}

console.log(`Source validation passed: ${javascriptFiles.length} JavaScript files checked.`);
console.log(`PowerShell syntax passed: ${powershellFiles.length} scripts checked.`);
console.log(`Project root: ${projectRoot}`);
