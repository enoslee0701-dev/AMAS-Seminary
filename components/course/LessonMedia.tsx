import React, { useRef, useState } from 'react';
import type { Lesson } from '../../services/courseContent';
import { getCourseRecord, updateCourseRecord } from '../../services/lessonRecord';

/** 课节或书里一章的音视频。放到哪里会记住，下次接着放。 */
const LessonMedia: React.FC<{ courseId: string; lesson: Lesson }> = ({ courseId, lesson }) => {
  const ref = useRef<HTMLMediaElement>(null);
  const saved = useRef(0);
  const [failed, setFailed] = useState(false);

  const save = (seconds: number) => {
    saved.current = seconds;
    updateCourseRecord(courseId, r => ({ ...r, position: { ...r.position, [lesson.no]: Math.floor(seconds) } }));
  };
  const props = {
    controls: true,
    preload: 'metadata',
    onLoadedMetadata: () => {
      const at = getCourseRecord(courseId).position?.[lesson.no] ?? 0;
      const el = ref.current;
      if (el && at > 0 && at < el.duration - 5) el.currentTime = at;
    },
    /* 每 10 秒记一次就够：读写本机存储不必跟着每一帧走。 */
    onTimeUpdate: () => { const t = ref.current?.currentTime ?? 0; if (Math.abs(t - saved.current) >= 10) save(t); },
    onPause: () => { const t = ref.current?.currentTime ?? 0; if (t > 0) save(t); },
    onEnded: () => save(0),
    onError: () => setFailed(true),
  };
  return (
    <div className="mb-6">
      {lesson.video
        ? <video ref={ref as React.RefObject<HTMLVideoElement>} src={lesson.video} playsInline className="w-full rounded-xl bg-black" {...props} />
        : <audio ref={ref as React.RefObject<HTMLAudioElement>} src={lesson.audio} className="w-full" {...props} />}
      {failed && (
        <p role="alert" className="mt-2 text-sm leading-6 text-rose-700">
          {lesson.video ? '视频' : '音频'}放不出来。可能是没有网络，或文件还没有放上去。
        </p>
      )}
    </div>
  );
};

export default LessonMedia;
