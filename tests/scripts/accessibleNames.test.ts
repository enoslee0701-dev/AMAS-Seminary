// @vitest-environment node
import { describe, it, expect } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import ts from 'typescript';

/**
 * 无障碍底线，对全部组件源码检查（docs/design/design-standard.md）。
 *
 *   图标按钮要有名称   读屏才念得出它是干什么的
 *   能点的要是按钮     <div onClick> 键盘到不了，读屏也不知道能点
 *   字号不小于 12px
 */
const ROOT = path.resolve(__dirname, '../..');
const files = (dir: string): string[] => fs.readdirSync(dir, { withFileTypes: true }).flatMap(e =>
  e.isDirectory() ? files(path.join(dir, e.name)) : e.name.endsWith('.tsx') ? [path.join(dir, e.name)] : []);
const all = [...files(path.join(ROOT, 'components')), path.join(ROOT, 'App.tsx')];

type Opening = ts.JsxOpeningElement | ts.JsxSelfClosingElement;
const attr = (o: Opening, name: string) => o.attributes.properties.find(
  (p): p is ts.JsxAttribute => ts.isJsxAttribute(p) && p.name.getText() === name);
const hasSpread = (o: Opening) => o.attributes.properties.some(ts.isJsxSpreadAttribute);

/** 这一段里有没有能被念出来的内容。表达式（{label}）算有，纯图标不算。 */
function speaks(n: ts.Node): boolean {
  if (ts.isJsxText(n)) return /[\p{L}\p{N}]/u.test(n.text);
  if (ts.isJsxExpression(n)) {
    if (!n.expression) return false;
    const inner = (e: ts.Expression): boolean => {
      if (ts.isParenthesizedExpression(e)) return inner(e.expression);
      if (ts.isConditionalExpression(e)) return inner(e.whenTrue) || inner(e.whenFalse);
      if (ts.isBinaryExpression(e) && e.operatorToken.kind === ts.SyntaxKind.AmpersandAmpersandToken) return inner(e.right);
      if (ts.isJsxElement(e) || ts.isJsxSelfClosingElement(e) || ts.isJsxFragment(e)) return speaks(e);
      if (e.kind === ts.SyntaxKind.NullKeyword) return false;
      return true;
    };
    return inner(n.expression);
  }
  if (ts.isJsxSelfClosingElement(n)) {
    const alt = attr(n, 'alt')?.initializer;
    return n.tagName.getText() === 'img' && Boolean(alt) && alt!.getText() !== '""';
  }
  if (ts.isJsxElement(n) || ts.isJsxFragment(n)) return n.children.some(speaks);
  return false;
}

/** 只负责拦住冒泡，或点遮罩关闭弹窗：不是给人点的控件。 */
const notAControl = (o: Opening): boolean => {
  const cls = attr(o, 'className')?.getText() ?? '';
  const handler = attr(o, 'onClick')!.getText();
  return /inset-0/.test(cls) || /^onClick=\{\(?e\)?\s*=>\s*(\{\s*)?e\.stopPropagation\(\);?\s*\}?\}$/.test(handler)
    || attr(o, 'aria-hidden') !== undefined;
};

const nameless: string[] = []; const fakeButtons: string[] = [];
for (const file of all) {
  const src = ts.createSourceFile(file, fs.readFileSync(file, 'utf8'), ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
  const where = (n: ts.Node) => `${path.relative(ROOT, file)}:${src.getLineAndCharacterOfPosition(n.getStart()).line + 1}`;
  const visit = (n: ts.Node): void => {
    if (ts.isJsxElement(n) || ts.isJsxSelfClosingElement(n)) {
      const o: Opening = ts.isJsxElement(n) ? n.openingElement : n;
      const tag = o.tagName.getText();
      const isButton = tag === 'button' || /^"button"$/.test(attr(o, 'role')?.initializer?.getText() ?? '');
      if (isButton && !attr(o, 'aria-label') && !attr(o, 'aria-labelledby') && !attr(o, 'title') && !hasSpread(o)
        && !(ts.isJsxElement(n) && n.children.some(speaks))) nameless.push(where(n));
      if (/^(div|span|img|li|p|section|article|tr)$/.test(tag) && attr(o, 'onClick') && !attr(o, 'role') && !hasSpread(o) && !notAControl(o)) {
        fakeButtons.push(where(n));
      }
    }
    ts.forEachChild(n, visit);
  };
  visit(src);
}

describe('无障碍底线', () => {
  it('★ 图标按钮都有名称', () => { expect(nameless).toEqual([]); });
  it('★ 能点的都是按钮', () => { expect(fakeButtons).toEqual([]); });
  it('★ 没有小于 12px 的字', () => {
    const hits = all.flatMap(f => fs.readFileSync(f, 'utf8').split('\n').flatMap((line, i) =>
      /text-\[(?:\d|1[01])(?:\.\d+)?px\]|fontSize: ?['"]?(?:\d|1[01])(?:\.\d+)?(?:px)?['"]?\s*[,}]/.test(line) ? [`${path.relative(ROOT, f)}:${i + 1}`] : []));
    expect(hits).toEqual([]);
  });
  it('★ 允许双指放大，页面语言是中文', () => {
    const html = fs.readFileSync(path.join(ROOT, 'index.html'), 'utf8');
    expect(html).not.toMatch(/user-scalable=no|maximum-scale/);
    expect(html).toContain('lang="zh-CN"');
  });
});
