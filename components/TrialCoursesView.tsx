import React from 'react';
import PageHeader from './ui/PageHeader';
import { ChevronLeft, BookOpen, Sparkles } from 'lucide-react';
import { Course, AcademicLevel } from '../types';
import { useImageUrl } from '../services/imageStore';
import { courseThumbnail } from '../services/imageFallback';

interface TrialCoursesViewProps {
  courses: Course[];
  onBack: () => void;
  onCourseClick: (courseId: string) => void;
}

/**
 * 课程试听 —— 免费开放的课程清单（无学位要求的证书课 + 学士基础课）。
 * 从首页快捷入口进入；点课程卡直达课程详情。
 *
 * ## 这一页说的话必须和点进去那一页对得上
 *
 * `CourseDetailView` 早就把假播放器撤了，明写着「这门课还没有可以播放的内容 /
 * 学院把课程视频接进来之前，这里放不了课」（第三十五包 c1f9950；
 * OPEN_ISSUES ③ 课程视频没有播放源，属需要媒体后端与版权的第三类）。
 *
 * 而这一页原来是这么写的：
 *
 * ```
 * 横幅   「点击任意课程即可查看介绍、试听内容并下载讲义」
 * 卡片   缩略图上盖一个 ▶，右侧 CTA 写「试听」
 * ```
 *
 * 三处都在承诺播放，点进去却是「还没有可以播放的内容」——
 * 未实现的能力不得伪装存在，这一页也不例外。
 *
 * 页面名与首页入口名（「课程试听」）保持一致：那是产品命名，不在这里擅自改；
 * 改掉的是页面内**具体而且可证伪**的那几处承诺。
 */

/**
 * 封面：优先 IndexedDB 里那张（`thumbnailImageId`），其次 `thumbnail`，
 * 都没有就用本地生成的那张。
 *
 * 原来只写 `src={course.thumbnail}` —— 图片存进 IndexedDB 时 `thumbnail`
 * 是空串（见 CoursesView 新增课程那段），于是渲染出 `<img src="">`：
 * 一张空图，浏览器还会照着页面地址再请求一次。
 * 同一个仓里 CoursesView 的 ThumbnailTile 早就是这么解的。
 */
const TrialThumb: React.FC<{ course: Course }> = ({ course }) => {
  const idbUrl = useImageUrl(course.thumbnailImageId);
  const src = idbUrl || course.thumbnail || courseThumbnail(course.title, course.category);
  return <img src={src} alt={course.title} className="w-full h-full object-cover" />;
};

