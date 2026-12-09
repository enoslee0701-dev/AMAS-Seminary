import React, { useRef, useState } from 'react';
import Dialog from '../ui/Dialog';
import LessonMedia from '../course/LessonMedia';
import RichText from '../course/RichText';
import { getCourseRecord, updateCourseRecord } from '../../services/lessonRecord';
import type { AppBook } from '../../services/libraryContent';

const recordKey = (bookId: string) => `book:${bookId}`;
/** 上次读到第几章；没读过是 0。 */
export const lastChapter = (bookId: string): number => getCourseRecord(recordKey(bookId)).lastLesson ?? 0;

/** 读一本书：选章、翻章、音视频，下次从上次那一章接着读。 */
const BookReader: React.FC<{ book: AppBook; onClose: () => void }> = ({ book, onClose }) => {
  const last = book.chapters.findIndex(c => c.no === lastChapter(book.id));
  const [at, setAt] = useState(Math.max(0, last));
  const top = useRef<HTMLDivElement>(null);
  const chapter = book.chapters[at];

  const go = (index: number) => {
    setAt(index);
    updateCourseRecord(recordKey(book.id), r => ({ ...r, lastLesson: book.chapters[index].no }));
    top.current?.scrollIntoView?.({ block: 'start' });
  };
  React.useEffect(() => {
    updateCourseRecord(recordKey(book.id), r => ({ ...r, lastLesson: chapter.no }));
  }, []);

  const step = 'min-h-[48px] flex-1 rounded-xl text-base font-bold disabled:bg-slate-100 disabled:text-slate-500';
  return (
    <Dialog
      title={book.title}
      placement="full"
      onClose={onClose}
      footer={book.chapters.length > 1 && (
        <div className="flex gap-3">
          <button type="button" disabled={at === 0} onClick={() => go(at - 1)} className={`${step} border border-slate-300 text-slate-800`}>上一章</button>
          <button type="button" disabled={at === book.chapters.length - 1} onClick={() => go(at + 1)} className={`${step} bg-navy-900 text-white`}>下一章</button>
        </div>
      )}
    >
      <div ref={top} />
      {book.chapters.length > 1 && (
        <select
          aria-label="选择章节"
          value={at}
          onChange={e => go(Number(e.target.value))}
          className="mb-5 min-h-[48px] w-full rounded-xl border border-slate-300 bg-white px-4 text-base text-slate-900"
        >
          {book.chapters.map((c, i) => <option key={c.no} value={i}>{c.title}</option>)}
        </select>
      )}
      <h2 className="mb-4 text-xl font-bold text-slate-900">{chapter.title}</h2>
      {(chapter.video || chapter.audio) && <LessonMedia key={chapter.no} courseId={recordKey(book.id)} lesson={chapter} />}
      {chapter.body && <RichText source={chapter.body} />}
    </Dialog>
  );
};

export default BookReader;
