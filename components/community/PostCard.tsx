import React, { useState } from 'react';
import { ChevronRight, Heart, MessageCircle, Share2, Trash2 } from 'lucide-react';
import type { Course } from '../../types';
import { fromSharedRoom } from '../VoiceRoom/sharedRoom';
import type { Room } from '../VoiceRoom/types';
import type { CommunityPost } from './data';
import SharedRoomCard from './SharedRoomCard';

export interface PersonRef { id: string; name: string; avatar: string; role: string }

export interface PostCardProps {
  post: CommunityPost;
  courses: Course[];
  commenting: boolean;
  onLike: (id: string) => void;
  onComment: (id: string) => void;
  onShare: (post: CommunityPost) => void;
  /** 只有自己发的才传。 */
  onDelete?: (id: string) => void;
  onPreviewImage: (src: string) => void;
  onPerson?: (person: PersonRef) => void;
  onCourse?: (courseId: string) => void;
  onJoinRoom: (room: Room) => void;
}

const action = 'min-w-[44px] h-11 px-2 flex items-center justify-center gap-1.5 text-slate-600';

/** 一条动态。动态列表和个人主页用的是同一张卡。 */
const PostCard: React.FC<PostCardProps> = ({
  post, courses, commenting, onLike, onComment, onShare, onDelete, onPreviewImage, onPerson, onCourse, onJoinRoom,
}) => {
  const [showAll, setShowAll] = useState(false);
  const room = fromSharedRoom(post.sharedRoom);
  const course = post.linkedCourseId ? courses.find(c => c.id === post.linkedCourseId) : undefined;
  const images = post.images ?? (post.image ? [post.image] : []);
  const comments = post.commentList ?? [];
  const author: PersonRef = { id: post.userId, name: post.userName, avatar: post.userAvatar, role: post.userRole };

  return (
    <article className="flex items-start gap-3 py-5 border-b border-slate-200 last:border-0">
      <button type="button" disabled={!onPerson} onClick={() => onPerson?.(author)} aria-label={`查看 ${post.userName} 的资料`} className="tap shrink-0">
        <img src={post.userAvatar} alt="" className="w-11 h-11 rounded-squircle object-cover bg-slate-100" />
      </button>
      <div className="flex-1 min-w-0">
        <p className="flex items-baseline flex-wrap gap-x-2">
          <span className="text-[16px] font-bold text-navy-900"><bdi dir="auto">{post.userName}</bdi></span>
          {post.userRole && <span className="text-xs text-slate-600">{post.userRole}</span>}
        </p>
        <p className="mt-1 text-base text-slate-900 leading-relaxed whitespace-pre-wrap break-words" dir="auto">{post.content}</p>

        {course && (
          <button type="button" onClick={() => onCourse?.(course.id)} className="w-full flex items-center gap-3 mt-3 rounded-2xl border border-slate-200 bg-slate-50 p-3 text-left">
            <img src={course.thumbnail} alt="" className="w-10 h-10 rounded-lg object-cover bg-slate-200" />
            <span className="flex-1 min-w-0">
              <span className="block text-xs text-slate-600">课程感悟</span>
              <span className="block text-sm font-bold text-slate-900 truncate">{course.title}</span>
            </span>
            <ChevronRight size={16} className="text-slate-500" aria-hidden="true" />
          </button>
        )}

        {room && <div className="mt-3"><SharedRoomCard room={room} onJoin={onJoinRoom} /></div>}

        {images.length > 0 && (
          <div className={`mt-3 ${images.length === 1 ? '' : `grid gap-1.5 ${images.length === 4 ? 'grid-cols-2 w-3/4' : 'grid-cols-3'}`}`}>
            {images.map((src, i) => (
              <button key={src + i} type="button" onClick={() => onPreviewImage(src)} aria-label={`放大第 ${i + 1} 张图片`} className={images.length === 1 ? 'block max-w-[90%]' : 'aspect-square'}>
                <img src={src} alt="" loading="lazy" className={`object-cover bg-slate-100 ${images.length === 1 ? 'rounded-2xl max-h-80 w-auto' : 'rounded-lg w-full h-full'}`} />
              </button>
            ))}
          </div>
        )}

        <div className="flex items-center justify-between mt-1.5 -mr-2">
          <span className="text-xs text-slate-600">{post.timestamp}</span>
          <div className="flex items-center">
            {onDelete && (
              <button type="button" onClick={() => onDelete(post.id)} aria-label="删除这条动态" className={action}>
                <Trash2 size={18} aria-hidden="true" />
              </button>
            )}
            <button type="button" onClick={() => onLike(post.id)} aria-pressed={post.likedByMe} aria-label={`${post.likedByMe ? '取消赞' : '赞'} ${post.userName} 的动态`} className={`${action} ${post.likedByMe ? '!text-rose-700' : ''}`}>
              <Heart size={18} fill={post.likedByMe ? 'currentColor' : 'none'} aria-hidden="true" />
              {post.likes > 0 && <span className="text-xs font-bold">{post.likes}</span>}
            </button>
            <button type="button" onClick={() => onComment(post.id)} aria-expanded={commenting} aria-label={`评论 ${post.userName} 的动态`} className={`${action} ${commenting ? '!text-navy-700' : ''}`}>
              <MessageCircle size={18} aria-hidden="true" />
              {post.comments > 0 && <span className="text-xs font-bold">{post.comments}</span>}
            </button>
            <button type="button" onClick={() => onShare(post)} aria-label={`分享 ${post.userName} 的动态`} className={action}>
              <Share2 size={18} aria-hidden="true" />
            </button>
          </div>
        </div>

        {comments.length > 0 && (
          <ul className="mt-1 rounded-2xl bg-slate-50 px-3 py-2 space-y-1.5">
            {comments.slice(0, showAll ? undefined : 3).map(c => (
              <li key={c.id} className="text-sm leading-relaxed text-slate-800 break-words">
                <button
                  type="button"
                  disabled={!onPerson}
                  onClick={() => onPerson?.({ id: c.userId, name: c.userName, avatar: c.userAvatar || '', role: c.userRole || '' })}
                  className="font-bold text-navy-900"
                >
                  {c.userName}:
                </button>
                <span className="ml-1.5">{c.content}</span>
              </li>
            ))}
            {comments.length > 3 && (
              <li>
                <button type="button" onClick={() => setShowAll(v => !v)} className="min-h-[44px] text-sm text-slate-600">
                  {showAll ? '收起评论' : `查看全部 ${comments.length} 条评论`}
                </button>
              </li>
            )}
          </ul>
        )}
      </div>
    </article>
  );
};

export default PostCard;
