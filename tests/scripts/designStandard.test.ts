// @vitest-environment node
import { describe, it, expect } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';

/**
 * 弹窗只有一套外壳（docs/design/design-standard.md）。
 *
 * 各写各的弹窗，就会一个按 Esc 关得掉、一个关不掉；一个被底部标签栏盖住、
 * 一个没盖住。新的弹窗用 components/ui/Dialog。
 */
const ROOT = path.resolve(__dirname, '../..');
const files = (dir: string): string[] => fs.readdirSync(dir, { withFileTypes: true }).flatMap(e =>
  e.isDirectory() ? files(path.join(dir, e.name)) : e.name.endsWith('.tsx') ? [path.join(dir, e.name)] : []);

/** 还留着自己遮罩的：都接了 useDialogBehavior，或只在开发时出现（聊天、群聊）。只许减少。 */
const ALLOWED = [
  'components/ChatView.tsx',
  'components/CommunityView.tsx',
  'components/VoiceRoom/modals/PasswordSettingsModal.tsx',
  'components/community/FriendRequestsModal.tsx',
  'components/community/UnfriendConfirmDialog.tsx',
  'components/ui/Dialog.tsx',
];

describe('设计规范', () => {
  it('没有另写的弹窗遮罩', () => {
    const own = files(path.join(ROOT, 'components'))
      .filter(f => /(fixed inset-0|absolute inset-0 z-\[)[^"`]*bg-(black|slate-900)\/\d/.test(fs.readFileSync(f, 'utf8')))
      .map(f => path.relative(ROOT, f));
    expect(own.filter(f => !ALLOWED.includes(f))).toEqual([]);
  });

  /**
   * 颜色只从 styles/theme.mjs 的调色板取（U-03）。写死的颜色值在深色模式下不会变，
   * 白底黑字的卡片就会突兀地亮在深色页面上。
   * 允许：半透明的纯黑 / 纯白（阴影与照片上的蒙层，深浅色下都一样）。
   */
  it('页面里不写死颜色值', () => {
    const sources = [...files(path.join(ROOT, 'components')), path.join(ROOT, 'App.tsx')];
    const tsFiles = (dir: string): string[] => fs.readdirSync(dir, { withFileTypes: true }).flatMap(e =>
      e.isDirectory() ? tsFiles(path.join(dir, e.name)) : /\.ts$/.test(e.name) ? [path.join(dir, e.name)] : []);
    sources.push(...tsFiles(path.join(ROOT, 'components')), path.join(ROOT, 'styles/app.css'));
    const bad: string[] = [];
    for (const f of sources) {
      fs.readFileSync(f, 'utf8').split('\n').forEach((line, i) => {
        const code = line.replace(/\/\/.*$/, '').replace(/^\s*\*.*$/, '');
        const hex = code.match(/#[0-9A-Fa-f]{6}\b|#[0-9A-Fa-f]{3}\b(?![0-9A-Fa-f])/);
        const rgb = [...code.matchAll(/rgba?\(\s*(\d+)\s*,\s*(\d+)\s*,\s*(\d+)/g)]
          .find(m => !(m[1] === m[2] && m[2] === m[3] && (m[1] === '0' || m[1] === '255')));
        if (hex || rgb) bad.push(`${path.relative(ROOT, f)}:${i + 1}  ${(hex || rgb)![0]}`);
      });
    }
    expect(bad).toEqual([]);
  });

  it('渐变填色的文字用深浅色都不变的 --c- 变量（否则深色模式下金字会被压暗）', () => {
    const bad: string[] = [];
    for (const f of [...files(path.join(ROOT, 'components')), path.join(ROOT, 'App.tsx')]) {
      const lines = fs.readFileSync(f, 'utf8').split('\n');
      lines.forEach((line, i) => {
        const near = lines.slice(i, i + 3).join(' ');
        if (/gradient\(/.test(line) && /backgroundClip|bg-clip-text/.test(near) && /var\(--(bg|fg|bd)-/.test(line)) {
          bad.push(`${path.relative(ROOT, f)}:${i + 1}`);
        }
      });
    }
    expect(bad).toEqual([]);
  });

  it('规范里提到的组件都在', () => {
    const doc = fs.readFileSync(path.join(ROOT, 'docs/design/design-standard.md'), 'utf8');
    const paths = [...doc.matchAll(/`((?:components|tests)\/[\w/.]+\.tsx?)`/g)].map(m => m[1]);
    expect(paths.length).toBeGreaterThan(4);
    expect(paths.filter(p => !fs.existsSync(path.join(ROOT, p)))).toEqual([]);
  });
});