const TrialCoursesView: React.FC<TrialCoursesViewProps> = ({ courses, onBack, onCourseClick }) => {
  const trialCourses = courses.filter(c => c.totalLessons > 0 && (!c.level || c.level === AcademicLevel.BTH));

  return (
    <div className="min-h-screen bg-slate-50 pb-24 animate-fade-in relative">
      {/* Header */}
      <PageHeader title="课程试听" onBack={onBack} />

      <div className="p-4 pt-content-safe">
        {/* Intro banner */}
        <div
          className="relative overflow-hidden"
          style={{
            borderRadius: 16,
            background: 'linear-gradient(135deg, rgb(var(--bg-orange-100)) 0%, rgb(var(--bg-gold-50)) 60%, rgb(var(--bg-white)) 100%)',
            border: '1px solid rgb(var(--bd-gold-500) / .25)',
            padding: '16px 16px 14px',
            marginBottom: 16,
          }}
        >
          <div className="flex items-center" style={{ gap: 8, marginBottom: 6 }}>
            <Sparkles size={16} color="rgb(var(--fg-gold-500))" />
            <h3 style={{ margin: 0, fontSize: 15, fontWeight: 800, color: 'rgb(var(--fg-slate-800))' }}>
              免费试听，从这里开始
            </h3>
          </div>
          {/* 只说点进去真拿得到的：课程介绍、课节安排、这门课**如果有**讲义。
              视频那一句跟详情页同一个口径，不在入口处许一个里面兑现不了的诺。 */}
          <p style={{ margin: 0, fontSize: 12, lineHeight: '19px', color: 'rgb(var(--fg-slate-600))' }}>
            以下 {trialCourses.length} 门课程免费开放，无需报名。
            点开可以看课程介绍与课节安排，有讲义的课可以下载；
            学院把课程视频接进来之前，这里还没有可以播放的内容。
          </p>
        </div>

        {/* Trial course list */}
        <div className="space-y-3">
          {trialCourses.map(course => (
            <button
              key={course.id}
              onClick={() => onCourseClick(course.id)}
              className="w-full text-left bg-white active:scale-[0.99] transition-transform"
              style={{
                borderRadius: 16,
                border: '1px solid rgb(var(--bd-stone-200))',
                boxShadow: '0 2px 8px rgb(var(--c-slate-900) / .04)',
                padding: 10,
                display: 'flex', alignItems: 'center', gap: 12,
              }}
            >
              {/* Thumbnail。原来这上面盖着一个 ▶ —— 没有任何东西可播，撤掉。 */}
              <div
                className="shrink-0 overflow-hidden relative"
                style={{ width: 76, height: 76, borderRadius: 12 }}
              >
                <TrialThumb course={course} />
              </div>

              {/* Info */}
              <div className="flex-1 min-w-0">
                <h4 className="truncate" style={{ margin: 0, fontSize: 14.5, fontWeight: 800, color: 'rgb(var(--fg-slate-800))' }}>
                  {course.title}
                </h4>
                <div className="flex items-center flex-wrap" style={{ gap: 5, marginTop: 5 }}>
                  <span
                    style={{
                      fontSize: 12, fontWeight: 600, padding: '2px 7px', borderRadius: 6,
                      backgroundColor: 'rgb(var(--bg-emerald-100))', color: 'rgb(var(--fg-emerald-700))',
                    }}
                  >
                    免费开放
                  </span>
                  <span
                    style={{
                      fontSize: 12, fontWeight: 600, padding: '2px 7px', borderRadius: 6,
                      backgroundColor: 'rgb(var(--bg-slate-100))', color: 'rgb(var(--fg-slate-600))',
                    }}
                  >
                    {course.category}
                  </span>
                </div>
                <div className="flex items-center truncate" style={{ gap: 6, marginTop: 5, fontSize: 12, color: 'rgb(var(--fg-slate-600))' }}>
                  <span className="truncate">{course.instructor}</span>
                  <span style={{ color: 'rgb(var(--fg-slate-300))' }}>·</span>
                  <span className="flex items-center shrink-0">
                    <BookOpen size={11} style={{ marginRight: 3 }} /> {course.totalLessons} 课时
                  </span>
                </div>
              </div>

              {/* CTA */}
              <span
                className="shrink-0"
                style={{
                  fontSize: 12, fontWeight: 700, color: 'rgb(var(--fg-emerald-700))',
                  border: '1.5px solid rgb(var(--bd-emerald-500))', borderRadius: 999,
                  padding: '6px 12px', whiteSpace: 'nowrap',
                }}
              >
                查看课程
              </span>
            </button>
          ))}
        </div>

        {trialCourses.length === 0 && (
          <div className="bg-white rounded-2xl border border-slate-100 py-12 flex flex-col items-center text-slate-500">
            <BookOpen size={32} className="opacity-40" />
            <p className="text-xs mt-3">暂无免费开放的课程</p>
          </div>
        )}

        <p className="text-center" style={{ marginTop: 16, fontSize: 12, color: 'rgb(var(--fg-slate-600))', lineHeight: '16px' }}>
          硕士与博士课程为学员专属，报名入学后开放学习。
        </p>
      </div>
    </div>
  );
};

export default TrialCoursesView;
