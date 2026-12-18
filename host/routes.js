/**
 * 宿主 HTTP 接口 —— 页面（client 半）与宿主之间的唯一通道。
 *
 * 路由前缀：`/inspiration-repo/api/*`
 * 安全约定：
 *   1. 只接受环回来源（本机能力，不对外暴露）；
 *   2. JSON 请求体上限 256KB；
 *   3. 错误一律转成结构化 JSON，不留未处理 rejection；
 *   4. 写操作只接受 POST。
 */
import { RepoError } from './repo.js';
import { ScanError, expandUserPath, scanProject } from './scanner.js';

const API_PREFIX = '/inspiration-repo/api';
const MAX_JSON_BYTES = 256 * 1024;
const LOOPBACK = new Set(['127.0.0.1', '::1', '::ffff:127.0.0.1']);

class BodyError extends Error {
  constructor(status, code, message) {
    super(message);
    this.status = status;
    this.code = code;
  }
}

function isLoopback(request) {
  return LOOPBACK.has(request.socket?.remoteAddress ?? '');
}

function sendJson(response, status, payload) {
  const body = JSON.stringify(payload);
  response.writeHead(status, {
    'content-type': 'application/json; charset=utf-8',
    'cache-control': 'no-store',
    'content-length': String(Buffer.byteLength(body, 'utf8')),
  });
  response.end(body);
}

function fail(response, status, code, message) {
  sendJson(response, status, { ok: false, error: { code, message } });
}

function readBody(request, limit) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    let bytes = 0;
    let settled = false;
    const finish = (fn) => {
      if (settled) return;
      settled = true;
      fn();
    };
    request.on('data', (chunk) => {
      if (settled) return;
      bytes += chunk.length;
      if (bytes > limit) {
        finish(() => {
          request.removeAllListeners('data');
          request.resume();
          reject(new BodyError(413, 'too_large', `请求体超过 ${Math.round(limit / 1024)}KB 上限`));
        });
        return;
      }
      chunks.push(chunk);
    });
    request.on('end', () => finish(() => resolve(Buffer.concat(chunks))));
    request.on('error', (error) => finish(() => reject(error)));
  });
}

async function readJsonBody(request) {
  const raw = await readBody(request, MAX_JSON_BYTES);
  if (raw.length === 0) return {};
  let parsed;
  try {
    parsed = JSON.parse(raw.toString('utf8'));
  } catch {
    throw new BodyError(400, 'bad_json', '请求体不是合法 JSON');
  }
  if (typeof parsed !== 'object' || parsed === null || Array.isArray(parsed)) {
    throw new BodyError(400, 'bad_json', '请求体必须是 JSON 对象');
  }
  return parsed;
}

function errorStatus(error) {
  if (error instanceof BodyError) return error.status;
  if (error instanceof ScanError || error instanceof RepoError) {
    if (error.code === 'not_found' || error.code === 'missing') return 404;
    if (error.code === 'duplicate') return 409;
    if (error.code === 'forbidden') return 403;
    if (error.code === 'scan_failed' || error.code === 'open_failed') return 500;
    return 400;
  }
  return 500;
}

function errorPayload(error) {
  const payload = {
    code: typeof error?.code === 'string' ? error.code : 'internal',
    message: error instanceof Error ? error.message : String(error),
  };
  if (typeof error?.hint === 'string') payload.hint = error.hint;
  return payload;
}

function pickPatch(body) {
  const patch = {};
  for (const key of ['name', 'description', 'tags', 'kind', 'pinned']) {
    if (Object.prototype.hasOwnProperty.call(body, key)) patch[key] = body[key];
  }
  return patch;
}

/**
 * 注册本插件的 HTTP 路由。
 * @param {any} ctx 已注入 `webServer` 的宿主上下文
 * @param {import('./repo.js').Repo} repo
 * @returns {boolean} 是否注册成功
 */
export function registerRoutes(ctx, repo) {
  const server = typeof ctx.get === 'function' ? ctx.get('webServer') : undefined;
  if (typeof server !== 'object' || server === null || typeof server.register !== 'function') return false;

  const dispatch = async (request, response) => {
    try {
      if (!isLoopback(request)) {
        fail(response, 403, 'forbidden', '灵感仓库接口只接受本机访问');
        return;
      }
      const url = new URL(request.url ?? '/', 'http://127.0.0.1');
      let path = url.pathname;
      if (!path.startsWith(API_PREFIX)) {
        fail(response, 404, 'not_found', '未知的灵感仓库接口');
        return;
      }
      path = path.slice(API_PREFIX.length);
      if (path.length > 1) path = path.replace(/\/+$/, '');
      const method = (request.method ?? 'GET').toUpperCase();

      if (path === '/projects' && method === 'GET') {
        await repo.ensureReady();
        sendJson(response, 200, { ok: true, projects: repo.list(), summary: repo.summary(), dataDir: repo.dataDir, platform: process.platform });
        return;
      }

      if (path === '/scan' && method === 'POST') {
        const body = await readJsonBody(request);
        const target = expandUserPath(body?.path);
        const scan = await scanProject(target);
        sendJson(response, 200, { ok: true, scan });
        return;
      }

      if (path === '/add' && method === 'POST') {
        const body = await readJsonBody(request);
        const project = await repo.add({ path: body?.path, name: body?.name, description: body?.description, tags: body?.tags, kind: body?.kind, pinned: body?.pinned });
        sendJson(response, 200, { ok: true, project });
        return;
      }

      if (path === '/update' && method === 'POST') {
        const body = await readJsonBody(request);
        const id = typeof body?.id === 'string' ? body.id : '';
        if (id === '') {
          fail(response, 400, 'missing_id', '缺少项目 id');
          return;
        }
        const patch = pickPatch(body);
        if (Object.keys(patch).length === 0) {
          fail(response, 400, 'nothing_to_update', '没有可以更新的字段');
          return;
        }
        const project = await repo.update(id, patch);
        sendJson(response, 200, { ok: true, project });
        return;
      }

      if (path === '/rescan' && method === 'POST') {
        const body = await readJsonBody(request);
        const project = await repo.rescan(typeof body?.id === 'string' ? body.id : '');
        sendJson(response, 200, { ok: true, project });
        return;
      }

      if (path === '/refresh' && method === 'POST') {
        const projects = await repo.refreshAll();
        sendJson(response, 200, { ok: true, projects, summary: repo.summary(), dataDir: repo.dataDir });
        return;
      }

      if (path === '/remove' && method === 'POST') {
        const body = await readJsonBody(request);
        const removed = await repo.remove(typeof body?.id === 'string' ? body.id : '');
        sendJson(response, 200, { ok: true, id: removed.id, name: removed.name });
        return;
      }

      if (path === '/open' && method === 'POST') {
        const body = await readJsonBody(request);
        const project = await repo.openFolder(typeof body?.id === 'string' ? body.id : '');
        sendJson(response, 200, { ok: true, project });
        return;
      }

      fail(response, 404, 'not_found', `未知接口：${method} ${path}`);
    } catch (error) {
      try {
        sendJson(response, errorStatus(error), { ok: false, error: errorPayload(error) });
      } catch {
        /* 响应已发出或连接已断 */
      }
    }
  };

  try {
    const dispose = server.register({
      kind: 'prefix',
      path: API_PREFIX,
      handler: (request, response) => {
        void dispatch(request, response);
      },
    });
    ctx.effect(() => dispose, 'dsh-inspiration-repo: http routes');
    return true;
  } catch {
    return false;
  }
}

export { API_PREFIX };
