import React, { useState } from 'react';
import type { QuizQuestion } from '../../services/courseContent';

interface Props {
  questions: QuizQuestion[];
  onSubmit: (right: number) => void;
}

/** 课后测验：全部答完才能提交，提交后逐题给出对错与解析，可以重做。 */
const LessonQuiz: React.FC<Props> = ({ questions, onSubmit }) => {
  const [picks, setPicks] = useState<(number | null)[]>(() => questions.map(() => null));
  const [submitted, setSubmitted] = useState(false);
  const right = questions.filter((q, i) => picks[i] === q.correct).length;
  const left = picks.filter(p => p === null).length;

  return (
    <section aria-label="课后测验" className="mt-10 border-t border-slate-200 pt-6">
      <h3 className="mb-4 text-lg font-bold text-slate-900">课后测验</h3>
      {questions.map((q, i) => (
        <fieldset key={i} className="mb-6">
          <legend className="mb-3 text-base font-bold leading-7 text-slate-800">{i + 1}. {q.question}</legend>
          <div className="space-y-2">
            {q.options.map((option, j) => {
              const picked = picks[i] === j;
              const tone = submitted && j === q.correct ? 'border-emerald-600 bg-emerald-50 text-emerald-900'
                : submitted && picked ? 'border-rose-600 bg-rose-50 text-rose-900'
                  : picked ? 'border-navy-700 bg-blue-50 text-navy-900' : 'border-slate-200 bg-white text-slate-700';
              return (
                <label key={j} className={`flex min-h-[44px] items-center rounded-xl border-2 px-4 py-2 text-base ${tone}`}>
                  <input
                    type="radio" name={`quiz-${i}`} className="mr-3 h-5 w-5 shrink-0" checked={picked} disabled={submitted}
                    onChange={() => setPicks(picks.map((p, k) => (k === i ? j : p)))}
                  />
                  <span className="flex-1">{option}</span>
                  {submitted && j === q.correct && <span className="ml-2 shrink-0 text-sm font-bold">正确答案</span>}
                </label>
              );
            })}
          </div>
          {submitted && q.explanation && <p className="mt-2 text-sm leading-6 text-slate-600">{q.explanation}</p>}
        </fieldset>
      ))}
      {submitted ? (
        <div role="status" className="flex items-center justify-between rounded-xl bg-slate-100 px-4 py-3">
          <span className="text-base font-bold text-slate-800">答对 {right} / {questions.length} 题</span>
          <button type="button" onClick={() => { setPicks(questions.map(() => null)); setSubmitted(false); }}
            className="min-h-[44px] px-3 text-sm font-bold text-navy-700">再做一次</button>
        </div>
      ) : (
        <button type="button" disabled={left > 0} onClick={() => { setSubmitted(true); onSubmit(right); }}
          className="min-h-[44px] w-full rounded-xl bg-navy-900 text-base font-bold text-white disabled:bg-slate-300 disabled:text-slate-700">
          {left > 0 ? `还有 ${left} 题没答` : '提交答案'}
        </button>
      )}
    </section>
  );
};

export default LessonQuiz;
