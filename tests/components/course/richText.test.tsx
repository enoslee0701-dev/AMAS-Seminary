import { describe, it, expect } from 'vitest';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import RichText from '../../../components/course/RichText';

const html = (source: string) => renderToStaticMarkup(<RichText source={source} />);

describe('正文排版', () => {
  it('标题、段落后面不空行直接写列表或经文，也照样分开', () => {
    const out = html('## 小标题\n- 第一点\n- 第二点\n接着一段。\n> 经文');
    expect(out).toContain('小标题</h3>');
    expect(out.match(/<li>/g)).toHaveLength(2);
    expect(out).toContain('<p>接着一段。</p>');
    expect(out).toContain('<blockquote');
  });
  it('同一段里换行不会断成两段', () => {
    expect(html('第一行\n第二行').match(/<p>/g)).toHaveLength(1);
  });
});
