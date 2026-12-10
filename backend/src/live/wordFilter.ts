import fs from 'node:fs';
import { BLOCKED_WORDS } from './blockedWords.js';

/**
 * 过滤词比对（V-DEC4）。词表见 blockedWords.ts；BLOCKED_WORDS_FILE 可以在部署时追加。
 *
 * 比对前两边都做同样的整理：Unicode NFKC（全角 → 半角、兼容字）→ 小写 → 去掉空白、标点、符号、零宽字符。
 * 所以「傻 逼」「傻-逼」「ＦＵＣＫ」「f.u.c.k」都能认出来。
 * 命中返回 false（拦下）；调用方负责告诉发送者，不静默吞掉。
 */

const STRIP = /[\s\p{P}\p{S}​-‍⁠﻿]/gu;
const MIN_WORD = 2;

export function normalizeForMatch(text: string): string {
  return text.normalize('NFKC').toLowerCase().replace(STRIP, '');
}

/** 文本文件 → 词：一行一个，空行和 # 开头的行不算，整理后少于 2 个字的不收，去重。 */
export function parseWordList(text: string): string[] {
  const out = new Set<string>();
  for (const line of text.split(/\r?\n/)) {
    const t = line.trim();
    if (!t || t.startsWith('#')) continue;
    const w = normalizeForMatch(t);
    if ([...w].length >= MIN_WORD) out.add(w);
  }
  return [...out];
}

/** 内置词表 + BLOCKED_WORDS_FILE（读不到只记一行警告，照常用内置的）。 */
export function loadBlockedWords(env: NodeJS.ProcessEnv = process.env): string[] {
  const words = new Set(parseWordList(BLOCKED_WORDS.join('\n')));
  const file = env.BLOCKED_WORDS_FILE?.trim();
  if (file) {
    try {
      for (const w of parseWordList(fs.readFileSync(file, 'utf8'))) words.add(w);
    } catch (e) {
      console.warn(`[word-filter] BLOCKED_WORDS_FILE 读不到，只用内置词表：${(e as Error).message}`);
    }
  }
  return [...words];
}

/** 返回 true = 可以发；false = 含过滤词。 */
export function createWordFilter(words: readonly string[]): (text: string) => boolean {
  const list = words.map(normalizeForMatch).filter(w => [...w].length >= MIN_WORD);
  return text => {
    const t = normalizeForMatch(text);
    return !list.some(w => t.includes(w));
  };
}
