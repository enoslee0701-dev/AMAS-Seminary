#!/usr/bin/env node
/**
 * 把改前、改后两张截图左右拼成一张，方便人眼对照（U-03）。
 *   node tests/visual/pair.mjs <改前.png> <改后.png> <输出.png> [缩放，默认 0.5]
 */
import fs from 'node:fs';
import puppeteer from 'puppeteer-core';
import { requireChrome } from '../../scripts/helpers/chrome.mjs';
const [a, b, out, scale = '0.5'] = process.argv.slice(2);
const br = await puppeteer.launch({ executablePath: requireChrome(), headless: 'new', args: ['--no-sandbox'] });
const p = await br.newPage();
const d = await p.evaluate(async (a64, b64, s) => {
  const load = src => new Promise(r => { const i = new Image(); i.onload = () => r(i); i.src = src; });
  const [ia, ib] = await Promise.all([load('data:image/png;base64,' + a64), load('data:image/png;base64,' + b64)]);
  const c = document.createElement('canvas'); c.width = (ia.width + ib.width + 20) * s; c.height = Math.max(ia.height, ib.height) * s;
  const x = c.getContext('2d'); x.fillStyle = '#f0f'; x.fillRect(0, 0, c.width, c.height);
  x.drawImage(ia, 0, 0, ia.width * s, ia.height * s); x.drawImage(ib, (ia.width + 20) * s, 0, ib.width * s, ib.height * s);
  return c.toDataURL('image/png').split(',')[1];
}, fs.readFileSync(a).toString('base64'), fs.readFileSync(b).toString('base64'), Number(scale));
fs.writeFileSync(out, Buffer.from(d, 'base64'));
await br.close();
