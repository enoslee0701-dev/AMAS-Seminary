import React from 'react';
import { useDialogBehavior } from '../ui/Dialog';
import { X, UserPlus } from 'lucide-react';
import { initialAvatar } from '../../services/imageFallback';
import type { IncomingRequest, OutgoingRequest } from '../../services/friendsService';

/**
 * 好友申请弹窗：收到的 / 我发出的。
 *
 * 「我发出的」这一栏此前根本不存在 —— `listOutgoing` / `cancelFriendRequest`
 * 与对应端点一直都在，却没有任何界面用过，于是申请发出去就再也看不到、
 * 也撤不回。
 *
 * 抽成独立组件是为了能真的挂起来验两栏切换、空态、撤回与处理中禁用
 * （`tests/components/Community/friendRequestsModal.test.tsx`）——
 * 编译通过不等于流程通过。真正调服务、判成败、挡连点、
 * 防止请求迟到串身份，都在 `useFriendRelations` 里。
 */

export interface FriendRequestsModalProps {
  open: boolean;
  incoming: IncomingRequest[];
  outgoing: OutgoingRequest[];
  tab: 'incoming' | 'outgoing';
  onTabChange: (tab: 'incoming' | 'outgoing') => void;
  /** 正在处理中的 id（撤回请求中）。 */
  busyIds: ReadonlySet<string>;
  onClose: () => void;
  onAccept: (req: IncomingRequest) => void;
  onReject: (req: IncomingRequest) => void;
  onCancel: (req: OutgoingRequest) => void;
  /** 这两栏是「没问到」而不是「没有」（C-013）：取不到就不许说「暂无」。 */
  loadFailed?: boolean;
  /** 重新去取一次；不给就不显示「重新加载」。 */
  onRetry?: () => void;
}

const FriendRequestsModal: React.FC<FriendRequestsModalProps> = (props) => (props.open ? <Panel {...props} /> : null);

