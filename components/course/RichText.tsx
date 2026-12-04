import React from 'react';

/** 行内：**加粗** 与 [文字](https://…)。 */
const inline = (text: string): React.ReactNode[] =>
  text.split(/(\*\*[^*]+\*\*|\[[^\]]+\]\(https:\/\/[^)\s]+\))/g).map((part, i) => {
    const bold = /^\*\*(.+)\*\*$/.exec(part);
    if (bold) return <strong key={i} className="font-bold text-slate-900">{bold[1]}</strong>;
    const link = /^\[(.+)\]\((.+)\)$/.exec(part);
    if (link) return <a key={i} href={link[2]} target="_blank" rel="noreferrer" className="text-blue-700 underline">{link[1]}</a>;
    return part;
  });

/**
 * 课文正文。只认内容同工用得到的几种写法（见 content/courses/README.md），
 * 其余一律按普通文字显示，不执行任何 HTML。
 */
const RichText: React.FC<{ source: string }> = ({ source }) => (
  <div className="space-y-4 text-base leading-8 text-slate-700">
    {source.split(/\n\s*\n/).map((block, i) => {
      const lines = block.split('\n').map(l => l.trim()).filter(Boolean);
      if (!lines.length) return null;
      const image = /^!\[([^\]]*)\]\((\/[^)\s]+|https:\/\/[^)\s]+)\)$/.exec(lines[0]);
      if (image) return <img key={i} src={image[2]} alt={image[1]} className="w-full rounded-xl" />;
      if (/^#{2,3}\s/.test(lines[0])) {
        const rest = lines.slice(1);
        return (
          <React.Fragment key={i}>
            <h3 className="pt-2 text-lg font-bold text-slate-900">{inline(lines[0].replace(/^#{2,3}\s+/, ''))}</h3>
            {rest.length > 0 && <p>{inline(rest.join(''))}</p>}
          </React.Fragment>
        );
      }
      if (lines.every(l => l.startsWith('>'))) {
        return (
          <blockquote key={i} className="rounded-r-xl border-l-4 border-amber-400 bg-amber-50 px-4 py-3 text-slate-800">
            {lines.map((l, j) => <p key={j}>{inline(l.replace(/^>\s?/, ''))}</p>)}
          </blockquote>
        );
      }
      if (lines.every(l => /^[-*]\s/.test(l))) {
        return <ul key={i} className="list-disc space-y-1 pl-6">{lines.map((l, j) => <li key={j}>{inline(l.replace(/^[-*]\s+/, ''))}</li>)}</ul>;
      }
      if (lines.every(l => /^\d+[.、]\s*/.test(l))) {
        return <ol key={i} className="list-decimal space-y-1 pl-6">{lines.map((l, j) => <li key={j}>{inline(l.replace(/^\d+[.、]\s*/, ''))}</li>)}</ol>;
      }
      return <p key={i}>{inline(lines.join(''))}</p>;
    })}
  </div>
);

export default RichText;
