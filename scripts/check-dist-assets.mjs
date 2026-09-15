#!/usr/bin/env node
/**
 * 前端构建产物的资源引用检查（T-021）。
 *
 * 用法：node scripts/check-dist-assets.mjs [产物目录，默认 dist]
 * 退出码：0 = 引用到的本地文件都在；1 = 有缺失（逐条列出「谁引用了什么」）；2 = 目录不存在
 *
 * 只查**能静态确定**的本地引用：
 *   HTML   src / href / poster / srcset（相对路径按 HTML 所在目录解析，/ 开头按产物根解析）
 *   CSS    url(...)（同上，相对路径按 CSS 所在目录解析）
 *   JS     字符串字面量里 / 开头、带常见资源扩展名的路径（vite 以 base '/' 输出的就是这种）
 * 跳过：http(s): // data: blob: mailto: tel: javascript: # 开头的外部或非文件引用；
 *       JS 里用模板字符串拼出来的路径看不见，不在本检查范围内。
 *
 * 为什么需要它：vite 遇到构建期不存在的 `<link href="/index.css">` 只打一行警告
 * 「will remain unchanged to be resolved at runtime」，构建照样退出 0，产物上线后 404。
 */
import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

const EXTERNAL = /^(?:[a-z][a-z0-9+.-]*:|\/\/|#)/i;
const ASSET_EXT = 'png|jpe?g|gif|webp|avif|svg|ico|mp3|m4a|ogg|wav|mp4|webm|json|css|js|mjs|html|woff2?|ttf|otf|pdf|txt';

function walk(dir) {
  const out = [];
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const p = path.join(dir, entry.name);
    if (entry.isDirectory()) out.push(...walk(p));
    else out.push(p);
  }
  return out;
}

/** 从一个产物文件里取出本地引用：[{ ref, resolved }]。resolved 是相对产物根的路径。 */
export function refsInFile(root, file, text) {
  const ext = path.extname(file).toLowerCase();
  const raw = [];
  if (ext === '.html') {
    for (const m of text.matchAll(/\s(?:src|href|poster)\s*=\s*["']([^"']+)["']/gi)) raw.push(m[1]);
    for (const m of text.matchAll(/\ssrcset\s*=\s*["']([^"']+)["']/gi)) {
      for (const part of m[1].split(',')) raw.push(part.trim().split(/\s+/)[0]);
    }
  } else if (ext === '.css') {
    for (const m of text.matchAll(/url\(\s*(['"]?)([^'")]+)\1\s*\)/gi)) raw.push(m[2]);
  } else if (ext === '.js' || ext === '.mjs') {
    const re = new RegExp(`["'\`](\\/[A-Za-z0-9_\\-./%]+\\.(?:${ASSET_EXT}))(?:[?#][^"'\`]*)?["'\`]`, 'g');
    for (const m of text.matchAll(re)) raw.push(m[1]);
  } else {
    return [];
  }

  const out = [];
  for (const r of raw) {
    const ref = r.trim();
    if (!ref || EXTERNAL.test(ref)) continue;
    /* JS 里只收 / 开头的；HTML / CSS 的相对路径按文件所在目录解析 */
    if ((ext === '.js' || ext === '.mjs') && !ref.startsWith('/')) continue;
    const clean = ref.replace(/[?#].*$/, '');
    let decoded = clean;
    try { decoded = decodeURIComponent(clean); } catch { /* 保留原样 */ }
    /* 指向目录（如 discover.html 里回 App 的 href="/"）：静态托管给的是该目录的 index.html */
    if (decoded.endsWith('/')) decoded += 'index.html';
    const abs = decoded.startsWith('/')
      ? path.join(root, decoded)
      : path.resolve(path.dirname(file), decoded);
    out.push({ ref, resolved: path.relative(root, abs) });
  }
  return out;
}

/** 列出所有缺失的引用：[{ from, ref }]，from 为相对产物根的文件路径。 */
export function findMissingAssets(root) {
  const missing = [];
  let checked = 0;
  for (const file of walk(root)) {
    const refs = refsInFile(root, file, fs.readFileSync(file, 'utf8'));
    for (const { ref, resolved } of refs) {
      checked += 1;
      const target = path.join(root, resolved);
      const inside = !resolved.startsWith('..') && !path.isAbsolute(resolved);
      if (!inside || !fs.existsSync(target) || !fs.statSync(target).isFile()) {
        missing.push({ from: path.relative(root, file), ref });
      }
    }
  }
  return { missing, checked };
}

const isCli = process.argv[1] && pathToFileURL(path.resolve(process.argv[1])).href === import.meta.url;
if (isCli) {
  const dir = path.resolve(process.argv[2] ?? 'dist');
  if (!fs.existsSync(dir) || !fs.statSync(dir).isDirectory()) {
    console.error(`DIST_ASSETS FAIL: 产物目录不存在：${dir}（先构建）`);
    process.exit(2);
  }
  const { missing, checked } = findMissingAssets(dir);
  if (missing.length) {
    console.error(`DIST_ASSETS FAIL: ${missing.length} 处引用的文件不在产物里（共检查 ${checked} 处）`);
    for (const m of missing) console.error(`  ${m.from} → ${m.ref}`);
    process.exit(1);
  }
  const shown = path.relative(process.cwd(), dir);
  console.log(`DIST_ASSETS OK: ${checked} 处本地引用，全部存在（${!shown || shown.startsWith('..') ? dir : shown}）`);
}

