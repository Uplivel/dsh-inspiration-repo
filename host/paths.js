/**
 * 数据目录解析。
 *
 * 优先级：显式配置 `dataDir` → 环境变量 `DSH_HOME` → `<用户主目录>/.dsh`。
 * GUI 启动的宿主不设置 `DSH_HOME`，所以第三级是必需的回落，避免把用户数据写进 cwd。
 */
import { homedir } from 'node:os';
import { resolve } from 'node:path';

function stripTrailingSeparators(value) {
  let end = value.length;
  while (end > 1 && (value[end - 1] === '/' || value[end - 1] === '\\')) end -= 1;
  return value.slice(0, end);
}

/**
 * @param {unknown} configured
 * @returns {{ dataDir: string, notes: string[] }}
 */
export function resolveDataDir(configured) {
  const notes = [];
  const explicit = typeof configured === 'string' ? configured.trim() : '';
  if (explicit !== '') return { dataDir: resolve(explicit), notes };

  const fromEnv = process.env.DSH_HOME?.trim();
  if (fromEnv !== undefined && fromEnv !== '') {
    return { dataDir: resolve(stripTrailingSeparators(fromEnv), 'inspiration-repo'), notes };
  }

  notes.push('DSH_HOME 未设置（GUI 启动的宿主即如此），按约定回落到 <用户主目录>/.dsh');
  try {
    const userHome = homedir();
    if (userHome !== '') {
      return { dataDir: resolve(stripTrailingSeparators(userHome), '.dsh', 'inspiration-repo'), notes };
    }
  } catch {
    /* 落到最后一级 */
  }
  notes.push('DSH_HOME 与用户主目录都取不到，数据目录退化为进程工作目录下的 inspiration-repo（临时）');
  return { dataDir: resolve(process.cwd(), 'inspiration-repo'), notes };
}
