import React from 'react';
import { createPortal } from 'react-dom';
import { X } from 'lucide-react';

/* 从 CommunityView.tsx 按页面拆出（U-06）。代码原样搬来，用到的状态由校友圈页传入。 */

/** 校友圈 · 动态底下写评论的输入条，贴在屏幕底部。 */
const CommentBar: React.FC<{
  replyTo?: string;
  value: string;
  onChange: (v: string) => void;
  onSubmit: () => void;
  onClose: () => void;
}> = ({ replyTo, value, onChange, onSubmit, onClose }) => createPortal(
  <div className="fixed bottom-0 left-0 right-0 z-[10001] bg-white border-t border-slate-200 p-3 pb-[calc(env(safe-area-inset-bottom)+8px)] flex items-end space-x-3 animate-slide-up shadow-[0_-8px_30px_rgba(0,0,0,0.08)] max-w-md mx-auto">
      <div className="flex-1 bg-slate-100 rounded-2xl px-4 py-2.5 flex items-center border border-slate-200 focus-within:bg-white focus-within:ring-2 focus-within:ring-blue-100 transition-all max-h-32">
          <textarea
              aria-label="写评论"
              value={value}
              maxLength={500}
              onChange={(e) => {
                  onChange(e.target.value.slice(0, 500));
                  e.target.style.height = 'auto';
                  e.target.style.height = `${Math.min(e.target.scrollHeight, 128)}px`;
              }}
              placeholder={`回复 ${replyTo}...`}
              className="w-full bg-transparent text-base focus:outline-none text-slate-900 placeholder:text-slate-500 resize-none min-h-[20px] scrollbar-hide py-0.5"
              autoFocus
              rows={1}
              onKeyDown={(e) => {
                  if (e.key === 'Enter' && !e.shiftKey) {
                      e.preventDefault();
                      onSubmit();
                  }
              }}
          />
      </div>
      <button 
          onClick={onSubmit}
          disabled={!value.trim()}
          className="bg-navy-900 text-white px-5 py-2.5 rounded-full text-xs font-bold disabled:opacity-50 transition-all active:scale-95 shadow-md shadow-navy-900/10 shrink-0 mb-0.5"
      >
          发送
      </button>
      <button aria-label="关闭评论" 
          onClick={onClose}
          className="tap p-1.5 text-slate-500 hover:text-slate-600 transition-colors shrink-0 mb-1"
      >
          <X size={22} strokeWidth={2.5} />
      </button>
  </div>,
  document.body,
);

export default CommentBar;
