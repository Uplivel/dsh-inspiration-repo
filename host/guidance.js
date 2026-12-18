/**
 * 系统提示里的简短使用说明：让模型知道什么时候把工程收进/查出灵感仓库。
 * 必须经 `ctx.inject(['systemPrompt'], …)` 调用。
 */
export const GUIDANCE_SECTION = 'dsh-inspiration-repo';
export const GUIDANCE_ORDER = 3045;

export const GUIDANCE_TEXT = [
  '## 灵感仓库（插件 dsh-inspiration-repo）',
  '',
  '用户做过的 DSH 插件、Blender 工程和其他本地工程可以收录在左侧栏「灵感仓库」里。仓库只登记项目目录的位置和笔记，不复制、不移动、不修改原文件。',
  '- 用户说「把这个工程收进灵感仓库 / 存到仓库里」并给出目录时：调用 `inspiration_add_project`（path 用绝对路径或 `~/…`，可选 name、description、tags、kind）。',
  '- 用户问仓库里有什么、找某个工程时：调用 `inspiration_list_projects`，可按 kind（plugin / blender / other）或 query 过滤。',
  '- 修改名称、简介、标签、置顶或类型用 `inspiration_update_project`。',
  '- `inspiration_remove_project` 只从仓库移除登记、不删除磁盘文件，但必须先得到用户明确同意并传 confirm:true。',
  '- 需要用户自己管理时，提示左侧栏「灵感仓库」入口。',
].join('\n');

export function installGuidance(host) {
  const service = host.get('systemPrompt');
  if (typeof service !== 'object' || service === null || typeof service.section !== 'function') return false;
  try {
    service.section({ name: GUIDANCE_SECTION, order: GUIDANCE_ORDER, text: GUIDANCE_TEXT });
    return true;
  } catch {
    return false;
  }
}
