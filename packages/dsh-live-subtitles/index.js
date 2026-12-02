/**
 * dsh-live-subtitles · Host half
 *
 * Owns the Python sidecar (system-audio capture + local ASR + translation),
 * exposes a document-relative SSE channel for subtitle events, a Connection
 * RPC channel for the floating panel, and agent tools for start/stop.
 */

import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import { existsSync } from 'node:fs';
import { homedir } from 'node:os';

const HERE = dirname(fileURLToPath(import.meta.url));
const WORKER = join(HERE, 'python', 'worker.py');
const SSE_PATH = '/live-subtitles/events';
const RPC_CHANNEL = '/live-subtitles';
const MAX_SEGMENTS = 80;

/**
 * 按优先级找可用的 Python 解释器。
 *
 * 以前这里硬编码 `/Users/songze/env/s11/bin/python3`，换机器或换环境直接崩，
 * 且没有任何回退。现在依次尝试：显式环境变量 → 插件自带的 venv → 家目录常见
 * 环境 → PATH 里的 python3。找不到就返回 PATH 名字，让 spawn 自己报 ENOENT。
 */
function resolvePython() {
  const explicit = process.env.LIVE_SUBTITLES_PYTHON;
  if (typeof explicit === 'string' && explicit.trim() !== '') return explicit.trim();

  const candidates = [
    join(HERE, '.venv', 'bin', 'python3'),          // 插件自带 venv（推荐部署方式）
    join(homedir(), 'env', 's11', 'bin', 'python3'), // 本机既有环境，保留兼容
  ];
  for (const candidate of candidates) {
    if (existsSync(candidate)) return candidate;
  }
  return 'python3'; // 交给 PATH 解析
}

const DEFAULT_PYTHON = resolvePython();

export const name = 'live-subtitles';
export const inject = ['tools', 'connection', 'webServer'];

// ---- shared state ---------------------------------------------------------
let child = null;
let stdoutBuf = '';
const sseClients = new Set();
const segments = [];       // last N finalized segments, newest first
let status = { state: 'stopped', detail: '' };

function broadcast(event) {
  const line = `data: ${JSON.stringify(event)}\n\n`;
  for (const res of sseClients) {
    try { res.write(line); } catch { /* client gone; 'close' cleans it */ }
  }
}

function sendWorker(msg) {
  if (child === null || child.stdin === null || child.stdin.destroyed) return false;
  child.stdin.write(JSON.stringify(msg) + '\n');
  return true;
}

function handleWorkerEvent(ev) {
  if (ev === null || typeof ev !== 'object') return;

  if (ev.type === 'status') {
    status = { state: ev.state, detail: ev.detail ?? '' };
    broadcast({ type: 'status', ...status });
    return;
  }
  if (ev.type === 'error') {
    broadcast({ type: 'error', message: ev.message });
    return;
  }
  if (ev.type === 'pong') {
    return;
  }
  if (ev.type === 'segment') {
    const item = {
      id: ev.id,
      lang: ev.lang ?? 'en',
      original: ev.original ?? '',
      translation: ev.translation ?? '',
      final: ev.final === true,
      ts: Date.now(),
    };
    broadcast({ type: 'segment', segment: item });

    if (item.final) {
      // Replace the matching partial segment, or insert a new one.
      const idx = segments.findIndex((s) => s.id === item.id);
      if (idx >= 0) segments.splice(idx, 1, item);
      else segments.unshift(item);
      if (segments.length > MAX_SEGMENTS) segments.length = MAX_SEGMENTS;
    }
  }
}

function ensureWorker() {
  if (child !== null && !child.killed && child.exitCode === null) return child;
  stdoutBuf = '';
  const python = DEFAULT_PYTHON;
  child = spawn(python, [WORKER], {
    stdio: ['pipe', 'pipe', 'pipe'],
    env: {
      ...process.env,
      PYTHONUNBUFFERED: '1',
      HF_ENDPOINT: process.env.HF_ENDPOINT || 'https://hf-mirror.com',
    },
  });

  child.stdout.on('data', (chunk) => {
    stdoutBuf += chunk.toString('utf8');
    let nl;
    while ((nl = stdoutBuf.indexOf('\n')) >= 0) {
      const line = stdoutBuf.slice(0, nl).trim();
      stdoutBuf = stdoutBuf.slice(nl + 1);
      if (line === '') continue;
      try { handleWorkerEvent(JSON.parse(line)); }
      catch { /* ignore malformed worker output */ }
    }
  });

  child.stderr.on('data', (chunk) => {
    const text = chunk.toString('utf8').trim();
    if (text !== '') console.error('[live-subtitles] worker:', text);
  });

  child.on('exit', (code) => {
    child = null;
    status = { state: 'stopped', detail: `worker exited (${code})` };
    broadcast({ type: 'status', ...status });
  });

  child.on('error', (err) => {
    child = null;
    // ENOENT 几乎总是「找不到 Python」：给出可操作的下一步，而不是只抛一个系统错误。
    const detail = err.code === 'ENOENT'
      ? `找不到 Python 解释器（尝试过：${DEFAULT_PYTHON}）。请安装 Python 3，或用环境变量 LIVE_SUBTITLES_PYTHON 指定解释器路径。`
      : err.message;
    status = { state: 'error', detail };
    broadcast({ type: 'status', ...status });
    broadcast({ type: 'error', message: `cannot start worker: ${detail}` });
  });

  return child;
}

