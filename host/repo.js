/**
 * 灵感仓库存储：一个 JSON 文件，`<dataDir>/projects.json`。
 *
 * 仓库只登记「项目目录在哪里 + 用户的笔记」，从不复制、移动、修改或删除项目文件。
 * 所有写操作串行化；写入走「临时文件 + rename」的原子替换，避免半截文件。
 */
import { spawn } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { mkdir, readFile, realpath, rename, stat, writeFile } from 'node:fs/promises';
import { basename, join } from 'node:path';
import { KINDS, ScanError, expandUserPath, scanProject } from './scanner.js';

const ID_PATTERN = /^ir_[a-z0-9]+$/;
const FILE_NAME = 'projects.json';
const MAX_NAME_CHARS = 80;
const MAX_DESCRIPTION_CHARS = 2000;
const MAX_TAGS = 8;
const MAX_TAG_CHARS = 24;

export class RepoError extends Error {
  constructor(code, message, hint) {
    super(message);
    this.code = code;
    if (hint !== undefined) this.hint = hint;
  }
}

function newId() {
  return `ir_${Date.now().toString(36)}${randomBytes(4).toString('hex')}`;
}

function clampString(value, max) {
  return typeof value === 'string' ? value.slice(0, max) : '';
}

function normalizeName(value) {
  return typeof value === 'string' ? value.trim().replace(/\s+/g, ' ').slice(0, MAX_NAME_CHARS) : '';
}

function normalizeDescription(value) {
  if (typeof value !== 'string') return '';
  return value.replace(/\r\n/g, '\n').trim().slice(0, MAX_DESCRIPTION_CHARS);
}

