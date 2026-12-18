/**
 * 交给模型的 4 个工具：列出 / 收录 / 更新 / 移除登记。
 * 与页面走同一个 Repo 实例，不维护第二套逻辑；失败返回 `{ok:false,error}` 而不是抛栈。
 */
import { KIND_LABEL } from './scanner.js';

const OUTPUT_SCHEMA = {
  type: 'object',
  additionalProperties: true,
  properties: { ok: { type: 'boolean' } },
  required: ['ok'],
};

function textBlock(text) {
  return { type: 'text', text };
}

function fail(code, message, hint) {
  return { ok: false, error: { code, message, ...(hint === undefined ? {} : { hint }) } };
}

function fromException(error, fallbackCode = 'internal') {
  const message = error instanceof Error ? error.message : String(error);
  const hint = error instanceof Error && typeof error.hint === 'string' ? error.hint : undefined;
  return fail(typeof error?.code === 'string' ? error.code : fallbackCode, message, hint);
}

function formatBytes(bytes) {
  const value = Number(bytes) || 0;
  if (value < 1024) return `${value} B`;
  if (value < 1024 * 1024) return `${(value / 1024).toFixed(1)} KB`;
  if (value < 1024 * 1024 * 1024) return `${(value / 1024 / 1024).toFixed(1)} MB`;
  return `${(value / 1024 / 1024 / 1024).toFixed(2)} GB`;
}