function start() {
  ensureWorker();
  const ok = sendWorker({ cmd: 'start' });
  if (ok) {
    status = { state: 'starting', detail: 'starting worker' };
    broadcast({ type: 'status', ...status });
  }
  return { ok, status };
}

function stop() {
  const ok = sendWorker({ cmd: 'stop' });
  if (ok) {
    status = { state: 'stopped', detail: 'stopped' };
    broadcast({ type: 'status', ...status });
  }
  return { ok, status };
}

function getState() {
  let running = false;
  if (child !== null && child.stdin !== null && !child.stdin.destroyed) {
    sendWorker({ cmd: 'ping' });
    running = true;
  }
  return { status, running, segments: [...segments] };
}

function renderResult(args, value) {
  return [{ type: 'text', text: JSON.stringify(value, null, 2) }];
}

const RESULT_SCHEMA = {
  type: 'object',
  properties: {
    ok: { type: 'boolean' },
    message: { type: 'string' },
  },
  required: ['ok'],
};

function tool(name, description, parameters, execute) {
  const properties = {};
  const required = [];
  for (const [key, def] of Object.entries(parameters)) {
    const { required: need, ...clean } = def;
    properties[key] = clean;
    if (need === true) required.push(key);
  }
  return {
    name,
    description,
    parameters: { type: 'object', properties, required, additionalProperties: false },
    output: { schema: RESULT_SCHEMA, render: renderResult },
    timeoutMs: 20_000,
    execute,
  };
}

function registerTools(ctx) {
  const defs = [
    tool(
      'live_subtitles_start',
      '开始实时字幕：采集 Mac 系统回环音频（不是麦克风），本地识别中文/日文/英文并翻译成中文，显示在悬浮字幕面板。',
      {},
      async () => {
        const result = start();
        return {
          ok: result.ok,
          message: result.ok
            ? '实时字幕已启动。请播放任意应用的音频，悬浮面板会显示原文和中文译文。'
            : '启动失败：字幕进程不可用。',
        };
      },
    ),
    tool(
      'live_subtitles_stop',
      '停止实时字幕。',
      {},
      async () => {
        const result = stop();
        return { ok: result.ok, message: result.ok ? '实时字幕已停止。' : '停止失败。' };
      },
    ),
    tool(
      'live_subtitles_status',
      '查看实时字幕状态与最近识别到的字幕（原文 + 中文译文）。',
      {},
      async () => {
        const state = getState();
        return {
          ok: true,
          message: JSON.stringify({
            status: state.status,
            running: state.running,
            recent: state.segments.slice(0, 10).map((s) => ({ original: s.original, translation: s.translation, lang: s.lang })),
          }),
        };
      },
    ),
  ];
  const disposers = defs.map((d) => ctx.tools.register(d));
  ctx.effect(() => () => { for (const d of disposers) d(); }, 'live-subtitles: tools');
}

function registerSse(ctx) {
  const dispose = ctx.webServer.register({
    kind: 'exact',
    path: SSE_PATH,
    handler: (req, res) => {
      if (req.method !== 'GET' && req.method !== 'HEAD') {
        res.writeHead(405);
        res.end();
        return;
      }
      res.writeHead(200, {
        'content-type': 'text/event-stream; charset=utf-8',
        'cache-control': 'no-cache',
        'connection': 'keep-alive',
        'access-control-allow-origin': '*',
      });
      res.write(': connected\n\n');
      res.write(`data: ${JSON.stringify({ type: 'snapshot', status, segments })}\n\n`);
      sseClients.add(res);
      res.on('close', () => { sseClients.delete(res); });
    },
  });
  ctx.effect(() => () => {
    dispose();
    for (const res of sseClients) { try { res.destroy(); } catch { /* ignore */ } }
    sseClients.clear();
  }, 'live-subtitles: SSE channel');
}

function registerRpc(ctx) {
  // Bind registration to this plugin's fiber, as with easy-schedule.
  let rpc;
  let proto = ctx.connection;
  while (proto !== null) {
    const desc = Object.getOwnPropertyDescriptor(proto, 'rpc');
    if (desc !== undefined) {
      rpc = desc.get === undefined ? ctx.connection.rpc : desc.get.call(ctx.connection);
      break;
    }
    proto = Object.getPrototypeOf(proto);
  }
  rpc ??= ctx.connection.rpc;
  if (rpc === undefined || typeof rpc.handle !== 'function') return;

  const dispose = rpc.handle(RPC_CHANNEL, async (endpoint, rawPayload) => {
    try {
      let value;
      switch (endpoint) {
        case 'start': value = start(); break;
        case 'stop': value = stop(); break;
        case 'status': value = getState(); break;
        case 'clear':
          segments.length = 0;
          broadcast({ type: 'cleared' });
          value = { ok: true };
          break;
        default:
          return { ok: false, error: { code: 'unknown_endpoint', message: `未知操作：${endpoint}` } };
      }
      return { ok: true, value };
    } catch (err) {
      return { ok: false, error: { code: 'rpc_error', message: err instanceof Error ? err.message : String(err) } };
    }
  });
  if (typeof dispose === 'function') ctx.effect(() => () => dispose());
}

export function apply(ctx) {
  registerTools(ctx);
  registerSse(ctx);
  registerRpc(ctx);

  ctx.effect(() => () => {
    if (child !== null) {
      try { sendWorker({ cmd: 'quit' }); } catch { /* ignore */ }
      setTimeout(() => {
        if (child !== null && !child.killed) child.kill('SIGTERM');
      }, 500).unref?.();
    }
  }, 'live-subtitles: worker lifecycle');
}
