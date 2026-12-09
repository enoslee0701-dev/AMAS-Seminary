import React from 'react';
import {
  AlertCircle, BookOpen, ChevronRight, Globe, LayoutGrid, MessageCircle, MessageSquare, Plus, Search,
  UserMinus, UserPlus, Users,
} from 'lucide-react';
import { press } from '../ui/press';
import { features } from '../../services/features';
import type { Contact, Conversation } from './data';

/* 从 CommunityView.tsx 按页面拆出（U-06）。代码原样搬来，用到的状态由校友圈页传入。 */

/**
 * 官方群组。**这里没有人数。**
 *
 * 原来四张卡片各挂一个数字（42 / 156 / 850 / 1205「位校友」），而全仓没有
 * 群组面 —— 没有成员接口，也没有任何地方能数出这些人。
 * ARCHITECTURE_RULES 的 Deprecated 清单点过同一类：**✗ 写死房间人数**。
 * 卡片改为显示群组自己的说明文字（那是内容，不是断言）。
 */
const OFFICIAL_GROUPS = [
  {
    id: 'og1',
    name: '神学院教授群',
    description: '神学院教授与讲师的官方交流群',
    icon: Users,
    color: 'text-purple-600',
    bg: 'bg-purple-50'
  },
  {
    id: 'og2',
    name: 'AMAS青年使命群',
    description: 'AMAS 青年宣教使命相关讨论',
    icon: Globe,
    color: 'text-orange-700',
    bg: 'bg-orange-50'
  },
  {
    id: 'og3',
    name: '教务处群组',
    description: '教务行政通知与学生问答',
    icon: BookOpen,
    color: 'text-blue-600',
    bg: 'bg-blue-50'
  },
  {
    id: 'og4',
    name: '校友录',
    description: '历届校友联络与资源共享',
    icon: BookOpen,
    color: 'text-emerald-700',
    bg: 'bg-emerald-50'
  }
];

export type DirectoryTabKey = 'messages' | 'groups' | 'contacts';

