/**
 * 语音房 2.0 · 直播登记（大厅「正在进行」，V-12）。
 * 规则来源：docs/voice-rooms/VOICE_ROOMS_V2_SPEC.md §6.1、§7.5。
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { DIRECTORY_LIMITS, LiveDirectory, listingVisible, parseProfile, type ProfileInput } from '../directory/store.js';

const base = { theme: 'prayer', format: 'prayer.relay', title: '周三晚祷告会', notice: '为宣教士祷告', listed: true };
const input = (o: Partial<ProfileInput> = {}): ProfileInput => ({ ...(base as ProfileInput), ...o });

test('资料校验：主题、形式（必须属于本主题）、标题必填且有长度上限、公告可空、必须明说是否在大厅显示', () => {
  const ok = parseProfile(base);
  assert.ok(ok.ok);
  if (ok.ok) assert.deepEqual(ok.value, base);
  assert.equal(parseProfile({ ...base, theme: 'care' }).ok, false);
  assert.equal(parseProfile({ ...base, format: 'praise.worship' }).ok, false);
  assert.equal(parseProfile({ ...base, format: 'prayer.Relay; drop' }).ok, false);
  assert.equal(parseProfile({ ...base, title: '   ' }).ok, false);
  assert.equal(parseProfile({ ...base, title: '字'.repeat(DIRECTORY_LIMITS.titleMax + 1) }).ok, false);
  assert.equal(parseProfile({ ...base, title: '字'.repeat(DIRECTORY_LIMITS.titleMax) }).ok, true);
  assert.equal(parseProfile({ ...base, notice: '字'.repeat(DIRECTORY_LIMITS.noticeMax + 1) }).ok, false);
  assert.equal(parseProfile({ ...base, listed: 'yes' }).ok, false);
  const { listed: _l, ...noListed } = base;
  assert.equal(parseProfile(noListed).ok, false);
  const blank = parseProfile({ ...base, notice: '  ', format: null });
  assert.ok(blank.ok && blank.value.notice === null && blank.value.format === null);
});

test('标题、公告里不许有控制字符和改写方向字符（防伪装）', () => {
  assert.equal(parseProfile({ ...base, title: '祷告‮evil' }).ok, false);
  assert.equal(parseProfile({ ...base, notice: 'a\u0007b' }).ok, false);
});

test('★ 谁能在大厅看到：宣教分享永不列；没人在线不列；成员看得到自己的房间；非成员只看「无密码且房主选了显示」', () => {
  const v = (theme: string, listed: boolean, ctx: { online: number; hasPassword: boolean; isMember: boolean }) =>
    listingVisible({ theme: theme as ProfileInput['theme'], listed }, ctx);
  assert.equal(v('mission', true, { online: 5, hasPassword: false, isMember: true }), false);
  assert.equal(v('prayer', true, { online: 0, hasPassword: false, isMember: true }), false);
  assert.equal(v('prayer', true, { online: 3, hasPassword: false, isMember: false }), true);
  assert.equal(v('prayer', false, { online: 3, hasPassword: false, isMember: false }), false);
  assert.equal(v('prayer', true, { online: 3, hasPassword: true, isMember: false }), false);
  assert.equal(v('prayer', false, { online: 3, hasPassword: true, isMember: true }), true);
});

test('登记：更新保留开始时间；满了不收新房间，已登记的照常更新', () => {
  let now = 1000;
  const d = new LiveDirectory(() => now);
  const first = d.put('r1', input())!;
  now = 2000;
  const again = d.put('r1', input({ title: '改个标题' }))!;
  assert.equal(again.startedAt, first.startedAt);
  assert.equal(again.updatedAt, 2000);
  assert.equal(d.get('r1')!.title, '改个标题');
  for (let i = 2; i <= DIRECTORY_LIMITS.maxRooms; i++) assert.ok(d.put(`r${i}`, input()));
  assert.equal(d.put('overflow', input()), null);
  assert.ok(d.put('r1', input({ title: '仍能更新' })));
});

test('全部人离开满 10 分钟注销；有人在线就续期；查不到在线人数的这一轮不动', async () => {
  let now = 0;
  const d = new LiveDirectory(() => now);
  d.put('a', input()); d.put('b', input()); d.put('c', input());
  const online: Record<string, number | null> = { a: 0, b: 2, c: null };
  now = DIRECTORY_LIMITS.idleGcMs - 1;
  await d.sweepAll(async id => online[id]!);
  assert.equal(d.size, 3);
  now = DIRECTORY_LIMITS.idleGcMs;
  await d.sweepAll(async id => online[id]!);
  assert.equal(d.get('a'), undefined);
  assert.ok(d.get('b'));
  assert.ok(d.get('c'));
});
