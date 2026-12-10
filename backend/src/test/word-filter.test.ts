/**
 * 公屏过滤词（V-DEC4，Enos 2026-12-10：自建词表，命中就拦下并告诉发送者）。
 *
 *   变体：空格、标点、全角、大小写都认得出
 *   不误伤：见证里的话（「我妈妈的病」「以前沉迷网赌，后来信主」）照常能发
 *   词表：注释、空行、一个字的不收；部署时可用 BLOCKED_WORDS_FILE 追加，读不到不出错
 *   接线：正式的公屏 / 提问拦下回 BLOCKED_TEXT（带中文原因）；大厅标题、公告也拦
 */
import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createWordFilter, loadBlockedWords, normalizeForMatch, parseWordList } from '../live/wordFilter.js';
import { LiveStore, contentTextFilter, liveStore } from '../live/store.js';
import { parseProfile } from '../directory/store.js';

describe('比对', () => {
  const pass = createWordFilter(['傻逼', 'fuck', '约炮']);

  test('★ 变体也认得出：空格、标点、全角、大小写、零宽字符', () => {
    for (const bad of ['你个傻逼', '傻 逼', '傻-逼', '傻.逼', 'FUCK', 'Ｆｕｃｋ', 'f.u.c.k', 'f u c k', '约​炮吗']) {
      assert.equal(pass(bad), false, bad);
    }
  });

  test('★ 不误伤：正常交通、见证里的话照常能发', () => {
    for (const fine of ['主内平安', '我妈妈的病好了，感谢主', '以前沉迷网赌，后来信主', '从死里复活', 'Lisbon 的弟兄', '']) {
      assert.equal(pass(fine), true, fine);
    }
  });

  test('整理规则', () => {
    assert.equal(normalizeForMatch(' Ａ-b　C！'), 'abc');
  });
});

describe('词表', () => {
  test('注释、空行、一个字的不收；去重', () => {
    assert.deepEqual(parseWordList('# 注释\n\n骂\n脏话\n脏 话\nBad Word\n'), ['脏话', 'badword']);
  });

  test('★ 内置词表载得进来；BLOCKED_WORDS_FILE 追加；读不到只警告', () => {
    const base = loadBlockedWords({});
    assert.ok(base.length >= 10);
    assert.ok(base.includes('傻逼'));
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'words-'));
    const file = path.join(dir, 'extra.txt');
    fs.writeFileSync(file, '# 同工追加\n假冒牧师\n');
    const more = loadBlockedWords({ BLOCKED_WORDS_FILE: file });
    assert.ok(more.includes('假冒牧师'));
    assert.equal(more.length, base.length + 1);
    const warn = console.warn;
    const warned: string[] = [];
    console.warn = (m: string) => { warned.push(m); };
    try {
      assert.deepEqual(loadBlockedWords({ BLOCKED_WORDS_FILE: path.join(dir, 'missing.txt') }), base);
    } finally { console.warn = warn; }
    assert.equal(warned.length, 1);
    fs.rmSync(dir, { recursive: true, force: true });
  });
});

describe('接线', () => {
  const a = { userId: 'u1', isManager: false };

  test('★ 正式公屏、提问：含过滤词 → BLOCKED_TEXT，带中文原因；正常的照常发', () => {
    const r = liveStore.chat('wf-room', a, '你个傻 逼');
    assert.equal(r.ok, false);
    assert.equal(r.ok === false && r.code, 'BLOCKED_TEXT');
    assert.match(r.ok === false ? r.message : '', /请修改后再发/);
    const q = liveStore.ask('wf-room', a, '约炮吗', false);
    assert.equal(q.ok === false && q.code, 'BLOCKED_TEXT');
    assert.equal(liveStore.chat('wf-room', a, '主内平安').ok, true);
  });

  test('控制字符照旧拦', () => {
    assert.equal(contentTextFilter('a\u0007b'), false);
    assert.equal(new LiveStore(() => 0, contentTextFilter).chat('r', a, '正常').ok, true);
  });

  test('★ 大厅标题、公告也拦，说清楚是哪一项', () => {
    const base = { theme: 'prayer', format: 'prayer.relay', title: '周三祷告会', notice: null, listed: true };
    assert.equal(parseProfile(base).ok, true);
    const t = parseProfile({ ...base, title: '约炮群' });
    assert.equal(t.ok, false);
    assert.match(t.ok === false ? t.message : '', /不合适的词语/);
    assert.equal(parseProfile({ ...base, notice: '加我 fuck' }).ok, false);
  });
});
