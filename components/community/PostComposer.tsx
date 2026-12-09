import React, { useRef, useState } from 'react';
import { BookOpen, Check, ChevronLeft, ChevronRight, Plus, X } from 'lucide-react';
import type { Course } from '../../types';
import Dialog from '../ui/Dialog';
import { failed, failureMessage } from '../../services/apiResult';
import { didNotHappen } from '../../services/writeOutcome';
import { isBackendConfigured, uploadImage } from '../../services/imageUploadService';

const MAX_IMAGES = 9;

/** 发布动态：正文、最多 9 张图、可选关联一门课程。 */
const PostComposer: React.FC<{
  courses: Course[];
  onClose: () => void;
  onPost: (content: string, images: string[], linkedCourseId?: string) => void;
}> = ({ courses, onClose, onPost }) => {
  const [text, setText] = useState('');
  const [images, setImages] = useState<string[]>([]);
  const [course, setCourse] = useState<Course | null>(null);
  const [picking, setPicking] = useState(false);
  /** 图片没能传上去时的说明。不说的话，用户看见缩略图会以为图已经上去了。 */
  const [imageNote, setImageNote] = useState<string | null>(null);
  const fileRef = useRef<HTMLInputElement>(null);

  const addImages = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const files = Array.from(e.target.files ?? []) as File[];
    e.target.value = '';
    if (!files.length) return;
    setImageNote(null);
    await Promise.all(files.map(file => new Promise<void>(resolve => {
      const reader = new FileReader();
      reader.onloadend = async () => {
        const local = reader.result as string;
        setImages(prev => [...prev, local].slice(0, MAX_IMAGES));   // 先显示本机这张
        if (!isBackendConfigured()) { resolve(); return; }
        try {
          const uploaded = await uploadImage(file, 'post');
          if (!failed(uploaded)) {
            setImages(prev => prev.map(u => (u === local ? uploaded.data.url : u)));
            return;
          }
          /* 断网 / 5xx 时图可能已经存下了，只有明确被拒绝才能说「别人看不到」。 */
          setImageNote(didNotHappen(uploaded.reason)
            ? `${failureMessage(uploaded.reason, '上传图片')}这张图只在这台设备上，发出去别人看不到。`
            : `${failureMessage(uploaded.reason, '上传图片')}是否已经传上去还不确定；先按本机这张显示，发布后再看一眼。`);
        } finally { resolve(); }
      };
      reader.readAsDataURL(file);
    })));
  };

  const empty = !text.trim() && images.length === 0;

  if (picking) {
    return (
      <Dialog
        key="course"
        title="选择关联课程"
        placement="full"
        onClose={() => setPicking(false)}
        leading={(
          <button type="button" aria-label="返回" onClick={() => setPicking(false)} className="w-11 h-11 -ml-3 flex items-center justify-center rounded-full active:bg-slate-100">
            <ChevronLeft size={24} aria-hidden="true" />
          </button>
        )}
      >
        <ul className="space-y-2 pb-4">
          {courses.map(c => (
            <li key={c.id}>
              <button
                type="button"
                aria-pressed={course?.id === c.id}
                onClick={() => { setCourse(course?.id === c.id ? null : c); setPicking(false); }}
                className={`w-full min-h-[64px] flex items-center gap-3 p-3 rounded-xl border text-left ${course?.id === c.id ? 'border-navy-900 bg-blue-50' : 'border-slate-200 active:bg-slate-50'}`}
              >
                <img src={c.thumbnail} alt="" className="w-12 h-12 rounded-lg object-cover bg-slate-200 shrink-0" />
                <span className="flex-1 min-w-0">
                  <span className="block text-[16px] font-bold text-slate-900 truncate">{c.title}</span>
                  <span className="block text-[14px] text-slate-600">{c.instructor}</span>
                </span>
                {course?.id === c.id && <Check size={18} aria-hidden="true" className="text-navy-900 shrink-0" />}
              </button>
            </li>
          ))}
        </ul>
      </Dialog>
    );
  }

  return (
    <Dialog
      key="post"
      title="发布动态"
      placement="full"
      onClose={onClose}
      footer={(
        <button
          type="button"
          disabled={empty}
          onClick={() => onPost(text, images, course?.id)}
          className="w-full min-h-[48px] rounded-xl bg-navy-900 text-white font-bold text-[16px] disabled:bg-slate-200 disabled:text-slate-600"
        >
          发布
        </button>
      )}
    >
      <textarea
        aria-label="这一刻的想法"
        value={text}
        onChange={e => setText(e.target.value)}
        placeholder="这一刻的想法…"
        autoFocus
        className="w-full min-h-[140px] text-base leading-relaxed text-slate-900 placeholder-slate-500 resize-none outline-none"
      />

      <div className="grid grid-cols-3 gap-2 mb-5">
        {images.map((src, i) => (
          <div key={`${i}-${src.slice(-24)}`} className="relative aspect-square rounded-xl overflow-hidden bg-slate-100">
            <img src={src} alt={`第 ${i + 1} 张图片`} className="w-full h-full object-cover" />
            <button
              type="button"
              aria-label={`移除第 ${i + 1} 张图片`}
              onClick={() => setImages(prev => prev.filter((_, n) => n !== i))}
              className="absolute top-0 right-0 w-11 h-11 flex items-center justify-center"
            >
              <span className="w-6 h-6 rounded-full bg-black/60 text-white flex items-center justify-center"><X size={14} aria-hidden="true" /></span>
            </button>
          </div>
        ))}
        {images.length < MAX_IMAGES && (
          <button type="button" aria-label="添加图片" onClick={() => fileRef.current?.click()} className="aspect-square rounded-xl bg-slate-100 text-slate-600 flex items-center justify-center active:bg-slate-200">
            <Plus size={30} strokeWidth={1.5} aria-hidden="true" />
          </button>
        )}
      </div>
      <input ref={fileRef} type="file" aria-label="选择图片" className="hidden" accept="image/png,image/jpeg,image/webp,image/gif" multiple onChange={addImages} />
      {imageNote && <p role="status" className="text-[14px] text-amber-800 leading-relaxed mb-4">{imageNote}</p>}

      {courses.length > 0 && (
        <button type="button" onClick={() => setPicking(true)} className="w-full min-h-[52px] flex items-center gap-3 border-y border-slate-200 text-left text-[16px] text-slate-900 active:bg-slate-50">
          <BookOpen size={20} strokeWidth={1.5} aria-hidden="true" />
          <span className="flex-1">关联课程</span>
          <span className="max-w-[160px] truncate text-[14px] text-slate-600">{course ? course.title : '可选'}</span>
          <ChevronRight size={16} aria-hidden="true" className="text-slate-400" />
        </button>
      )}
    </Dialog>
  );
};

export default PostComposer;
