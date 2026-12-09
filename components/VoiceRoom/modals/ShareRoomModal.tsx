import React, { useState } from 'react';
import Dialog from '../../ui/Dialog';
import type { Room } from '../types';

interface Props {
  room: Room;
  onClose: () => void;
  /** 成败由调用方说，这里只管在途时别让人连点。 */
  onShare: (comment: string) => Promise<void>;
}

/** 把房间发成一条校友圈动态，别人点卡片就能进来。 */
const ShareRoomModal: React.FC<Props> = ({ room, onClose, onShare }) => {
  const [comment, setComment] = useState('');
  const [busy, setBusy] = useState(false);

  const submit = async () => {
    if (busy) return;
    setBusy(true);
    try { await onShare(comment.trim()); } finally { setBusy(false); }
  };

  return (
    <Dialog
      title="分享到校友圈"
      onClose={onClose}
      keepOpenOnBackdrop
      footer={(
        <button type="button" onClick={() => { void submit(); }} disabled={busy} className="w-full h-12 rounded-xl bg-navy-900 text-white font-bold disabled:opacity-60">
          {busy ? '发布中…' : '发布'}
        </button>
      )}
    >
      <div className="flex items-center gap-3 rounded-2xl bg-slate-50 p-3.5">
        {room.icon && <room.icon size={22} className={room.color} aria-hidden="true" />}
        <span className="text-[15px] font-bold">{room.label}</span>
      </div>
      <textarea
        value={comment}
        onChange={e => setComment(e.target.value)}
        rows={3}
        maxLength={500}
        aria-label="想说的话"
        placeholder="想说的话（可以不写）"
        className="w-full mt-3 rounded-2xl border border-slate-200 p-3.5 text-[15px] resize-none outline-none focus:border-blue-700"
      />
      {(room.password || room.locked) && (
        <p className="mt-2 text-xs text-slate-500">密码不会跟着公开，想让谁进来请私下告诉对方。</p>
      )}
    </Dialog>
  );
};

export default ShareRoomModal;
