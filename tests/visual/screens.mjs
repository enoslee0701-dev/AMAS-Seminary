/**
 * tour.mjs 要打开的每一屏，以及怎么点过去。
 *
 * 每屏都从冷启动开始：塞会话 → 刷新 → 点掉启动页 → 按 steps 一步步点。
 *   { tab: '课程' }        点底部标签（按可见文字全等）
 *   { click: '正则' }      点文字或读屏名称匹配的按钮 / 链接，取文字最短的那个
 *   { scroll: 800 }        把最高的那个滚动容器滚到这个位置
 *   { wait: 500 }
 * session：'student'（默认）/ 'admin' / null（未登录）。
 */
const TAB = (t) => ({ tab: t });
const CLICK = (c, after) => ({ click: c, after });

export const SCREENS = [
  { name: 'splash', session: null, keepSplash: true },
  { name: 'login', session: null },
  { name: 'register', session: null, steps: [CLICK('^注册$')] },

  { name: 'home', steps: [] },
  { name: 'home-2', steps: [{ scroll: 900 }] },
  { name: 'home-3', steps: [{ scroll: 1800 }] },
  { name: 'search', steps: [CLICK('^搜索$')] },
  { name: 'college', steps: [CLICK('^了解学校')] },
  { name: 'announcements', steps: [CLICK('^最新公告')] },
  { name: 'trial', steps: [CLICK('^课程试听')] },
  { name: 'course-path', steps: [CLICK('^学士课程系统学习')] },
  { name: 'custom-theology', steps: [CLICK('^定制化神学发现')] },
  { name: 'ai-service', steps: [CLICK('^客服咨询')] },

  { name: 'courses', steps: [TAB('课程')] },
  { name: 'courses-2', steps: [TAB('课程'), { scroll: 900 }] },
  { name: 'my-learning', steps: [TAB('课程'), CLICK('^我的学习$')] },
  { name: 'course-detail', steps: [TAB('课程'), CLICK('^打开课程四福音概论$')] },
  { name: 'pocket', steps: [TAB('课程'), CLICK('^每日更新口袋神学')] },
  { name: 'pocket-home', steps: [TAB('课程'), CLICK('^每日更新口袋神学'), CLICK('^先到处看看$')] },
  { name: 'pocket-lesson', steps: [TAB('课程'), CLICK('^每日更新口袋神学'), CLICK('^先到处看看$'), CLICK('^今日推荐')] },
  { name: 'pocket-map', steps: [TAB('课程'), CLICK('^每日更新口袋神学'), CLICK('^先到处看看$'), CLICK('^信仰成长地图')] },
  { name: 'pocket-glossary', steps: [TAB('课程'), CLICK('^每日更新口袋神学'), CLICK('^先到处看看$'), CLICK('^神学词典$')] },
  { name: 'quiz', steps: [TAB('我的'), CLICK('^开始评估$'), CLICK('^开始$')] },
  { name: 'admin-profile', session: 'admin', steps: [TAB('我的')] },
  { name: 'admin-forms', session: 'admin', steps: [TAB('我的'), CLICK('^收到的表单')] },

  { name: 'community', steps: [TAB('校友圈')] },
  { name: 'feed', steps: [TAB('校友圈'), CLICK('^校友动态$')] },
  { name: 'prayers', steps: [TAB('校友圈'), CLICK('^代祷事项$')] },
  { name: 'contacts', steps: [TAB('校友圈'), CLICK('^通讯录$')] },
  { name: 'room-list', steps: [TAB('校友圈'), CLICK('^祷告室')] },

  { name: 'library', steps: [TAB('图书馆')] },
  { name: 'library-ai', steps: [TAB('图书馆'), CLICK('^AI神学助教$')] },
  { name: 'book', steps: [TAB('图书馆'), CLICK('^系统神学\\(Grudem\\)')] },

  { name: 'profile', steps: [TAB('我的')] },
  { name: 'profile-2', steps: [TAB('我的'), { scroll: 900 }] },
  { name: 'settings', steps: [TAB('我的'), CLICK('^设置$')] },
  { name: 'edit-profile', steps: [TAB('我的'), CLICK('^编辑资料$')] },
  { name: 'christian-profile', steps: [TAB('我的'), CLICK('^开始评估$')] },
  { name: 'cooperation', steps: [TAB('我的'), CLICK('^招生合作')] },
];
