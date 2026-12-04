import { randomUUID } from 'node:crypto';
import type { ErrorRequestHandler, RequestHandler } from 'express';
import { safeErrorMessage } from '../realtime/logRedact.js';

/**
 * 请求日志与兜底的错误处理。
 *
 * 一条请求一行 JSON：时间、编号、方法、路径、状态码、耗时。
 * **不记**查询参数、正文、令牌、IP 和用户编号；路径里的编号也换成 :id。
 * 编号同时放进响应头 X-Request-Id，用户报错时可以拿它来对日志。
 */

const ID = /^(?:[0-9a-f]{8}-[0-9a-f-]{27}|\d+|[\w-]{16,})$/i;
export const maskPath = (path: string): string =>
  path.split('/').map(part => (ID.test(part) ? ':id' : part)).join('/');

const write = (entry: Record<string, unknown>) => {
  if (process.env.NODE_ENV === 'test') return;
  console.log(JSON.stringify({ t: new Date().toISOString(), ...entry }));
};

export const requestLog: RequestHandler = (req, res, next) => {
  const id = randomUUID().slice(0, 8);
  const started = performance.now();
  res.locals.requestId = id;
  res.setHeader('X-Request-Id', id);
  const path = maskPath(req.path);
  res.on('finish', () => {
    if (path.startsWith('/api/health')) return;
    write({ id, method: req.method, path, status: res.statusCode, ms: Math.round(performance.now() - started) });
  });
  next();
};

/** 路由里没接住的错误：记下来，给客户端一句不带内部细节的答复。 */
export const errorHandler: ErrorRequestHandler = (err, req, res, next) => {
  if (res.headersSent) { next(err); return; }
  const status = Number(err?.status ?? err?.statusCode) || 500;
  /* 4xx 的报错文字可能带着请求正文的片段（比如写坏的登录请求），只留类型。 */
  const reason = status >= 500 ? safeErrorMessage(err) : String(err?.type ?? 'bad request');
  write({ id: res.locals.requestId, level: 'error', method: req.method, path: maskPath(req.path), status, error: reason });
  res.status(status).json({ error: status >= 500 ? 'internal error' : reason, requestId: res.locals.requestId });
};
