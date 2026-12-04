// 课程内容文件（content/courses/<课程编号>.md）的解析器。
// 格式说明写给内容同工看：content/courses/README.md。

export interface QuizQuestion {
  question: string;
  options: string[];
  correct: number;
  explanation: string;
}

export interface Lesson {
  /** 第几节，从 1 开始。 */
  no: number;
  title: string;
  minutes?: number;
  video?: string;
  audio?: string;
  body: string;
  quiz: QuizQuestion[];
}

export interface CourseContent {
  intro: string;
  audience: string;
  objectives: string[];
  lessons: Lesson[];
}

export interface ContentIssue { line: number; message: string }

/** 有正文、音频或视频，才算「能学」。只有标题的课节显示「筹备中」。 */
export const isLessonReady = (l: Lesson): boolean => Boolean(l.body || l.audio || l.video);

const KEY = /^(简介|适用人群|目标|时长|视频|音频)\s*[:：]\s*(.*)$/;
const isMediaUrl = (u: string) => /^https:\/\/\S+$/.test(u) || /^\/(?!\/)\S+$/.test(u);

export function parseCourseContent(source: string): { content: CourseContent; issues: ContentIssue[] } {
  const lines = source.replace(/\r\n?/g, '\n').split('\n');
  const issues: ContentIssue[] = [];
  const content: CourseContent = { intro: '', audience: '', objectives: [], lessons: [] };
  const warn = (i: number, message: string) => issues.push({ line: i + 1, message });

  let lesson: Lesson | null = null;
  let body: string[] = [];
  let inQuiz = false;
  let inObjectives = false;
  let atLessonTop = false;
  let question: (QuizQuestion & { line: number }) | null = null;

  const closeQuestion = () => {
    if (!question || !lesson) { question = null; return; }
    const { line, ...q } = question;
    if (q.options.length < 2) warn(line, `「${q.question}」至少要有两个选项`);
    else if (q.correct < 0) warn(line, `「${q.question}」没有标出正确答案（正确的选项用 + 开头）`);
    else lesson.quiz.push(q);
    question = null;
  };
  const closeLesson = () => {
    closeQuestion();
    if (lesson) { lesson.body = body.join('\n').trim(); content.lessons.push(lesson); }
    body = []; inQuiz = false;
  };

  lines.forEach((raw, i) => {
    const line = raw.trim();
    const heading = /^#\s+(.+)$/.exec(raw);
    if (heading) {
      closeLesson();
      lesson = { no: content.lessons.length + 1, title: heading[1].trim(), body: '', quiz: [] };
      atLessonTop = true; inObjectives = false;
      return;
    }

    if (!lesson) {
      if (!line || line === '---') return;
      const m = KEY.exec(line);
      if (m) {
        inObjectives = m[1] === '目标';
        if (m[1] === '简介') content.intro = m[2];
        else if (m[1] === '适用人群') content.audience = m[2];
        else if (m[1] !== '目标') warn(i, `「${m[1]}」要写在某一节课的标题下面`);
        return;
      }
      if (inObjectives && /^[-*]\s+/.test(line)) { content.objectives.push(line.replace(/^[-*]\s+/, '')); return; }
      warn(i, `看不懂这一行：「${line.slice(0, 20)}」。课程信息写在最前面，每一节课用「# 标题」开头`);
      return;
    }

    if (atLessonTop) {
      if (!line) return;
      const m = KEY.exec(line);
      if (m && m[1] === '时长') {
        const n = parseInt(m[2], 10);
        if (Number.isFinite(n) && n > 0) lesson.minutes = n; else warn(i, '时长要写分钟数，例如「时长：12」');
        return;
      }
      if (m && (m[1] === '视频' || m[1] === '音频')) {
        if (!isMediaUrl(m[2])) warn(i, `${m[1]}地址要以 https:// 或 / 开头`);
        else if (m[1] === '视频') lesson.video = m[2]; else lesson.audio = m[2];
        return;
      }
      atLessonTop = false;
    }

    if (/^##\s*测验\s*$/.test(line)) { inQuiz = true; return; }
    if (!inQuiz) { body.push(raw); return; }
    if (!line) return;
    const mark = line[0]; const text = line.slice(1).trim();
    if (mark === '?' || mark === '？') { closeQuestion(); question = { question: text, options: [], correct: -1, explanation: '', line: i }; return; }
    if (!question) { warn(i, '测验里要先写题目（用 ? 开头）'); return; }
    if (mark === '+') {
      if (question.correct >= 0) warn(i, `「${question.question}」标了不止一个正确答案`);
      question.correct = question.options.length; question.options.push(text);
    } else if (mark === '-') question.options.push(text);
    else if (mark === '=') question.explanation = text;
    else warn(i, `测验里看不懂这一行：「${line.slice(0, 20)}」`);
  });
  closeLesson();
  return { content, issues };
}
