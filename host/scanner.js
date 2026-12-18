/**
 * 目录扫描与类型识别（只读，不改动任何项目文件）。
 *
 * 识别规则：
 *   - DSH 插件：package.json 带 `dsh` 字段 / 包名以 dsh- 开头 / 含 cordis.patch.yml / 关键词含 dsh-plugin；
 *   - Blender 工程：目录里（最多 4 层）存在 `.blend`（或 `.blend1` 之类备份）；
 *   - 其他工程：以上都不是。
 *
 * 扫描有上限（条目数、深度），不会因为用户误收了一个巨大目录而卡死。
 */
import { readdir, readFile, stat } from 'node:fs/promises';
import { basename, join } from 'node:path';
import { homedir } from 'node:os';

export const KINDS = ['plugin', 'blender', 'other'];
export const KIND_LABEL = { plugin: 'DSH 插件', blender: 'Blender 工程', other: '其他工程' };

const MAX_ENTRIES = 4000;
const MAX_DEPTH = 4;
const MAX_BLEND_FILES = 12;
const MAX_TOP_LEVEL = 16;
const MAX_JSON_BYTES = 512 * 1024;
const MAX_README_BYTES = 8 * 1024;
const SKIP_DIRS = new Set(['node_modules', '__pycache__', 'venv']);

export class ScanError extends Error {
  constructor(code, message, hint) {
    super(message);
    this.code = code;
    if (hint !== undefined) this.hint = hint;
  }
}

/** 把用户输入的路径展开成绝对路径；`~` 代表用户主目录，相对路径相对于宿主进程 cwd。 */
export function expandUserPath(input) {
  if (typeof input !== 'string') throw new ScanError('bad_path', '请填写项目文件夹路径。');
  let value = input.trim();
  if ((value.startsWith('"') && value.endsWith('"')) || (value.startsWith("'") && value.endsWith("'"))) {
    value = value.slice(1, -1).trim();
  }
  if (value === '') throw new ScanError('bad_path', '请填写项目文件夹路径。');
  if (value === '~') value = homedir();
  else if (value.startsWith('~/') || value.startsWith('~\\')) value = join(homedir(), value.slice(2));
  return value;
}

function isSkippedDir(name) {
  return name.startsWith('.') || SKIP_DIRS.has(name);
}

async function readText(file, limit) {
  try {
    const info = await stat(file);
    if (!info.isFile() || info.size > limit) return '';
    return await readFile(file, 'utf8');
  } catch {
    return '';
  }
}

async function readJson(file) {
  const text = await readText(file, MAX_JSON_BYTES);
  if (text === '') return null;
  try {
    const parsed = JSON.parse(text);
    return typeof parsed === 'object' && parsed !== null && !Array.isArray(parsed) ? parsed : null;
  } catch {
    return null;
  }
}

