
import { Course, TheologyCategory, Post, UserProfile, NewsItem, AcademicLevel } from './types';
import { initialAvatar } from './services/imageFallback';
import { STOCK_PHOTOS } from './services/stockPhotos';
import { OFFICIAL_CATALOG } from './services/catalog';

export const APP_NAME = "AMAS";
// Updated to Deep Blue / Academic Navy Palette
export const AMAS_COLOR_PRIMARY = "blue-900"; 
export const AMAS_COLOR_ACCENT = "blue-800";
export const AMAS_BG_GRADIENT = "from-blue-900 to-blue-700";

export const MOCK_USER: UserProfile = {
  id: 'u1',
  name: '张神学生',
  // Was picsum.photos/random=user — offline-blocked in mainland China.
  // Generates a deterministic initial-circle avatar keyed off the user id.
  avatar: initialAvatar('u1', '张神学生'),
  // Locally bundled photo (public/images/stock) — full fidelity, offline-safe.
  backgroundImage: STOCK_PHOTOS.worship,
  degree: 'M.Div',
  studentId: '20230045',
  streakDays: 14,
  totalHours: 128,
  coursesCompleted: 3,
  bio: '“我在这里，请差遣我。” (赛 6:8) - 愿为主的福音奔跑。',
  email: 'sample.student@example.invalid',
  phone: '+852 9123 4567',
  role: 'admin'
};

// Mock announcement dates are computed relative to "now" so the demo-mode
// fallback list never looks months stale. Format stays YYYY-MM-DD (consumed by
// AnnouncementsView's date <input> and its new Date(date) sort).
const daysAgo = (n: number): string => {
  const d = new Date();
  d.setDate(d.getDate() - n);
  return d.toISOString().slice(0, 10);
};

export const MOCK_NEWS: NewsItem[] = [
  {
    id: 'n1',
    title: '2026年春季学期选课通知',
    date: daysAgo(4),
    type: 'Notice',
    content: '各位同学：\n\n2026年春季学期的选课工作即将开始。请大家在下周一（11月1日）上午9:00准时登录教务系统进行选课。本次学期新增了多门实务宣教课程，由于名额有限，请大家提前规划好学习路径。如有疑问，请咨询教务处。'
  },
  { 
    id: 'n2',
    title: '全球宣教大会 - 线上直播',
    date: daysAgo(1),
    type: 'Event',
    content: '哈利路亚！本年度全球宣教大会将于下月举行。由于部分地区交通限制，本次大会将通过Zoom和学院官网进行同步直播。届时将有来自15个国家的宣教工场前线报告，请各位师生积极参与代祷与学习。'
  },
  { 
    id: 'n3',
    title: '图书馆新资源：早期教父著作集',
    date: daysAgo(8),
    type: 'Notice',
    content: '图书馆近日引进了全套《早期教父著作精选集》（中英对照版）。这套资源对研究教会历史与教义发展具有极高价值。目前已完成电子化整理，同学们可以通过图书馆系统在线阅读或借阅纸质版。'
  },
];

// 离线/首装课程目录：由官方目录（services/catalog.ts，67 门）生成；联网后以后端课程库为准。
const CATEGORY_THUMBS: Record<TheologyCategory, string[]> = {
  [TheologyCategory.NT]: [STOCK_PHOTOS.bibleLight, STOCK_PHOTOS.books, STOCK_PHOTOS.bibleOpen, STOCK_PHOTOS.bibleMap],
  [TheologyCategory.OT]: [STOCK_PHOTOS.mountain, STOCK_PHOTOS.dramaticSky],
  [TheologyCategory.BIBLE_BASICS]: [STOCK_PHOTOS.bibleOpen, STOCK_PHOTOS.libraryBooks],
  [TheologyCategory.THEOLOGY]: [STOCK_PHOTOS.libraryBooks, STOCK_PHOTOS.books],
  [TheologyCategory.PRACTICAL]: [STOCK_PHOTOS.christianLife, STOCK_PHOTOS.discipleship, STOCK_PHOTOS.prayer, STOCK_PHOTOS.worship],
  [TheologyCategory.HISTORY]: [STOCK_PHOTOS.bibleMap, STOCK_PHOTOS.mountain],
  [TheologyCategory.LANGUAGE]: [STOCK_PHOTOS.books, STOCK_PHOTOS.libraryBooks],
};
export const MOCK_COURSES: Course[] = OFFICIAL_CATALOG.map((c, i) => ({
  id: c.id,
  title: c.title,
  instructor: c.instructor ?? 'AMAS 教务组',
  category: c.category,
  level: c.level,
  thumbnail: CATEGORY_THUMBS[c.category][i % CATEGORY_THUMBS[c.category].length],
  progress: 0,
  totalLessons: c.totalLessons ?? 0,
  completedLessons: 0,
}));

export const MOCK_POSTS: Post[] = [
  {
    id: 'p1',
    userId: 'u2',
    userName: '林恩典',
    userAvatar: initialAvatar('u2', '林恩典'),
    content: '今早灵修读到诗篇23篇，“他使我的灵魂苏醒”。在期末考试的压力中，感谢神赐下的平安。',
    image: STOCK_PHOTOS.study,
    timestamp: '2小时前',
    likes: 24,
    comments: 5,
    likedByMe: true,
  },
  {
    id: 'p2',
    userId: 'u3',
    userName: '张彼得',
    userAvatar: initialAvatar('u3', '张彼得'),
    content: '明晚有谁想一起复习《系统神学II》吗？我们可以开个线上会议室。',
    timestamp: '4小时前',
    likes: 8,
    comments: 12,
    likedByMe: false,
  },
];