const Panel: React.FC<FriendRequestsModalProps> = ({
  incoming, outgoing, tab, onTabChange, busyIds,
  onClose, onAccept, onReject, onCancel, loadFailed, onRetry,
}) => {
  const panelRef = useDialogBehavior(onClose);

  /* 取不到时两栏共用同一句话 —— 服务端没答复，说不出「暂无」也说不出「有几条」 */
  const failure = (
    <div role="status" className="flex flex-col items-center justify-center py-12 text-slate-500">
      <UserPlus size={32} className="mb-3 opacity-40" />
      <p className="text-xs font-bold">没能取到好友申请</p>
      <p className="text-[12px] mt-1">这次没有连上，或服务器没有给出可用的答复。</p>
      {onRetry && (
        <button
          type="button"
          onClick={onRetry}
          className="mt-3 px-4 rounded-full bg-slate-100 text-slate-700 text-[12px] font-bold"
          style={{ minHeight: 44 }}
        >
          重新加载
        </button>
      )}
    </div>
  );

  const tabs = [
    ['incoming', `收到的${incoming.length ? ` (${incoming.length})` : ''}`],
    ['outgoing', `我发出的${outgoing.length ? ` (${outgoing.length})` : ''}`],
  ] as const;

  return (
    <div className="fixed inset-0 z-[120] bg-black/60 backdrop-blur-sm flex items-end sm:items-center justify-center p-0 sm:p-6 animate-fade-in" onClick={onClose}>
      <div
        ref={panelRef}
        tabIndex={-1}
        role="dialog"
        aria-modal="true"
        aria-label="好友申请"
        className="bg-white w-full max-w-md rounded-t-3xl sm:rounded-3xl p-5 outline-none animate-slide-up sm:animate-scale-in relative shadow-2xl flex flex-col max-h-[80vh]"
        onClick={e => e.stopPropagation()}
      >
        <button
          onClick={onClose}
          aria-label="关闭"
          className="absolute top-2 right-2 w-11 h-11 flex items-center justify-center rounded-full text-slate-600 active:bg-slate-100"
        >
          <X size={20} />
        </button>
        <h3 className="text-lg font-bold text-slate-900 mb-4">好友申请</h3>

        <div role="tablist" aria-label="好友申请分栏" className="flex bg-slate-100 rounded-xl p-1 mb-4">
          {tabs.map(([key, label]) => (
            <button
              key={key}
              type="button"
              role="tab"
              aria-selected={tab === key}
              onClick={() => onTabChange(key)}
              className={`flex-1 min-h-[44px] text-[15px] font-bold rounded-lg transition-all ${tab === key ? 'bg-white text-navy-900 shadow-sm' : 'text-slate-500'}`}
            >
              {label}
            </button>
          ))}
        </div>

        <div className="flex-1 overflow-y-auto -mx-2 px-2 custom-scrollbar">
          {tab === 'incoming' && (loadFailed ? failure : incoming.length === 0 ? (
            <div className="flex flex-col items-center justify-center py-12 text-slate-500">
              <UserPlus size={32} className="mb-3 opacity-40" />
              <p className="text-xs font-bold">暂无待处理的好友申请</p>
            </div>
          ) : (
            <div className="space-y-2">
              {incoming.map(req => (
                <div key={req.id} className="flex items-center p-3 rounded-2xl border border-slate-100">
                  <img src={req.fromUserAvatar || initialAvatar(req.fromUserId, req.fromUserName)} alt="" className="w-10 h-10 rounded-squircle mr-3 object-cover" />
                  <div className="flex-1 min-w-0">
                    <h4 className="font-bold text-slate-900 text-sm truncate">{req.fromUserName}</h4>
                    <p className="text-[12px] text-slate-500 font-bold uppercase">{req.fromUserRole}</p>
                  </div>
                  <div className="flex items-center space-x-2 ml-3">
                    <button
                      type="button"
                      onClick={() => onReject(req)}
                      aria-label={`拒绝 ${req.fromUserName} 的好友申请`}
                      className="min-h-[44px] px-4 rounded-xl border border-slate-300 text-slate-800 text-[13px] font-bold"
                    >
                      拒绝
                    </button>
                    <button
                      type="button"
                      onClick={() => onAccept(req)}
                      aria-label={`接受 ${req.fromUserName} 的好友申请`}
                      className="min-h-[44px] px-4 rounded-xl bg-navy-900 text-white text-[13px] font-bold"
                    >
                      接受
                    </button>
                  </div>
                </div>
              ))}
            </div>
          ))}

          {tab === 'outgoing' && (loadFailed ? failure : outgoing.length === 0 ? (
            <div className="flex flex-col items-center justify-center py-12 text-slate-500">
              <UserPlus size={32} className="mb-3 opacity-40" />
              <p className="text-xs font-bold">你还没有发出过好友申请</p>
            </div>
          ) : (
            <div className="space-y-2">
              {outgoing.map(req => (
                <div key={req.id} className="flex items-center p-3 rounded-2xl border border-slate-100">
                  <img src={req.toUserAvatar || initialAvatar(req.toUserId, req.toUserName)} alt="" className="w-10 h-10 rounded-squircle mr-3 object-cover" />
                  <div className="flex-1 min-w-0">
                    <h4 className="font-bold text-slate-900 text-sm truncate">{req.toUserName}</h4>
                    <p className="text-[12px] text-slate-500 font-bold">等待对方回应</p>
                  </div>
                  <button
                    type="button"
                    onClick={() => onCancel(req)}
                    disabled={busyIds.has(req.id)}
                    aria-label={`撤回发给 ${req.toUserName} 的好友申请`}
                    className="ml-3 min-h-[44px] px-4 rounded-xl border border-slate-300 text-slate-800 text-[13px] font-bold disabled:opacity-50"
                  >
                    {busyIds.has(req.id) ? '撤回中…' : '撤回'}
                  </button>
                </div>
              ))}
            </div>
          ))}
        </div>
      </div>
    </div>
  );
};

export default FriendRequestsModal;
