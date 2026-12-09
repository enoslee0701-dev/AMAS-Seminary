#!/usr/bin/env node
/**
 * 把一个目录下的截图按文件名排成总览图，每张 N 屏（U-05 逐页检查用）。
 *   node tests/visual/sheet.mjs <截图目录> <输出前缀> [每张几屏，默认 6] [缩放，默认 0.3]
 */
import fs from 'node:fs';
import path from 'node:path';
import puppeteer from 'puppeteer-core';
import { requireChrome } from '../../scripts/helpers/chrome.mjs';
const [dir, prefix, perArg = '6', scaleArg = '0.3'] = process.argv.slice(2);
const per = Number(perArg); const scale = Number(scaleArg);
const files = fs.readdirSync(dir).filter(f => f.endsWith('.png')).sort();
const br = await puppeteer.launch({ executablePath: requireChrome(), headless: 'new', args: ['--no-sandbox'] });
const p = await br.newPage();
for (let i = 0; i < files.length; i += per) {
  const group = files.slice(i, i + per);
  const data = await p.evaluate(async (imgs, s) => {
    const load = src => new Promise(r => { const im = new Image(); im.onload = () => r(im); im.src = src; });
    const ims = await Promise.all(imgs.map(x => load('data:image/png;base64,' + x.b64)));
    const w = ims[0].width * s; const h = ims[0].height * s; const gap = 8; const label = 22;
    const c = document.createElement('canvas'); c.width = ims.length * (w + gap); c.height = h + label;
    const x = c.getContext('2d'); x.fillStyle = '#888'; x.fillRect(0, 0, c.width, c.height);
    ims.forEach((im, k) => {
      x.drawImage(im, k * (w + gap), label, w, h);
      x.fillStyle = '#fff'; x.font = '15px sans-serif'; x.fillText(imgs[k].name, k * (w + gap) + 4, 16);
    });
    return c.toDataURL('image/png').split(',')[1];
  }, group.map(f => ({ name: f.replace('.png', ''), b64: fs.readFileSync(path.join(dir, f)).toString('base64') })), scale);
  fs.writeFileSync(`${prefix}-${String(i / per + 1).padStart(2, '0')}.png`, Buffer.from(data, 'base64'));
}
await br.close();
