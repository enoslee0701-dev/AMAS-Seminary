// @vitest-environment node
import { describe, it, expect } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import { FONT_SIZES } from '../../styles/theme.mjs';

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
  'components/VoiceRoom/modals/PasswordSettingsModal.tsx',
  'components/community/CreateGroupModal.tsx', // U-06 从 CommunityView.tsx 原样搬出（群聊，开发时才出现）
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

  it('字号只用规范里的 6 种', () => {
    const ok = new Set(FONT_SIZES.map(String));
    const okClass = new Set(['xs', 'sm', 'base', 'lg', '2xl', '3xl']); // 12 14 16 18 24 30
    const bad: string[] = [];
    const sources = [...files(path.join(ROOT, 'components')), path.join(ROOT, 'App.tsx')];
    const tsFiles = (dir: string): string[] => fs.readdirSync(dir, { withFileTypes: true }).flatMap(e =>
      e.isDirectory() ? tsFiles(path.join(dir, e.name)) : /\.ts$/.test(e.name) ? [path.join(dir, e.name)] : []);
    sources.push(...tsFiles(path.join(ROOT, 'components')));
    for (const f of sources) {
      fs.readFileSync(f, 'utf8').split('\n').forEach((line, i) => {
        const code = line.replace(/\/\/.*$/, '').replace(/^\s*\*.*$/, '');
        const at = `${path.relative(ROOT, f)}:${i + 1}`;
        for (const m of code.matchAll(/(?<![\w-])text-\[([0-9.]+)px\]/g)) if (!ok.has(m[1])) bad.push(`${at}  text-[${m[1]}px]`);
        for (const m of code.matchAll(/(?<![\w-])text-(xs|sm|base|lg|xl|[2-9]xl)(?![\w-])/g)) if (!okClass.has(m[1])) bad.push(`${at}  text-${m[1]}`);
        for (const m of code.matchAll(/fontSize:\s*['"`]?([0-9.]+)(px)?['"`]?(?![0-9.]|\s*[*+\-/])/g)) if (!ok.has(m[1])) bad.push(`${at}  fontSize ${m[1]}`);
        if (/fontSize:\s*['"`]clamp\(/.test(code)) bad.push(`${at}  clamp()`);
      });
    }
    expect(bad).toEqual([]);
  });

  it('同一件事全 App 一个说法', () => {
    // 不用的说法 → 统一用的说法
    const WORDING: Record<string, string> = { '退出神学院平台': '退出登录' };
    const bad: string[] = [];
    for (const f of [...files(path.join(ROOT, 'components')), path.join(ROOT, 'App.tsx')]) {
      fs.readFileSync(f, 'utf8').split('\n').forEach((line, i) => {
        for (const [no, yes] of Object.entries(WORDING)) {
          if (line.includes(no)) bad.push(`${path.relative(ROOT, f)}:${i + 1}  「${no}」应为「${yes}」`);
        }
      });
    }
    expect(bad).toEqual([]);
  });

  it('圆角只用规范里的几种：4 / 8 / 12 / 16 / 24、胶囊、圆', () => {
    const ok = new Set(['0', '4', '8', '12', '16', '24', '99', '999', '9999']);
    const bad: string[] = [];
    for (const f of [...files(path.join(ROOT, 'components')), path.join(ROOT, 'App.tsx')]) {
      fs.readFileSync(f, 'utf8').split('\n').forEach((line, i) => {
        const code = line.replace(/\/\/.*$/, '').replace(/^\s*\*.*$/, '');
        const at = `${path.relative(ROOT, f)}:${i + 1}`;
        // 方括号写法只要数值在上面几档里也算（rounded-[1.5rem] 就是 24px；界面流程脚本靠这个类名找会话行）
        const px = (v: string) => (v.endsWith('rem') ? String(parseFloat(v) * 16) : v.replace(/px$/, ''));
        for (const m of code.matchAll(/(?<![\w-])rounded(?:-(?:t|b|l|r|tl|tr|bl|br))?-(md|sm|\[([^\]]+)\])(?![\w-])/g)) {
          if (m[2] && ok.has(px(m[2]))) continue;
          bad.push(`${at}  ${m[0]}`);
        }
        for (const m of code.matchAll(/border(?:TopLeft|TopRight|BottomLeft|BottomRight)?Radius:\s*([0-9.]+)(?![0-9.%a-z])(?!\s*[*+\-/])/g)) if (!ok.has(m[1])) bad.push(`${at}  radius ${m[1]}`);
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
