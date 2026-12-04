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

const kindOf = (line: string): string =>
  /^!\[[^\]]*\]\((\/[^)\s]+|https:\/\/[^)\s]+)\)$/.test(line) ? 'image'
  : /^#{2,3}\s/.test(line) ? 'heading'
  : line.startsWith('>') ? 'quote'
  : /^[-*]\s/.test(line) ? 'ul'
  : /^\d{1,2}(?:、|\.\s)/.test(line) ? 'ol'
  : 'text';

/** 空行分段；不同写法的行挨在一起也分开（标题下面直接写列表，不必空一行）。 */
function toBlocks(source: string): { kind: string; lines: string[] }[] {
  const blocks: { kind: string; lines: string[] }[] = [];
  let open = false;
  for (const raw of source.split('\n')) {
    const line = raw.trim();
    if (!line) { open = false; continue; }
    const kind = kindOf(line);
    const last = blocks[blocks.length - 1];
    if (open && last.kind === kind && kind !== 'heading' && kind !== 'image') last.lines.push(line);
    else blocks.push({ kind, lines: [line] });
    open = true;
  }
  return blocks;
}

/**
 * 课文正文。只认内容同工用得到的几种写法（见 content/courses/README.md），
 * 其余一律按普通文字显示，不执行任何 HTML。
 */
const RichText: React.FC<{ source: string }> = ({ source }) => (
  <div className="space-y-4 text-base leading-8 text-slate-700">
    {toBlocks(source).map(({ kind, lines }, i) => {
      switch (kind) {
        case 'image': {
          const m = /^!\[([^\]]*)\]\((.+)\)$/.exec(lines[0])!;
          return <img key={i} src={m[2]} alt={m[1]} className="w-full rounded-xl" />;
        }
        case 'heading':
          return <h3 key={i} className="pt-2 text-lg font-bold text-slate-900">{inline(lines[0].replace(/^#{2,3}\s+/, ''))}</h3>;
        case 'quote':
          return (
            <blockquote key={i} className="rounded-r-xl border-l-4 border-amber-400 bg-amber-50 px-4 py-3 text-slate-800">
              {lines.map((l, j) => <p key={j}>{inline(l.replace(/^>\s?/, ''))}</p>)}
            </blockquote>
          );
        case 'ul':
          return <ul key={i} className="list-disc space-y-1 pl-6">{lines.map((l, j) => <li key={j}>{inline(l.replace(/^[-*]\s+/, ''))}</li>)}</ul>;
        case 'ol':
          return <ol key={i} className="list-decimal space-y-1 pl-6">{lines.map((l, j) => <li key={j}>{inline(l.replace(/^\d+[.、]\s*/, ''))}</li>)}</ol>;
        default:
          return <p key={i}>{inline(lines.join(''))}</p>;
      }
    })}
  </div>
);

export default RichText;
