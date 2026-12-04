import React from 'react';
import { ChevronLeft } from 'lucide-react';
import Dialog from '../../ui/Dialog';
import { BIBLE_STRUCTURE } from '../constants';

export type BibleBook = { name: string; chapters: number };

interface Props {
  /** 选择器停在哪一屏由外面记着：再次打开时回到上次那一屏。 */
  step: 'books' | 'chapters';
  onStep: (step: 'books' | 'chapters') => void;
  tab: 'OT' | 'NT';
  onTab: (tab: 'OT' | 'NT') => void;
  book: BibleBook | null;
  onBook: (book: BibleBook) => void;
  onSelect: (book: string, chapter: number) => void;
  onClose: () => void;
}

const BibleSelectorModal: React.FC<Props> = ({ step, onStep, tab, onTab, book, onBook, onSelect, onClose }) => (
  <Dialog
    title={step === 'books' ? '选择经卷' : `选择章节: ${book?.name ?? ''}`}
    onClose={onClose}
    placement="sheet"
    tone="dark"
    leading={step === 'chapters' ? (
      <button type="button" onClick={() => onStep('books')} aria-label="返回经卷列表" className="w-11 h-11 -ml-1 flex items-center justify-center text-slate-300">
        <ChevronLeft size={24} aria-hidden="true" />
      </button>
    ) : undefined}
  >
    {step === 'books' ? (
      <>
        <div className="flex bg-white/5 p-1 rounded-xl mb-3">
          {(['OT', 'NT'] as const).map(key => (
            <button
              key={key}
              type="button"
              aria-pressed={tab === key}
              onClick={() => onTab(key)}
              className={`flex-1 h-11 text-sm font-bold rounded-lg ${tab === key ? 'bg-blue-700 text-white' : 'text-slate-300'}`}
            >
              {key === 'OT' ? '旧约' : '新约'}
            </button>
          ))}
        </div>
        <div className="grid grid-cols-3 gap-2">
          {BIBLE_STRUCTURE[tab].map(b => (
            <button
              key={b.name}
              type="button"
              onClick={() => { onBook(b); onStep('chapters'); }}
              className="min-h-[44px] px-1 rounded-xl bg-white/5 border border-white/10 text-sm"
            >
              {b.name}
            </button>
          ))}
        </div>
      </>
    ) : (
      <div className="grid grid-cols-5 gap-2">
        {Array.from({ length: book?.chapters ?? 0 }, (_, i) => i + 1).map(n => (
          <button
            key={n}
            type="button"
            onClick={() => onSelect(book!.name, n)}
            className="aspect-square rounded-xl bg-white/5 border border-white/10 text-sm font-bold"
          >
            {n}
          </button>
        ))}
      </div>
    )}
  </Dialog>
);

export default BibleSelectorModal;