/** 校友圈 ·「通讯录」：最近消息、官方群组、通讯录三栏与搜索。 */
const DirectoryTab: React.FC<{
  tab: DirectoryTabKey;
  onTab: (t: DirectoryTabKey) => void;
  query: string;
  onQuery: (q: string) => void;
  conversations: Conversation[];
  contacts: Contact[];
  joinedGroupIds: Set<string>;
  incomingCount: number;
  outgoingCount: number;
  friendsLoadFailed: boolean;
  onChat: (id: string) => void;
  onJoinGroup: (id: string, name: string) => void;
  onCreateGroup: () => void;
  onShowFriendRequests: () => void;
  onViewProfile: (contact: Contact) => void;
  onUnfriend: (contact: Contact) => void;
  onAddFriend: (id: string, name: string) => void;
}> = ({
  tab, onTab, query, onQuery, conversations, contacts, joinedGroupIds, incomingCount, outgoingCount, friendsLoadFailed,
  onChat, onJoinGroup, onCreateGroup, onShowFriendRequests, onViewProfile, onUnfriend, onAddFriend,
}) => {
  const q = query.toLowerCase();
  const filteredConversations = conversations.filter(c => c.userName.toLowerCase().includes(q) || c.lastMessage.toLowerCase().includes(q));
  const filteredContacts = contacts.filter(c => c.name.toLowerCase().includes(q) || c.role.toLowerCase().includes(q));
  const filteredGroups = OFFICIAL_GROUPS.filter(g => g.name.toLowerCase().includes(q) || (g.description || '').toLowerCase().includes(q));
  return (
    <div className="animate-fade-in flex flex-col h-[calc(100vh-140px)]">
        {features.chat && <div className="bg-white px-4 py-2 flex items-center border-b border-slate-50">
            <div className="flex bg-slate-100 p-1 rounded-2xl w-full">
                <button 
                    onClick={() => onTab('messages')}
                    className={`flex-1 py-2 text-[12px] font-black rounded-xl transition-all flex items-center justify-center ${tab === 'messages' ? 'bg-white text-navy-900 shadow-sm' : 'text-slate-600'}`}
                >
                    <MessageCircle size={14} className="mr-1.5" />
                    最近消息
                </button>
                <button 
                    onClick={() => onTab('groups')}
                    className={`flex-1 py-2 text-[12px] font-black rounded-xl transition-all flex items-center justify-center ${tab === 'groups' ? 'bg-white text-navy-900 shadow-sm' : 'text-slate-600'}`}
                >
                    <LayoutGrid size={14} className="mr-1.5" />
                    官方群组
                </button>
                <button 
                    onClick={() => onTab('contacts')}
                    className={`flex-1 py-2 text-[12px] font-black rounded-xl transition-all flex items-center justify-center ${tab === 'contacts' ? 'bg-white text-navy-900 shadow-sm' : 'text-slate-600'}`}
                >
                    <UserPlus size={14} className="mr-1.5" />
                    通讯录
                </button>
            </div>
        </div>}

        {(features.chat || contacts.length > 0) && <div className="px-4 py-3 bg-white">
            <div className="relative">
                <Search className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-300" size={16} />
                <input aria-label="搜索" 
                    type="text" 
                    value={query}
                    onChange={(e) => onQuery(e.target.value)}
                    placeholder="搜索..."
                    className="w-full bg-slate-50 border border-slate-200 rounded-xl pl-10 pr-4 py-3 text-xs focus:bg-white outline-none transition-all"
                />
            </div>
        </div>}

        <div className="flex-1 overflow-y-auto px-4 pb-24 scrollbar-hide">
            {/* 发起群聊入口。CreateGroupModal 与 handleCreateGroupChat 都是完整
                实现（挑联系人、建会话、落 localStorage、toast），但
                showCreateGroup 全仓没有任何一处被置为 true —— 弹窗挂在一个
                永远为 false 的 state 上，用户根本打不开。
                放在「最近消息」这一栏：建出来的群是一条 Conversation，
                正是在这一栏里显示（带 GROUP 角标），而不是「官方群组」。 */}
            {tab === 'messages' && (
                <button
                    type="button"
                    onClick={() => onCreateGroup()}
                    aria-label="发起群聊"
                    className="w-full mt-1 mb-2 flex items-center justify-center min-h-[44px] rounded-xl border border-dashed border-blue-200 bg-blue-50/60 text-navy-900 text-xs font-bold active:scale-[0.99] transition"
                >
                    <Plus size={15} className="mr-1.5" /> 发起群聊
                </button>
            )}
            {tab === 'messages' && (
                filteredConversations.length === 0 ? (
                    <div className="flex flex-col items-center justify-center py-16 text-slate-500">
                        <MessageCircle size={32} className="mb-3 opacity-40" />
                        <p className="text-xs font-bold">{query ? '未找到匹配的会话' : '暂无消息'}</p>
                    </div>
                ) : (
                <div className="space-y-1 mt-1">
                    {filteredConversations.map(conv => (
                        <div 
                            key={conv.id}
                            {...press(() => onChat(conv.id))}
                            className="flex items-center p-3 rounded-[1.5rem] hover:bg-white active:bg-slate-50 transition-all cursor-pointer group mb-1 border border-transparent hover:border-slate-100 hover:shadow-sm"
                        >
                            <div className="relative shrink-0">
                                <img src={conv.userAvatar} className="w-12 h-12 rounded-squircle mr-3 object-cover shadow-sm group-hover:scale-105 transition-transform" />
                                {conv.isOnline && <div className="absolute bottom-0 right-3 w-3 h-3 bg-emerald-500 border-2 border-white rounded-full"></div>}
                            </div>
                            <div className="flex-1 min-w-0">
                                <div className="flex justify-between items-start mb-0.5">
                                    <h4 className="font-bold text-slate-900 text-[14px] truncate flex items-center">
                                        {conv.userName}
                                        {conv.isGroup && <span className="ml-1.5 text-[12px] font-black text-blue-600 bg-blue-50 px-1.5 py-0.5 rounded leading-none uppercase">GROUP</span>}
                                    </h4>
                                    <span className="text-[12px] text-slate-500 font-medium">{conv.time}</span>
                                </div>
                                <div className="flex justify-between items-center">
                                    <p className="text-xs text-slate-500 truncate mr-4 leading-tight">{conv.lastMessage}</p>
                                    {conv.unread > 0 && (
                                        <span className="bg-rose-600 text-white text-[12px] font-black px-1.5 py-0.5 rounded-full">
                                            {conv.unread}
                                        </span>
                                    )}
                                </div>
                            </div>
                        </div>
                    ))}
                </div>
                )
            )}

            {tab === 'groups' && (
                filteredGroups.length === 0 ? (
                    <div className="flex flex-col items-center justify-center py-16 text-slate-500">
                        <LayoutGrid size={32} className="mb-3 opacity-40" />
                        <p className="text-xs font-bold">未找到匹配的群组</p>
                    </div>
                ) : (
                <div className="grid grid-cols-2 gap-3 mt-1">
                    {filteredGroups.map(group => {
                        const GroupIcon = group.icon || BookOpen;
                        const joined = joinedGroupIds.has(group.id);
                        return (
                        <div
                            key={group.id}
                            {...press(() => joined ? onChat(group.id) : onJoinGroup(group.id, group.name))}
                            className="bg-white p-4 rounded-3xl border border-slate-100 shadow-sm hover:shadow-md transition-all active:scale-[0.98] cursor-pointer flex flex-col items-center text-center relative"
                        >
                            {joined && <span className="absolute top-2 right-2 text-[12px] font-black text-emerald-700 bg-emerald-50 px-1.5 py-0.5 rounded-full uppercase tracking-wider">已加入</span>}
                            <div className={`w-12 h-12 rounded-squircle flex items-center justify-center mb-3 shadow-sm border border-white ${group.bg} ${group.color}`}>
                                <GroupIcon size={24} />
                            </div>
                            <h4 className="font-bold text-slate-800 text-xs mb-1 truncate w-full">{group.name}</h4>
                            <span className="text-[12px] text-slate-500 font-bold line-clamp-2">{group.description}</span>
                        </div>
                        );
                    })}
                </div>
                )
            )}

            {/* 入口原来只在「收到的 > 0」时出现 —— 那样「我发出的」那一栏永远
                看不到：你发了申请、对方没回，界面上没有任何地方能进去撤回。 */}
            {tab === 'contacts' && (incomingCount > 0 || outgoingCount > 0) && (
                <button
                    onClick={() => onShowFriendRequests()}
                    className="w-full flex items-center justify-between bg-blue-50 border border-blue-100 rounded-2xl px-4 py-3 mb-2 active:bg-blue-100 transition-colors"
                >
                    <div className="flex items-center">
                        <div className="w-8 h-8 bg-blue-600 text-white rounded-full flex items-center justify-center mr-3 shadow-sm">
                            <UserPlus size={16} />
                        </div>
                        <div className="text-left">
                            <p className="text-xs font-black text-navy-900">好友申请</p>
                            <p className="text-[12px] text-blue-700 font-bold">{incomingCount} 条待处理</p>
                        </div>
                    </div>
                    <ChevronRight size={16} className="text-blue-700" />
                </button>
            )}
            {/* 这五位是源码里的示例校友。后端接上之后也只是把匹配到的 id
                标成好友，列表本身还是这五条 —— 说清楚它是什么，
                免得被当成学院给的名录。 */}
            {features.samples && tab === 'contacts' && (
                <p className="text-xs text-slate-600 leading-relaxed px-1 py-2 mb-2">
                    以下是 App 内置的示例校友，<b>不是学院的真实名录</b>；加好友要等学院后端接通后才有人收得到。
                </p>
            )}
            {tab === 'contacts' && (
                filteredContacts.length === 0 ? (
                    <div className="flex flex-col items-center justify-center py-16 text-slate-500">
                        <UserPlus size={32} className="mb-3 opacity-40" />
                        <p className="px-6 text-[16px] leading-relaxed text-slate-600 text-center">
                            {query ? '没有找到这个人'
                              : friendsLoadFailed ? '这次没能取到好友名单，请检查网络后再试'
                                : '还没有好友。在动态或房间里点对方的头像，就可以发送好友申请。'}
                        </p>
                    </div>
                ) : (
                <div className="space-y-1 mt-1">
                    {filteredContacts.map(contact => (
                        <div 
                            key={contact.id} 
                            {...press(() => onViewProfile(contact))}
                            className="flex items-center p-3 rounded-[1.5rem] hover:bg-white transition-all cursor-pointer group mb-1 border border-transparent hover:border-slate-100"
                        >
                            <img src={contact.avatar} className="w-11 h-11 rounded-squircle mr-3 object-cover shadow-sm group-hover:scale-105 transition-transform" />
                            <div className="flex-1 min-w-0">
                                <div className="flex items-center justify-between">
                                    <h4 className="font-bold text-slate-900 text-sm">{contact.name}</h4>
                                    {contact.location && <span className="text-[12px] text-slate-500 font-bold bg-slate-50 px-1.5 py-0.5 rounded uppercase tracking-wider">{contact.location}</span>}
                                </div>
                                <div className="flex justify-between items-center mt-0.5">
                                    <p className="text-[12px] text-slate-500 font-bold uppercase">{contact.role}</p>
                                    {contact.status === 'received' && <span className="text-[12px] text-blue-600 font-black flex items-center"><AlertCircle size={10} className="mr-0.5" /> 待通过</span>}
                                </div>
                            </div>
                            <div className="ml-3 flex items-center space-x-1.5">
                                {/* 解除好友的入口此前完全不存在 —— unfriend 与
                                    DELETE /api/friends/:userId 一直都在、没人调用，
                                    所以加上好友之后就没有退路了。 */}
                                {contact.status === 'connected' && (
                                  <button
                                    type="button"
                                    onClick={(e) => { e.stopPropagation(); onUnfriend(contact); }}
                                    aria-label={`解除与 ${contact.name} 的好友关系`}
                                    className="w-11 h-11 rounded-full flex items-center justify-center bg-white border border-slate-200 text-slate-600 transition-colors"
                                  >
                                    <UserMinus size={15} />
                                  </button>
                                )}
                                {(contact.status === 'none' || features.chat) && <button
                                    onClick={(e) => {
                                        e.stopPropagation();
                                        if(contact.status === 'none') {
                                            onAddFriend(contact.id, contact.name);
                                        } else {
                                            onChat(contact.id);
                                        }
                                    }}
                                    aria-label={contact.status === 'none' ? `加 ${contact.name} 为好友` : `发消息给 ${contact.name}`}
                                    className={`w-11 h-11 rounded-full flex items-center justify-center transition-all shadow-sm ${contact.status === 'none' ? 'bg-blue-600 text-white' : 'bg-slate-50 text-slate-500'}`}
                                >
                                    {contact.status === 'none' ? <UserPlus size={16} /> : <MessageSquare size={16} />}
                                </button>}
                            </div>
                        </div>
                    ))}
                </div>
                )
            )}
        </div>
    </div>
  );
};

export default DirectoryTab;
