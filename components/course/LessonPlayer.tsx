import React, { useEffect, useRef, useState } from 'react';
import { ChevronLeft } from 'lucide-react';
import type { Lesson } from '../../services/courseContent';
import { getCourseRecord, updateCourseRecord } from '../../services/lessonRecord';
import LessonMedia from './LessonMedia';
import RichText from './RichText';
import LessonQuiz from './LessonQuiz';

interface Props {
  courseId: string;
  courseTitle: string;
  lesson: Lesson;
  isDone: boolean;
  /** 还有下一节能学的课，按钮就写「进入下一节」。 */
  hasNext: boolean;
  onComplete: () => void;
  onNext: () => void;
  onClose: () => void;
}

/** 学一节课：音视频、课文、测验，学完记一次进度。 */
const LessonPlayer: React.FC<Props> = ({ courseId, courseTitle, lesson, isDone, hasNext, onComplete, onNext, onClose }) => {
  const [quizDone, setQuizDone] = useState(() => Boolean(getCourseRecord(courseId).quiz?.[lesson.no]));
  const scroller = useRef<HTMLDivElement>(null);

  useEffect(() => {
    updateCourseRecord(courseId, r => ({ ...r, lastLesson: lesson.no }));
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose(); };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [courseId, lesson.no]);

  const needsQuiz = lesson.quiz.length > 0 && !quizDone && !isDone;
  const finish = () => {
    if (!isDone) onComplete();
    if (hasNext) onNext(); else onClose();
  };

  return (
    <div role="dialog" aria-modal="true" aria-label={`第 ${lesson.no} 节 ${lesson.title}`}
      className="fixed inset-0 z-[70] mx-auto flex max-w-md flex-col bg-white">
      <header className="flex items-center border-b border-slate-200 px-2" style={{ paddingTop: 'var(--safe-top)', minHeight: 'calc(var(--safe-top) + 56px)' }}>
        <button type="button" onClick={onClose} aria-label="返回课程" className="flex h-11 w-11 items-center justify-center text-slate-700">
          <ChevronLeft size={24} />
        </button>
        <div className="min-w-0 flex-1 px-1">
          <p className="truncate text-xs text-slate-600">{courseTitle} · 第 {lesson.no} 节</p>
          <h2 className="truncate text-base font-bold text-slate-900">{lesson.title}</h2>
        </div>
      </header>

      <div ref={scroller} className="flex-1 overflow-y-auto px-5 py-6">
        {(lesson.video || lesson.audio) && <LessonMedia courseId={courseId} lesson={lesson} />}
        {lesson.body && <RichText source={lesson.body} />}
        {lesson.quiz.length > 0 && (
          <LessonQuiz questions={lesson.quiz} onSubmit={right => {
            updateCourseRecord(courseId, r => ({ ...r, quiz: { ...r.quiz, [lesson.no]: { right, total: lesson.quiz.length } } }));
            setQuizDone(true);
          }} />
        )}
      </div>

      <footer className="border-t border-slate-200 px-5 pt-3" style={{ paddingBottom: 'calc(env(safe-area-inset-bottom, 0px) + 12px)' }}>
        {needsQuiz && <p className="mb-2 text-center text-sm text-slate-600">做完课后测验，就可以完成这一节</p>}
        <button type="button" onClick={finish} disabled={needsQuiz}
          className="min-h-[48px] w-full rounded-xl bg-navy-900 text-base font-bold text-white disabled:bg-slate-300 disabled:text-slate-700">
          {isDone ? (hasNext ? '进入下一节' : '返回课程') : (hasNext ? '学完了，进入下一节' : '学完了')}
        </button>
      </footer>
    </div>
  );
};

export default LessonPlayer;
