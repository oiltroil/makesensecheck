import { spawnSync } from 'node:child_process';
import {
  copyFileSync,
  existsSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  statSync,
  writeFileSync,
} from 'node:fs';
import { dirname, join, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import JSZip from 'jszip';

const __dirname = dirname(fileURLToPath(import.meta.url));
const rootDir = resolve(__dirname, '..');
const distDir = resolve(rootDir, 'dist');
const docsDir = resolve(rootDir, 'docs');
const docsIconsDir = resolve(docsDir, 'assets/icons');
const publicIconsDir = resolve(rootDir, 'public/icons');
const manifestPath = resolve(rootDir, 'public/manifest.json');
const local = process.argv.includes('--local');
const zipOutPath = resolve(local ? rootDir : docsDir, local ? 'MakeSenseCheck-local.zip' : 'makesensecheck.zip');
const docsIndexPath = resolve(docsDir, 'index.html');
const releaseMetaPath = resolve(docsDir, 'release-meta.json');

function runBuild() {
  console.log('[MakeSenseCheck] 1/4 Запуск npm run build...');
  const npmCmd = process.platform === 'win32' ? 'npm.cmd' : 'npm';
  const res = spawnSync(npmCmd, ['run', 'build'], {
    cwd: rootDir,
    stdio: 'inherit',
    shell: process.platform === 'win32',
  });
  if (res.status !== 0) {
    process.exit(res.status ?? 1);
  }
}

function collectFiles(dir, baseDir = dir) {
  const entries = readdirSync(dir, { withFileTypes: true });
  const files = [];
  for (const entry of entries) {
    const fullPath = join(dir, entry.name);
    if (entry.isDirectory()) {
      files.push(...collectFiles(fullPath, baseDir));
    } else if (entry.isFile()) {
      const relPosix = relative(baseDir, fullPath).split('\\').join('/');
      files.push({ fullPath, relPosix });
    }
  }
  return files;
}

function formatSizeRu(bytes) {
  if (bytes >= 1024 * 1024) {
    return `${(bytes / (1024 * 1024)).toFixed(2).replace('.', ',')} МБ`;
  }
  return `${Math.max(1, Math.round(bytes / 1024))} КБ`;
}

function copyIconsAndNojekyll() {
  console.log('[MakeSenseCheck] 2/4 Копирование иконок и .nojekyll в docs/...');
  mkdirSync(docsIconsDir, { recursive: true });
  for (const name of ['icon.svg', 'icon-16.png', 'icon-48.png', 'icon-128.png']) {
    const src = resolve(publicIconsDir, name);
    if (existsSync(src)) {
      copyFileSync(src, resolve(docsIconsDir, name));
    }
  }
  writeFileSync(resolve(docsDir, '.nojekyll'), '', 'utf8');
}

async function createReleaseZip() {
  console.log('[MakeSenseCheck] Упаковка dist/ в', zipOutPath);
  if (!existsSync(distDir)) {
    throw new Error('Папка dist/ не найдена после сборки.');
  }

  const zip = new JSZip();
  const files = collectFiles(distDir);
  for (const file of files) {
    zip.file(file.relPosix, readFileSync(file.fullPath));
  }

  const buffer = await zip.generateAsync({
    type: 'nodebuffer',
    compression: 'DEFLATE',
    compressionOptions: { level: 9 },
  });

  if (!local) mkdirSync(docsDir, { recursive: true });
  writeFileSync(zipOutPath, buffer);
  const saved = await JSZip.loadAsync(readFileSync(zipOutPath), { checkCRC32: true });
  for (const {relPosix, fullPath} of files) {
    const entry = saved.file(relPosix);
    if (!entry || !(await entry.async('nodebuffer')).equals(readFileSync(fullPath))) {
      throw new Error('Файл в архиве не соответствует сборке: ' + relPosix);
    }
  }
  return {
    fileCount: files.length,
    sizeBytes: statSync(zipOutPath).size,
  };
}

function updateLandingMetadata(version, sizeBytes, sizeFormatted) {
  console.log('[MakeSenseCheck] 4/4 Обновление версии и размера архива на лендинге...');
  const meta = {
    version,
    sizeBytes,
    sizeFormatted,
    fileName: 'makesensecheck.zip',
    updatedAt: new Date().toISOString().slice(0, 10),
  };
  writeFileSync(releaseMetaPath, JSON.stringify(meta, null, 2) + '\n', 'utf8');

  if (existsSync(docsIndexPath)) {
    let html = readFileSync(docsIndexPath, 'utf8');
    html = html.replace(
      /(<(?:span|dd)[^>]*data-msc-version[^>]*>)[^<]*(<\/(?:span|dd)>)/g,
      `$1v${version}$2`
    );
    html = html.replace(
      /(<(?:span|dd)[^>]*data-msc-size[^>]*>)[^<]*(<\/(?:span|dd)>)/g,
      `$1${sizeFormatted}$2`
    );
    writeFileSync(docsIndexPath, html, 'utf8');
  }
}

async function main() {
  runBuild();
  if (!local) copyIconsAndNojekyll();
  const manifest = JSON.parse(readFileSync(manifestPath, 'utf8'));
  const version = String(manifest.version || '1.0.0');
  const { fileCount, sizeBytes } = await createReleaseZip();
  const sizeFormatted = formatSizeRu(sizeBytes);
  if (local) {
    console.log('[MakeSenseCheck] Локальная сборка проверена:', fileCount, 'файлов,', sizeFormatted);
    return;
  }
  updateLandingMetadata(version, sizeBytes, sizeFormatted);
  console.log(
    `[MakeSenseCheck] Готово! Релиз v${version} (${fileCount} файлов, ${sizeFormatted}) -> docs/makesensecheck.zip`
  );
}

main().catch((err) => {
  console.error('[MakeSenseCheck] Ошибка сборки релиза:', err);
  process.exit(1);
});