/** 接受数组或用逗号/分号/换行分隔的字符串。 */
export function normalizeTags(input) {
  let raw = [];
  if (Array.isArray(input)) raw = input.filter((item) => typeof item === 'string');
  else if (typeof input === 'string') raw = input.split(/[,，;；\n]+/);
  const seen = new Set();
  const tags = [];
  for (const item of raw) {
    let tag = item.trim().replace(/^#+/, '').replace(/\s+/g, ' ').slice(0, MAX_TAG_CHARS).trim();
    if (tag === '') continue;
    const key = tag.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    tags.push(tag);
    if (tags.length >= MAX_TAGS) break;
  }
  return tags;
}

function normalizeKind(value) {
  return KINDS.includes(value) ? value : 'other';
}

function emptyStats() {
  return { fileCount: 0, totalBytes: 0, lastModified: 0, blendFiles: [], blendCount: 0, topLevel: [], truncated: false };
}

function normalizeStats(raw) {
  const stats = emptyStats();
  if (typeof raw !== 'object' || raw === null) return stats;
  stats.fileCount = Number.isFinite(raw.fileCount) && raw.fileCount > 0 ? Math.trunc(raw.fileCount) : 0;
  stats.totalBytes = Number.isFinite(raw.totalBytes) && raw.totalBytes > 0 ? Math.trunc(raw.totalBytes) : 0;
  stats.lastModified = Number.isFinite(raw.lastModified) && raw.lastModified > 0 ? Math.round(raw.lastModified) : 0;
  stats.truncated = raw.truncated === true;
  stats.blendCount = Number.isFinite(raw.blendCount) && raw.blendCount > 0 ? Math.trunc(raw.blendCount) : 0;
  if (Array.isArray(raw.blendFiles)) {
    stats.blendFiles = raw.blendFiles
      .filter((item) => typeof item?.name === 'string')
      .slice(0, 24)
      .map((item) => ({
        name: clampString(item.name, 300),
        size: Number.isFinite(item.size) && item.size > 0 ? Math.trunc(item.size) : 0,
        mtime: Number.isFinite(item.mtime) ? Math.round(item.mtime) : 0,
      }));
  }
  if (stats.blendCount < stats.blendFiles.length) stats.blendCount = stats.blendFiles.length;
  if (Array.isArray(raw.topLevel)) {
    stats.topLevel = raw.topLevel
      .filter((item) => typeof item?.name === 'string')
      .slice(0, 40)
      .map((item) => ({ name: clampString(item.name, 200), dir: item.dir === true }));
  }
  return stats;
}

function normalizeProject(raw) {
  if (typeof raw !== 'object' || raw === null) return null;
  if (typeof raw.id !== 'string' || !ID_PATTERN.test(raw.id)) return null;
  if (typeof raw.path !== 'string' || raw.path.trim() === '') return null;
  const addedAt = Number.isFinite(raw.addedAt) && raw.addedAt > 0 ? Math.round(raw.addedAt) : Date.now();
  const updatedAt = Number.isFinite(raw.updatedAt) && raw.updatedAt > 0 ? Math.round(raw.updatedAt) : addedAt;
  const scannedAt = Number.isFinite(raw.scannedAt) && raw.scannedAt > 0 ? Math.round(raw.scannedAt) : 0;
  return {
    id: raw.id,
    path: raw.path,
    realPath: typeof raw.realPath === 'string' && raw.realPath !== '' ? raw.realPath : raw.path,
    name: normalizeName(raw.name) || basename(raw.path) || raw.path,
    description: normalizeDescription(raw.description),
    tags: normalizeTags(Array.isArray(raw.tags) ? raw.tags : []),
    kind: normalizeKind(raw.kind),
    kindAuto: raw.kindAuto !== false,
    pinned: raw.pinned === true,
    addedAt,
    updatedAt,
    scannedAt,
    missing: raw.missing === true,
    stats: normalizeStats(raw.stats),
  };
}

function clone(project) {
  return {
    ...project,
    tags: [...project.tags],
    stats: {
      ...project.stats,
      blendFiles: project.stats.blendFiles.map((item) => ({ ...item })),
      topLevel: project.stats.topLevel.map((item) => ({ ...item })),
    },
  };
}

function scanFailure(error) {
  if (error instanceof ScanError) return new RepoError(error.code, error.message, error.hint);
  if (error instanceof RepoError) return error;
  return new RepoError('scan_failed', `扫描项目目录失败：${error?.message ?? error}`);
}

function emptySummary() {
  return {
    total: 0,
    byKind: { plugin: 0, blender: 0, other: 0 },
    missing: 0,
    totalBytes: 0,
    totalFiles: 0,
  };
}

export class Repo {
  /**
   * @param {{ dataDir: string, logger?: (message: string) => void }} options
   */
  constructor({ dataDir, logger }) {
    this.dataDir = dataDir;
    this.file = join(dataDir, FILE_NAME);
    this.logger = typeof logger === 'function' ? logger : () => {};
    /** @type {ReturnType<typeof normalizeProject>[]} */
    this.projects = [];
    this.ready = null;
    this.tail = Promise.resolve();
  }

  ensureReady() {
    if (this.ready === null) this.ready = this.#load().catch((error) => {
      this.ready = null;
      throw error;
    });
    return this.ready;
  }

  /** 串行化写操作：同一时刻只有一个 add/update/rescan/remove/refresh 改动内存与磁盘。 */
  #enqueue(operation) {
    const run = this.tail.then(operation, operation);
    this.tail = run.catch(() => {});
    return run;
  }

  async #load() {
    await mkdir(this.dataDir, { recursive: true });
    let raw;
    try {
      raw = await readFile(this.file, 'utf8');
    } catch (error) {
      if (error?.code !== 'ENOENT') this.logger(`读取 ${FILE_NAME} 失败：${error?.message ?? error}`);
      return;
    }
    let parsed;
    try {
      parsed = JSON.parse(raw);
    } catch (error) {
      const backup = `${this.file}.corrupt-${Date.now()}`;
      this.logger(`${FILE_NAME} 不是合法 JSON，已改名保留到 ${backup}：${error?.message ?? error}`);
      try {
        await rename(this.file, backup);
      } catch {
        /* 保留失败也不阻断启动 */
      }
      return;
    }
    const list = Array.isArray(parsed?.projects) ? parsed.projects : [];
    const ids = new Set();
    const paths = new Set();
    for (const item of list) {
      const project = normalizeProject(item);
      if (project === null || ids.has(project.id) || paths.has(project.path)) continue;
      ids.add(project.id);
      paths.add(project.path);
      this.projects.push(project);
    }
  }

  async #save() {
    await mkdir(this.dataDir, { recursive: true });
    const payload = JSON.stringify({ version: 1, updatedAt: Date.now(), projects: this.projects }, null, 2);
    const temp = `${this.file}.tmp-${randomBytes(4).toString('hex')}`;
    await writeFile(temp, payload, 'utf8');
    await rename(temp, this.file);
  }

  list() {
    return this.projects.map(clone);
  }

  get(id) {
    const found = this.projects.find((item) => item.id === id);
    return found === undefined ? undefined : clone(found);
  }

  summary() {
    const summary = emptySummary();
    for (const project of this.projects) {
      summary.total += 1;
      summary.byKind[project.kind] = (summary.byKind[project.kind] ?? 0) + 1;
      if (project.missing) summary.missing += 1;
      summary.totalBytes += project.stats.totalBytes;
      summary.totalFiles += project.stats.fileCount;
    }
    return summary;
  }

  #requireIndex(id) {
    if (typeof id !== 'string' || id === '') throw new RepoError('missing_id', '缺少项目 id。');
    const index = this.projects.findIndex((item) => item.id === id);
    if (index === -1) throw new RepoError('not_found', '仓库里没有这个项目，可能已经被移除了。');
    return index;
  }

  /**
   * 收录一个本地文件夹。路径会展开 `~` 并转成绝对路径。
   * @param {{ path?: string, name?: string, description?: string, tags?: string[] | string, kind?: string }} input
   */
  async add(input) {
    return this.#enqueue(async () => {
      await this.ensureReady();
      let target;
      try {
        target = expandUserPath(input?.path);
      } catch (error) {
        throw scanFailure(error);
      }
      let scan;
      try {
        scan = await scanProject(target);
      } catch (error) {
        throw scanFailure(error);
      }
      let real;
      try {
        real = await realpath(target);
      } catch {
        real = target;
      }
      const existing = this.projects.find((item) => item.realPath === real || item.path === target);
      if (existing !== undefined) {
        throw new RepoError('duplicate', `这个文件夹已经收录为「${existing.name}」了，不用重复添加。`, existing.id);
      }
      const explicitKind = KINDS.includes(input?.kind) ? input.kind : null;
      const now = Date.now();
      const project = {
        id: newId(),
        path: target,
        realPath: real,
        name: normalizeName(input?.name) || scan.suggestedName || basename(target) || target,
        description: normalizeDescription(input?.description ?? scan.suggestedDescription),
        tags: normalizeTags(input?.tags),
        kind: explicitKind ?? scan.kind,
        kindAuto: explicitKind === null,
        pinned: input?.pinned === true,
        addedAt: now,
        updatedAt: now,
        scannedAt: now,
        missing: false,
        stats: normalizeStats(scan.stats),
      };
      this.projects.push(project);
      await this.#save();
      return clone(project);
    });
  }

  /**
   * 修改名称 / 简介 / 标签 / 类型 / 置顶。
   * kind 传 'auto' 表示交还给自动识别（会重新扫描一次）。
   * @param {string} id
   * @param {{ name?: string, description?: string, tags?: string[] | string, kind?: string, pinned?: boolean }} patch
   */
  async update(id, patch) {
    return this.#enqueue(async () => {
      await this.ensureReady();
      const index = this.#requireIndex(id);
      const project = this.projects[index];
      const next = clone(project);
      const changed = patch !== null && typeof patch === 'object' ? patch : {};
      let touched = false;

      if (Object.prototype.hasOwnProperty.call(changed, 'name')) {
        const name = normalizeName(changed.name);
        if (name === '') throw new RepoError('invalid_name', '项目名称不能为空。');
        if (name !== next.name) {
          next.name = name;
          touched = true;
        }
      }
      if (Object.prototype.hasOwnProperty.call(changed, 'description')) {
        if (typeof changed.description !== 'string') throw new RepoError('invalid_description', '简介必须是文字。');
        const description = normalizeDescription(changed.description);
        if (description !== next.description) {
          next.description = description;
          touched = true;
        }
      }
      if (Object.prototype.hasOwnProperty.call(changed, 'tags')) {
        const tags = normalizeTags(changed.tags);
        if (JSON.stringify(tags) !== JSON.stringify(next.tags)) {
          next.tags = tags;
          touched = true;
        }
      }
      if (Object.prototype.hasOwnProperty.call(changed, 'pinned')) {
        const pinned = changed.pinned === true;
        if (pinned !== next.pinned) {
          next.pinned = pinned;
          touched = true;
        }
      }
      if (Object.prototype.hasOwnProperty.call(changed, 'kind')) {
        if (changed.kind === 'auto' || changed.kind === undefined || changed.kind === null) {
          const scan = await this.#scanForUpdate(next);
          next.kind = scan.kind;
          next.kindAuto = true;
          next.stats = normalizeStats(scan.stats);
          next.scannedAt = Date.now();
          next.missing = false;
          touched = true;
        } else if (KINDS.includes(changed.kind)) {
          if (next.kind !== changed.kind || next.kindAuto) touched = true;
          next.kind = changed.kind;
          next.kindAuto = false;
        } else {
          throw new RepoError('invalid_kind', '项目类型只能是 plugin、blender 或 other。');
        }
      }
      if (!touched) return clone(project);
      next.updatedAt = Date.now();
      this.projects[index] = next;
      await this.#save();
      return clone(next);
    });
  }

  async #scanForUpdate(project) {
    try {
      return await scanProject(project.path);
    } catch (error) {
      const failure = scanFailure(error);
      if (failure.code === 'not_found') {
        throw new RepoError('missing', `项目目录已不存在：${project.path}`, '请确认目录是否被移动或删除。');
      }
      throw failure;
    }
  }

  /** 重新扫描一个项目（只更新统计信息；自动类型的项目会同步类型）。 */
  async rescan(id) {
    return this.#enqueue(async () => {
      await this.ensureReady();
      const index = this.#requireIndex(id);
      await this.#rescanAt(index);
      await this.#save();
      return clone(this.projects[index]);
    });
  }

  async #rescanAt(index) {
    const project = this.projects[index];
    const now = Date.now();
    try {
      const scan = await scanProject(project.path);
      project.stats = normalizeStats(scan.stats);
      project.missing = false;
      project.scannedAt = now;
      if (project.kindAuto) project.kind = scan.kind;
    } catch (error) {
      const failure = scanFailure(error);
      if (failure.code === 'not_found') {
        project.missing = true;
        project.scannedAt = now;
      } else {
        throw failure;
      }
    }
  }

  /** 重新扫描仓库里的所有项目（目录丢失的会被标记 missing，不会从仓库移除）。 */
  async refreshAll() {
    return this.#enqueue(async () => {
      await this.ensureReady();
      for (let index = 0; index < this.projects.length; index += 1) {
        try {
          await this.#rescanAt(index);
        } catch (error) {
          this.logger(`重新扫描「${this.projects[index].name}」失败：${error?.message ?? error}`);
        }
      }
      await this.#save();
      return this.list();
    });
  }

  /** 只从仓库移除登记，不触碰磁盘上的项目文件。 */
  async remove(id) {
    return this.#enqueue(async () => {
      await this.ensureReady();
      const index = this.#requireIndex(id);
      const [removed] = this.projects.splice(index, 1);
      await this.#save();
      return clone(removed);
    });
  }

  /** 用系统文件管理器打开项目文件夹。 */
  async openFolder(id) {
    await this.ensureReady();
    const index = this.#requireIndex(id);
    const project = this.projects[index];
    try {
      const info = await stat(project.path);
      if (!info.isDirectory()) throw new Error('not a directory');
    } catch {
      if (!project.missing) {
        project.missing = true;
        await this.#save().catch(() => {});
      }
      throw new RepoError('missing', `项目目录已不存在：${project.path}`, '目录可能被移动或删除了，可以重新收录它的新位置。');
    }
    let command = 'xdg-open';
    let args = [project.path];
    if (process.platform === 'darwin') {
      command = 'open';
    } else if (process.platform === 'win32') {
      command = 'explorer.exe';
      args = [project.path];
    }
    await new Promise((resolve, reject) => {
      let settled = false;
      const child = spawn(command, args, { detached: true, stdio: 'ignore' });
      child.once('error', (error) => {
        if (settled) return;
        settled = true;
        reject(new RepoError('open_failed', `无法打开文件夹：${error?.message ?? error}`));
      });
      child.once('spawn', () => {
        if (settled) return;
        settled = true;
        child.unref();
        resolve(undefined);
      });
    });
    if (project.missing) {
      project.missing = false;
      await this.#save().catch(() => {});
    }
    return clone(project);
  }
}
