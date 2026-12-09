import React, { useState } from 'react';
import { MessageSquare, UserPlus } from 'lucide-react';
import Dialog from '../../ui/Dialog';
import { failed, failureMessage } from '../../../services/apiResult';
import { features } from '../../../services/features';
import { isBackendConfigured as isFriendsBackendConfigured, sendFriendRequest } from '../../../services/friendsService';
import { didNotHappen } from '../../../services/writeOutcome';

interface Props {
  user: { id: string; name: string; avatar: string; role: string };
  /** 我的 id。看自己的资料时没有「加好友」。 */
  meId?: string | null;
  onClose: () => void;
  onChat?: (id: string) => void;
  onViewFeed?: (id: string) => void;
}

/**
 * 别人的资料卡。
 *
 * 只显示真的知道的东西：名字、头像、身份。原来每个人都写着
 * 「中国, 香港」「在读神学生」和同一句签名，那些全是写死的。
 */
const UserProfileModal: React.FC<Props> = ({ user, meId, onClose, onChat, onViewFeed }) => {
  const isMe = user.id === 'me' || (Boolean(meId) && user.id === meId);
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState<{ text: string; done: boolean } | null>(null);

  const addFriend = async () => {
    if (busy) return;
    setBusy(true);
    const r = await sendFriendRequest(user.id);
    setBusy(false);
    if (failed(r)) {
      setResult({
        done: false,
        text: didNotHappen(r.reason)
          ? `${failureMessage(r.reason, '发送好友申请')}申请没有发出去。`
          : `${failureMessage(r.reason, '发送好友申请')}是否已经发出去还不确定，先别重复发。`,
      });
      return;
    }
    setResult({
      done: true,
      text: r.data.conflict
        ? '你们已经是好友，或者已有一条待处理的申请，可以到校友圈的好友申请里查看。'
        : '好友申请已发出，等对方确认。',
    });
  };

  return (
    <Dialog title="个人资料" onClose={onClose}>
      <div className="flex flex-col items-center text-center pb-5">
        <img src={user.avatar} alt="" className="w-20 h-20 rounded-squircle object-cover bg-slate-100" />
        <p className="mt-3 text-lg font-bold text-slate-900"><bdi dir="auto">{user.name}</bdi></p>
        {user.role && <p className="mt-1 text-sm text-slate-600">{user.role}</p>}
      </div>

      {!isMe && (
        <div className="space-y-2.5">
          {features.chat && onChat && (
            <button type="button" onClick={() => { onClose(); onChat(user.id); }} className="w-full h-12 rounded-xl bg-navy-900 text-white font-bold flex items-center justify-center gap-2">
              <MessageSquare size={18} aria-hidden="true" /> 发消息
            </button>
          )}
          {isFriendsBackendConfigured() && !result?.done && (
            <button type="button" disabled={busy} onClick={() => { void addFriend(); }} className="w-full h-12 rounded-xl border border-slate-200 text-slate-800 font-bold flex items-center justify-center gap-2 disabled:opacity-60">
              <UserPlus size={18} aria-hidden="true" /> {busy ? '发送中…' : '加好友'}
            </button>
          )}
          {onViewFeed && (
            <button type="button" onClick={() => onViewFeed(user.id)} className="w-full h-12 rounded-xl text-navy-900 font-bold">
              查看动态
            </button>
          )}
        </div>
      )}
      {result && <p role="status" className="mt-3 text-sm text-slate-600 leading-relaxed">{result.text}</p>}
    </Dialog>
  );
};

export default React.memo(UserProfileModal);