/** 从 README 的第一个正文段落里取一句简介。 */
export function descriptionFromReadme(text) {
  if (typeof text !== 'string') return '';
  const lines = text.split(/\r?\n/);
  let inFence = false;
  const picked = [];
  for (const raw of lines) {
    const line = raw.trim();
    if (line.startsWith('```')) {
      inFence = !inFence;
      continue;
    }
    if (inFence) continue;
    if (line === '') {
      if (picked.length > 0) break;
      continue;
    }
    if (/^#{1,6}\s/.test(line)) {
      if (picked.length > 0) break;
      continue;
    }
    if (line.startsWith('|') || line.startsWith('<') || line.startsWith('---') || line.startsWith('===')) continue;
    if (/^\[!\[/.test(line) || /^!\[/.test(line)) continue;
    picked.push(line.replace(/^>(\s*>)*\s?/, ''));
  }
  let textOut = picked.join(' ');
  textOut = textOut
    .replace(/!\[[^\]]*\]\([^)]*\)/g, '')
    .replace(/\[([^\]]+)\]\([^)]*\)/g, '$1')
    .replace(/[*_`~]/g, '')
    .replace(/\s+/g, ' ')
    .trim();
  if (textOut.length > 180) textOut = textOut.slice(0, 177).trimEnd() + '…';
  return textOut;
}

function pickLocalizedMeta(meta, field) {
  if (typeof meta !== 'object' || meta === null) return '';
  const value = meta[field];
  return typeof value === 'string' ? value.trim() : '';
}

/**
 * 扫描一个工程目录。
 * @param {string} target 已展开的绝对路径
 */
export async function scanProject(target) {
  let rootInfo;
  try {
    rootInfo = await stat(target);
  } catch (error) {
    if (error?.code === 'ENOENT' || error?.code === 'ENOTDIR') {
      throw new ScanError('not_found', `找不到这个文件夹：${target}`, '请确认路径是否正确，或者目录是否被移动。');
    }
    if (error?.code === 'EACCES' || error?.code === 'EPERM') {
      throw new ScanError('forbidden', `没有权限读取这个文件夹：${target}`, '请检查文件夹权限，或在系统设置里授权后再试。');
    }
    throw new ScanError('scan_failed', `读取文件夹失败：${error?.message ?? error}`);
  }
  if (!rootInfo.isDirectory()) {
    throw new ScanError('not_directory', `这不是一个文件夹：${target}`, '请填写工程所在的文件夹，而不是某个文件。');
  }

  let entriesSeen = 0;
  let fileCount = 0;
  let totalBytes = 0;
  let newest = rootInfo.mtimeMs || 0;
  let truncated = false;
  let blendBackupCount = 0;
  /** @type {Array<{name:string,size:number,mtime:number}>} */
  const blendFiles = [];
  /** @type {Array<{name:string,dir:boolean}>} */
  const topLevel = [];

  const stack = [{ dir: target, rel: '', depth: 0 }];
  while (stack.length > 0) {
    const current = stack.pop();
    let items;
    try {
      items = await readdir(current.dir, { withFileTypes: true });
    } catch {
      continue;
    }
    items.sort((a, b) => a.name.localeCompare(b.name));
    for (const item of items) {
      if (entriesSeen >= MAX_ENTRIES) {
        truncated = true;
        break;
      }
      entriesSeen += 1;
      if (item.name === '.DS_Store' || item.name === 'Thumbs.db' || item.name === 'desktop.ini') continue;
      if (item.isSymbolicLink()) continue;
      const full = join(current.dir, item.name);
      const childRel = current.rel === '' ? item.name : `${current.rel}/${item.name}`;
      if (item.isDirectory()) {
        if (current.depth === 0 && topLevel.length < MAX_TOP_LEVEL && !isSkippedDir(item.name)) topLevel.push({ name: item.name, dir: true });
        if (current.depth < MAX_DEPTH && !isSkippedDir(item.name)) {
          stack.push({ dir: full, rel: childRel, depth: current.depth + 1 });
        }
        continue;
      }
      if (!item.isFile()) continue;
      let info;
      try {
        info = await stat(full);
      } catch {
        continue;
      }
      if (current.depth === 0 && topLevel.length < MAX_TOP_LEVEL && !item.name.startsWith('.')) topLevel.push({ name: item.name, dir: false });
      fileCount += 1;
      totalBytes += info.size;
      if (Number.isFinite(info.mtimeMs) && info.mtimeMs > newest) newest = info.mtimeMs;
      const lower = item.name.toLowerCase();
      if (lower.endsWith('.blend')) {
        blendFiles.push({ name: childRel, size: info.size, mtime: Math.round(info.mtimeMs || 0) });
      } else if (/\.blend\d+$/.test(lower)) {
        blendBackupCount += 1;
      }
    }
  }

  blendFiles.sort((a, b) => a.name.split('/').length - b.name.split('/').length || b.mtime - a.mtime || a.name.localeCompare(b.name));
  const keptBlends = blendFiles.slice(0, MAX_BLEND_FILES);

  // —— package.json / 插件元数据 ————————————————————————————————
  const pkg = await readJson(join(target, 'package.json'));
  const pkgName = typeof pkg?.name === 'string' ? pkg.name.trim() : '';
  const keywords = Array.isArray(pkg?.keywords) ? pkg.keywords.filter((k) => typeof k === 'string') : [];
  const hasPatch = (await readText(join(target, 'cordis.patch.yml'), 256 * 1024)).trim() !== '';
  const looksLikeDshPlugin =
    (pkg !== null && typeof pkg.dsh === 'object' && pkg.dsh !== null) ||
    /^dsh-/.test(pkgName) ||
    /(^|\/)dsh-[a-z0-9-]+$/.test(pkgName) ||
    keywords.some((k) => k === 'dsh-plugin' || k === 'deepseek-harness') ||
    hasPatch;

  const zhMeta = await readJson(join(target, 'locale', 'zh.json'));
  const hasBlend = blendFiles.length > 0 || blendBackupCount > 0;

  let kind = 'other';
  if (looksLikeDshPlugin) kind = 'plugin';
  else if (hasBlend) kind = 'blender';

  const folderName = basename(target) || target;
  let suggestedName = folderName;
  let suggestedDescription = '';

  if (kind === 'plugin') {
    const metaTitle = pickLocalizedMeta(zhMeta?.meta, 'title');
    if (metaTitle !== '') suggestedName = metaTitle;
    else if (pkgName !== '') suggestedName = pkgName;

    const metaDescription = pickLocalizedMeta(zhMeta?.meta, 'description');
    suggestedDescription =
      metaDescription ||
      (typeof pkg?.description === 'string' ? pkg.description.trim() : '') ||
      descriptionFromReadme(await readText(join(target, 'README.md'), MAX_README_BYTES));
  } else if (kind === 'blender') {
    suggestedDescription = keptBlends.length > 0 ? `Blender 工程 · 主文件：${keptBlends[0].name}` : '';
  } else {
    suggestedDescription = descriptionFromReadme(await readText(join(target, 'README.md'), MAX_README_BYTES));
  }
  if (suggestedName.length > 80) suggestedName = suggestedName.slice(0, 80);
  if (suggestedDescription.length > 1000) suggestedDescription = suggestedDescription.slice(0, 1000);

  return {
    path: target,
    exists: true,
    kind,
    suggestedName,
    suggestedDescription,
    reasons: {
      dshPlugin: looksLikeDshPlugin,
      hasPatch,
      packageName: pkgName,
      blendCount: blendFiles.length,
      blendBackupCount,
    },
    stats: {
      fileCount,
      totalBytes,
      lastModified: Math.round(newest),
      blendFiles: keptBlends,
      blendCount: blendFiles.length,
      topLevel,
      truncated,
    },
  };
}
