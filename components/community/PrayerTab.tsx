import React from 'react';
import { features } from '../../services/features';

/* 从 CommunityView.tsx 按页面拆出（U-06）。代码原样搬来，用到的状态由校友圈页传入。 */

/**
 * 校友圈这一栏的代祷事项：**源码里写死的三条示例**。
 *
 * 原来它还配了三样编出来的东西：`count: 128/85/256`（「N 位正在代祷」）、
 * 三个 `initialAvatar` 生成的头像、`timestamp: '刚刚更新'`，外加一个
 * 「已参与代祷」的 toast —— 而那个 toast 背后只改了本机 state，谁也收不到。
 * ARCHITECTURE_RULES 的 Deprecated 清单里逐条点过名。
 *
 * 真的代祷墙在**祷告室**，有后端（prayer 12 个端点）。这里是那个功能的
 * 假复制品，所以只保留文字示例并说清楚，把人引去真的那一个。
 */
const PRAYER_REQUESTS = [
  { id: '1', title: '为世界和平祷告', content: '求主止息各地的战争与纷争，赐下平安在地上。' },
  { id: '2', title: '为神学院的发展', content: '愿神预备更多的师资与资源，造就合用的工人。' },
  { id: '3', title: '为未得之民', content: '求庄稼的主打发工人出去，收他的庄稼。' },
];

/** 校友圈 ·「代祷事项」：真的代祷墙在祷告室，这里引过去。 */
const PrayerTab: React.FC<{ onOpenPrayerRoom: () => void }> = ({ onOpenPrayerRoom }) => (
  <div className="p-4 space-y-4 animate-fade-in pb-24">
      <div className="px-1 pt-2">
          <h2 className="text-2xl font-bold text-slate-900">国度代祷墙</h2>
          <p className="mt-2 text-[16px] text-slate-600 leading-relaxed">
              若是你们中间有两个人在地上同心合意地求什么事，我在天上的父必为他们成全。（太 18:19）
          </p>
      </div>
      {!features.samples && (
          <div>
              <p className="px-1 text-[16px] text-slate-700 leading-relaxed">
                  代祷墙在祷告室里。进去可以写下代祷事项（可以匿名），也可以为别人代祷。
              </p>
              <button type="button" onClick={onOpenPrayerRoom} className="w-full mt-4 h-12 rounded-full bg-navy-900 text-white font-bold">
                  进入祷告室
              </button>
          </div>
      )}

      {features.samples && <>
      {/* 这三条是写死的示例。说清楚它是什么、这里没有发布通道、
          真的代祷墙在哪儿 —— 不编人数、不摆凭空生成的头像、
          不给一个谁也收不到的「加入代祷」。 */}
      <div
        data-testid="prayer-wall-sample"
        role="status"
        className="p-4 rounded-2xl bg-amber-50 border border-amber-100 text-[12px] text-amber-800 leading-relaxed"
      >
          <p>
              以下三条是 App 内置的示例内容，不是同工们真实发布的代祷事项；
              校友圈这里还没有发布通道。真正的代祷墙在祷告室，
              那里可以发布代祷、也能看到别人发的。
          </p>
          <button
              type="button"
              onClick={onOpenPrayerRoom}
              className="mt-2 inline-flex items-center px-4 rounded-full bg-rose-600 text-white text-[12px] font-bold"
              style={{ minHeight: 44, minWidth: 44, paddingTop: 12, paddingBottom: 12, marginBottom: -6 }}
          >
              去祷告室代祷墙
          </button>
      </div>

      <div className="space-y-4">
          {PRAYER_REQUESTS.map(req => (
              <div key={req.id} className="bg-white rounded-3xl p-6 shadow-sm border border-slate-100 flex flex-col">
                  <h4 className="font-bold text-slate-900 text-[16px] mb-3">{req.title}</h4>
                  <p className="text-xs text-slate-600 leading-relaxed text-justify">{req.content}</p>
              </div>
          ))}
      </div>
      </>}
  </div>
);

export default PrayerTab;