function formatTime(ms) {
  const value = Number(ms);
  if (!Number.isFinite(value) || value <= 0) return '—';
  const date = new Date(value);
  const pad = (n) => String(n).padStart(2, '0');
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())} ${pad(date.getHours())}:${pad(date.getMinutes())}`;
}

/** 给模型的精简项目视图（不含 topLevel 之类噪音）。 */
function brief(project) {
  return {
    id: project.id,
    name: project.name,
    kind: project.kind,
    kindLabel: KIND_LABEL[project.kind] ?? project.kind,
    path: project.path,
    description: project.description,
    tags: project.tags,
    pinned: project.pinned,
    missing: project.missing,
    fileCount: project.stats.fileCount,
    totalBytes: project.stats.totalBytes,
    lastModified: project.stats.lastModified,
    blendFiles: project.stats.blendFiles.map((item) => item.name),
    addedAt: project.addedAt,
    updatedAt: project.updatedAt,
  };
}

function renderFailure(error) {
  return [textBlock(`失败 [${String(error?.code)}]：${String(error?.message)}${error?.hint ? `\n提示：${String(error.hint)}` : ''}`)];
}

function renderProject(project) {
  const lines = [
    `《${project.name}》[${project.kindLabel}] ${project.id}`,
    `位置：${project.path}`,
    `简介：${project.description || '（还没有简介）'}`,
    `标签：${project.tags.length > 0 ? project.tags.join('、') : '（无）'}${project.pinned ? ' · 已置顶' : ''}${project.missing ? ' · ⚠ 目录丢失' : ''}`,
    `统计：${project.fileCount} 个文件 · ${formatBytes(project.totalBytes)}${project.blendFiles.length > 0 ? ` · ${project.blendFiles.length} 个 .blend（${project.blendFiles.slice(0, 3).join('、')}${project.blendFiles.length > 3 ? '…' : ''}）` : ''}`,
    `工程更新于 ${formatTime(project.lastModified)} · 收录于 ${formatTime(project.addedAt)}`,
  ];
  return lines;
}

export function createTools(repo) {
  const listTool = {
    name: 'inspiration_list_projects',
    description: [
      '列出「灵感仓库」（左侧栏同名入口）里收录的工程：DSH 插件、Blender 工程和其他本地项目，含 id、名称、类型、目录位置、简介、标签与文件统计。',
      '调用时机：用户问「灵感仓库里有什么」「我之前做的那个 Blender 工程在哪」；或准备收录前检查是否重复。',
      '仓库为空时会返回提示。只读，不产生费用。',
    ].join('\n'),
    parameters: {
      type: 'object',
      properties: {
        kind: { type: 'string', enum: ['plugin', 'blender', 'other'], description: '只看某一类：plugin（DSH 插件）、blender（Blender 工程）、other（其他工程）；省略表示全部。' },
        query: { type: 'string', description: '按名称、简介、标签或路径里的关键词筛选；省略表示不过滤。' },
      },
      additionalProperties: false,
    },
    output: {
      schema: OUTPUT_SCHEMA,
      render: (_args, value) => {
        if (value?.ok !== true) return renderFailure(value?.error);
        const lines = [
          `灵感仓库：${value.total} 个项目${value.summary?.byKind ? `（DSH 插件 ${value.summary.byKind.plugin} · Blender 工程 ${value.summary.byKind.blender} · 其他 ${value.summary.byKind.other}）` : ''}`,
        ];
        if (Array.isArray(value.projects) && value.projects.length > 0) {
          for (const project of value.projects) lines.push(...renderProject(project), '');
        } else if (value.warehouseEmpty === true) {
          lines.push('仓库还是空的。请用户到左侧栏「灵感仓库」点「收录项目」，或给出本地文件夹路径后用 inspiration_add_project 收录。');
        } else {
          lines.push('（没有匹配的项目）');
        }
        return [textBlock(lines.join('\n').trimEnd())];
      },
    },
    isConcurrencySafe: () => true,
    async execute(args) {
      try {
        await repo.ensureReady();
        const kind = args?.kind;
        const query = typeof args?.query === 'string' ? args.query.trim().toLowerCase() : '';
        const all = repo.list();
        const filtered = all.filter((project) => {
          if (kind !== undefined && project.kind !== kind) return false;
          if (query === '') return true;
          const haystack = [project.name, project.description, project.path, KIND_LABEL[project.kind] ?? '', ...project.tags].join('\n').toLowerCase();
          return haystack.includes(query);
        });
        return {
          ok: true,
          total: filtered.length,
          warehouseEmpty: all.length === 0,
          projects: filtered.map(brief),
          summary: repo.summary(),
        };
      } catch (error) {
        return fromException(error, 'list_failed');
      }
    },
  };

  const addTool = {
    name: 'inspiration_add_project',
    description: [
      '把一个本地工程文件夹收录进「灵感仓库」。仓库只登记目录位置与笔记，不复制、不移动、不改动任何原文件；同一目录重复收录会失败。',
      '支持 DSH 插件（package.json 带 dsh 字段或含 cordis.patch.yml 等）、Blender 工程（目录内有 .blend 文件）和其他工程，自动识别类型并提取名称、简介建议。',
      '除非用户明确要求收录，否则不要调用。',
    ].join('\n'),
    parameters: {
      type: 'object',
      properties: {
        path: { type: 'string', description: '工程文件夹的绝对路径，或以 ~/ 开头代表用户主目录。' },
        name: { type: 'string', description: '项目名称；省略时自动取名（插件用显示标题/包名，其他用文件夹名）。' },
        description: { type: 'string', description: '一句话简介或笔记；省略时用插件描述 / README 首段 / Blender 主文件建议。' },
        tags: { type: 'array', items: { type: 'string' }, description: '标签（最多 8 个，每个不超过 24 个字）；省略为空。' },
        kind: { type: 'string', enum: ['plugin', 'blender', 'other'], description: '强制指定类型；省略则自动识别。' },
      },
      required: ['path'],
      additionalProperties: false,
    },
    output: {
      schema: OUTPUT_SCHEMA,
      render: (_args, value) => {
        if (value?.ok !== true) return renderFailure(value?.error);
        return [textBlock(['已收进灵感仓库（只登记位置，原文件未移动、未修改）：', ...renderProject(value.project)].join('\n'))];
      },
    },
    async execute(args) {
      try {
        const project = await repo.add({
          path: args?.path,
          name: args?.name,
          description: args?.description,
          tags: args?.tags,
          kind: args?.kind,
        });
        return { ok: true, project: brief(project) };
      } catch (error) {
        return fromException(error, 'add_failed');
      }
    },
  };

  const updateTool = {
    name: 'inspiration_update_project',
    description: [
      '修改「灵感仓库」里某个项目的名称、简介/笔记、标签、类型或置顶状态（需要先有项目 id，可用 inspiration_list_projects 获取）。只改仓库里的登记信息，不改动磁盘上的文件。',
      'kind 传 "auto" 表示交回自动识别（会重新扫描目录）。',
    ].join('\n'),
    parameters: {
      type: 'object',
      properties: {
        id: { type: 'string', description: '项目 id（形如 ir_xxx）。' },
        name: { type: 'string', description: '新名称（1–80 字）。' },
        description: { type: 'string', description: '新的简介/笔记。' },
        tags: { type: 'array', items: { type: 'string' }, description: '完整的新标签列表（最多 8 个）；传空数组表示清空。' },
        kind: { type: 'string', enum: ['plugin', 'blender', 'other', 'auto'], description: '新类型；auto 表示自动识别。' },
        pinned: { type: 'boolean', description: '是否置顶。' },
      },
      required: ['id'],
      additionalProperties: false,
    },
    output: {
      schema: OUTPUT_SCHEMA,
      render: (_args, value) => {
        if (value?.ok !== true) return renderFailure(value?.error);
        return [textBlock(['已更新灵感仓库里的项目：', ...renderProject(value.project)].join('\n'))];
      },
    },
    async execute(args) {
      try {
        const patch = {};
        for (const key of ['name', 'description', 'tags', 'kind', 'pinned']) {
          if (args !== null && typeof args === 'object' && Object.prototype.hasOwnProperty.call(args, key)) patch[key] = args[key];
        }
        if (Object.keys(patch).length === 0) return fail('nothing_to_update', '至少提供 name、description、tags、kind、pinned 中的一个字段。');
        const project = await repo.update(typeof args?.id === 'string' ? args.id : '', patch);
        return { ok: true, project: brief(project) };
      } catch (error) {
        return fromException(error, 'update_failed');
      }
    },
  };

  const removeTool = {
    name: 'inspiration_remove_project',
    description: [
      '从「灵感仓库」移除一条项目登记（不删除磁盘上的任何文件）。',
      '**必须先得到用户明确同意**（用户说「把它从仓库里拿掉/移除」），并传 confirm:true；只移除登记、原目录保持不动。',
    ].join('\n'),
    parameters: {
      type: 'object',
      properties: {
        id: { type: 'string', description: '项目 id（从 inspiration_list_projects 取）。' },
        confirm: { type: 'boolean', description: '用户已明确同意从仓库移除该登记时为 true。' },
      },
      required: ['id', 'confirm'],
      additionalProperties: false,
    },
    output: {
      schema: OUTPUT_SCHEMA,
      render: (_args, value) => {
        if (value?.ok !== true) return renderFailure(value?.error);
        return [textBlock(`已从灵感仓库移除登记《${value.removed?.name}》（${value.removed?.id}）。只是不再登记，磁盘上的项目文件没有被删除或移动。`)];
      },
    },
    async execute(args) {
      try {
        if (args?.confirm !== true) {
          return fail('confirm_required', '需要用户明确同意，并传 confirm:true 才能从仓库移除登记。', '先向用户确认；这只移除登记，不会删除磁盘文件。');
        }
        const removed = await repo.remove(typeof args?.id === 'string' ? args.id : '');
        return { ok: true, removed: { id: removed.id, name: removed.name, path: removed.path }, filesUntouched: true };
      } catch (error) {
        return fromException(error, 'remove_failed');
      }
    },
  };

  return [listTool, addTool, updateTool, removeTool];
}
