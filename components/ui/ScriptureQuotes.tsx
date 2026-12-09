import React, { useEffect, useState } from 'react';
import { findScriptureRefs, quoteScripture } from '../../services/scriptureRefs';

/** 一段文字提到了哪些经文，就在下面列出和合本原文；查不到的出处也照实说。 */
const ScriptureQuotes: React.FC<{ text: string }> = ({ text }) => {
  const [quotes, setQuotes] = useState<{ label: string; verse: string | null }[]>([]);

  useEffect(() => {
    let cancelled = false;
    void Promise.all(findScriptureRefs(text).map(async r => ({ label: r.label, verse: await quoteScripture(r) })))
      .then(list => { if (!cancelled) setQuotes(list); })
      .catch(() => { if (!cancelled) setQuotes([]); });
    return () => { cancelled = true; };
  }, [text]);

  if (!quotes.length) return null;
  return (
    <section aria-label="提到的经文" className="mt-4 border-t border-slate-200 pt-3">
      <h4 className="text-[14px] font-bold text-slate-700">提到的经文（和合本）</h4>
      <dl>
        {quotes.map(q => (
          <div key={q.label} className="mt-2">
            <dt className="text-[14px] font-bold text-amber-800">{q.label}</dt>
            <dd className="text-sm leading-6 text-slate-800">{q.verse ?? '圣经里没有查到这一处，出处可能有误。'}</dd>
          </div>
        ))}
      </dl>
    </section>
  );
};

export default ScriptureQuotes;
