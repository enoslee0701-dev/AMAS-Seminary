import React, { useRef } from 'react';
import { Camera, Plus } from 'lucide-react';
import { press } from '../ui/press';
import { failureMessage, isRetryable, type FailureReason } from '../../services/apiResult';
import PostCard from './PostCard';
import type { CommunityPost } from './data';

/* 从 CommunityView.tsx 按页面拆出（U-06）。代码原样搬来，用到的状态由校友圈页传入。 */

/** 校友圈 ·「校友动态」：封面、发帖入口、取不到时的说明、动态列表。 */
const FeedTab: React.FC<{
  coverImage: string;
  onCoverChange: (e: React.ChangeEvent<HTMLInputElement>) => void;
  meName: string;
  meAvatar: string;
  onOpenMe: () => void;
  onCompose: () => void;
  failure: FailureReason | null;
  onRetry: () => void;
  posts: CommunityPost[];
  postProps: (post: CommunityPost) => React.ComponentProps<typeof PostCard>;
}> = ({ coverImage, onCoverChange, meName, meAvatar, onOpenMe, onCompose, failure, onRetry, posts, postProps }) => {
  const coverInputRef = useRef<HTMLInputElement>(null);
  return (
    <div className="animate-fade-in pb-24">
        <div className="relative mb-14">
            <div className="h-44 w-full bg-slate-200 overflow-hidden relative">
               <img src={coverImage} className="w-full h-full object-cover" alt="Cover" />
               <button aria-label="更换封面" 
                 onClick={() => coverInputRef.current?.click()}
                 className="tap absolute top-4 right-4 p-1.5 bg-black/30 backdrop-blur-md rounded-full text-white/70 hover:text-white transition z-10"
               >
                 <Camera size={14} />
               </button>
               <input type="file" ref={coverInputRef} className="hidden" accept="image/*" onChange={onCoverChange} />
            </div>
            <div className="absolute -bottom-6 right-5 flex items-end">
                <span className="text-white font-bold text-shadow-lg mb-10 mr-4">{meName}</span>
                <div 
                    className="w-20 h-20 p-0.5 bg-white shadow-xl rounded-squircle overflow-hidden cursor-pointer"
                    {...press(onOpenMe)}
                >
                    <img src={meAvatar} className="w-full h-full object-cover rounded-squircle" alt="Me" />
                </div>
            </div>
        </div>

        {/* 发帖入口。
            CreateMomentModal 与 handleCreatePost 早就写好了（正文、
            最多 9 张图、关联课程、乐观插入 + 失败提示），但全仓
            **没有任何一处调用 setShowCreateMoment(true)** ——
            弹窗挂在一个永远为 false 的 state 上，用户根本打不开它，
            「校友圈发帖」这条流程实际是走不通的。
            这里把入口接上：动态流列表顶部一行，点了直接开写。 */}
        <div className="px-4 mt-12">
            <button
                type="button"
                onClick={onCompose}
                aria-label="发布动态"
                className="w-full flex items-center bg-white border border-slate-200 rounded-2xl shadow-sm px-4 active:scale-[0.99] transition min-h-[56px] text-left"
            >
                <img src={meAvatar} className="w-9 h-9 rounded-full object-cover border border-slate-100 shrink-0" alt="" />
                <span className="ml-3 flex-1 text-sm text-slate-500">分享这一刻的想法…</span>
                <span className="shrink-0 flex items-center justify-center w-9 h-9 rounded-full bg-navy-900 text-white">
                    <Plus size={18} strokeWidth={2.6} />
                </span>
            </button>
        </div>

        {/* 这次没取到（断网 / 5xx / 答复读不出）：说清是没取到，不是「还没接通」（C-016） */}
        {failure && (failure !== 'not-configured' || posts.length > 0) && (
            <div className="px-4 mt-4">
                <div role="status" className="text-[12px] text-amber-800 leading-relaxed bg-amber-50 border border-amber-100 rounded-2xl px-3 py-2">
                    <p>这次没能取到学院动态。{failureMessage(failure, '加载动态')}{posts.length > 0 ? '下面显示的仍是这台设备上原有的内容。' : ''}</p>
                    {isRetryable(failure) && (
                        <button
                            type="button"
                            onClick={onRetry}
                            className="mt-1 inline-flex items-center px-3 rounded-full bg-amber-700 text-white text-[12px] font-bold"
                            style={{ minHeight: 44, marginBottom: -6 }}
                        >
                            重新加载
                        </button>
                    )}
                </div>
            </div>
        )}

        {/* 后端没内容时这一栏落回内置示例（见 community/data.ts）。
            内容留着，但要说清楚它是什么 —— 真动态回来时 isSample
            不在，这句说明也就不出现。 */}
        {!failure && posts.some(p => p.isSample) && (
            <div className="px-4 mt-4">
                <p className="text-[12px] text-slate-500 leading-relaxed bg-slate-50 border border-slate-100 rounded-2xl px-3 py-2">
                    以下是 App 内置的示例动态，<b>不是同工们真实发布的内容</b>；学院后端接通后会换成真实动态。
                </p>
            </div>
        )}

        <div className="px-4 mt-4 pb-10">
            {posts.length === 0 && (!failure || failure === 'not-configured') && (
                <p className="py-14 text-center text-[16px] text-slate-600">还没有动态，来发第一条吧</p>
            )}
            {posts.map(post => <PostCard key={post.id} {...postProps(post)} />)}
        </div>
    </div>
  );
};

export default FeedTab;
