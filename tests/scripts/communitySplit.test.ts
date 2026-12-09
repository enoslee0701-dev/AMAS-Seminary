// @vitest-environment node
/**
 * U-06 校友圈按页面拆开：四个分页各一个文件，校友圈页只管状态与切换。
 * 原来 CommunityView.tsx 一个文件 1,464 行，改一个分页要在整页里找。
 */
import { describe, expect, it } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';

const ROOT = path.resolve(__dirname, '../..');
const read = (p: string) => fs.readFileSync(path.join(ROOT, p), 'utf8');

describe('校友圈按页面拆开', () => {
  it('房间、动态、代祷、通讯录各一个文件，由校友圈页引用', () => {
    const view = read('components/CommunityView.tsx');
    for (const tab of ['RoomsTab', 'FeedTab', 'PrayerTab', 'DirectoryTab']) {
      expect(fs.existsSync(path.join(ROOT, `components/community/${tab}.tsx`)), tab).toBe(true);
      expect(view).toContain(`import ${tab} from './community/${tab}'`);
    }
  });

  it('校友圈页本身不超过 1,100 行', () => {
    expect(read('components/CommunityView.tsx').split('\n').length).toBeLessThanOrEqual(1100);
  });
});
