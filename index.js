/**
 * dsh-inspiration-repo —— 宿主半（灵感仓库）。
 *
 *   1. 存储：`$DSH_HOME/inspiration-repo/projects.json`，只登记本地工程目录与笔记；
 *   2. HTTP API：给左侧栏「灵感仓库」页面做列表 / 识别 / 收录 / 编辑 / 移除 / 打开文件夹；
 *   3. 4 个 `inspiration_*` 工具：让 Agent 也能收录、查找和整理灵感仓库；
 *   4. 系统提示：简短说明何时使用这些工具。
 *
 * `webServer` / `systemPrompt` 可能晚于 apply 就绪，所以用 `ctx.inject([...], cb)` 惰性挂载。
 */
import { installGuidance } from './host/guidance.js';
import { resolveDataDir } from './host/paths.js';
import { Repo } from './host/repo.js';
import { registerRoutes } from './host/routes.js';
import { createTools } from './host/tools.js';

export const name = 'dsh-inspiration-repo';
export const inject = ['tools'];

function warn(message) {
  try {
    console.warn(`[dsh-inspiration-repo] ${message}`);
  } catch {
    /* 控制台不可用也不影响主流程 */
  }
}

/**
 * @param {any} ctx 宿主 Cordis 上下文
 * @param {{ dataDir?: string }} [config] cordis.patch.yml 中本行的 `config:` 段
 */
export function apply(ctx, config = {}) {
  const resolved = resolveDataDir(config?.dataDir);
  for (const note of resolved.notes) warn(note);
  const repo = new Repo({ dataDir: resolved.dataDir, logger: warn });

  // ① 工具：注册在插件自己的 effect 上，卸载即注销。
  ctx.effect(() => {
    const disposers = createTools(repo).map((tool) => ctx.tools.register(tool));
    return () => {
      for (const dispose of disposers) {
        try {
          dispose();
        } catch {
          /* 幂等清理 */
        }
      }
    };
  }, 'dsh-inspiration-repo: tools');

  // ② 惰性挂载 HTTP 路由与系统提示。
  if (typeof ctx.inject === 'function') {
    ctx.inject(['webServer'], (host) => {
      try {
        registerRoutes(host, repo);
      } catch (error) {
        warn(`注册 HTTP 路由失败：${error?.message ?? error}`);
      }
    });
    ctx.inject(['systemPrompt'], (host) => {
      try {
        installGuidance(host);
      } catch (error) {
        warn(`注册系统提示失败：${error?.message ?? error}`);
      }
    });
  } else {
    try {
      registerRoutes(ctx, repo);
    } catch {
      /* 极旧宿主没有 inject：退回立即尝试 */
    }
    try {
      installGuidance(ctx);
    } catch {
      /* 同上 */
    }
  }

  // ③ 预热读盘：第一次打开面板少等一次 I/O。
  void repo.ensureReady().catch((error) => warn(`读取仓库失败：${error?.message ?? error}`));
}

export { Repo };
