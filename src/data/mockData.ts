// Re-export hub for mock data.
//
// Editorial content (courses, library, community, home sections) lives in
// Markdown+frontmatter files under /content and is loaded via the loader
// module below. This file keeps only the small, code-adjacent CONFIG that
// doesn't benefit from being editable as prose:
//   - tabs
//   - modules
//   - courseCategories
//   - defaultProfile
//
// All other exports are forwarded from ./content so consumers keep the
// original public API of this module unchanged.

import type {
  CourseCategory,
  ProfileState,
  RecoveryModule,
  TabKey,
} from '../types/app';

export {
  courses,
  libraryResources,
  communityContacts,
  communityPosts,
  communityConversations,
  communityNotifications,
  communityChatMessages,
  communityVoiceRooms,
  homeAnnouncements,
  homeAnnouncementDetails,
  homeAnnouncementArchive,
  homeDigitalHighlights,
  homeAcademyTracks,
  homeAdmissionGuide,
  homeDigitalPrograms,
  homeDigitalSchedule,
  homeOverviewSections,
  homeVisionPoints,
  homeQuickEntries,
  rebuildMilestones,
} from './content';

export const tabs: Array<{ key: TabKey; label: string; subtitle: string }> = [
  { key: 'home', label: '首页', subtitle: '产品主线' },
  { key: 'courses', label: '课程', subtitle: '首个重建模块' },
  { key: 'community', label: '校友圈', subtitle: '次级恢复' },
  { key: 'library', label: '图书馆', subtitle: '资源模块' },
  { key: 'profile', label: '我的', subtitle: '资料与进度' },
];

export const modules: RecoveryModule[] = [
  {
    id: 'shell',
    title: '应用框架',
    status: 'rebuild',
    summary: '新源码入口、底部导航、恢复快照入口和本地持久化骨架已经建立。',
  },
  {
    id: 'courses',
    title: '课程系统',
    status: 'rebuild',
    summary: '课程列表、详情结构和学习目录已开始重建，下一步恢复学习进度和上传链路。',
  },
  {
    id: 'community',
    title: '校友圈',
    status: 'rebuild',
    summary: '校友圈已从占位页进入源码页，接下来继续恢复通知、通讯录和聊天入口。',
  },
  {
    id: 'library',
    title: '图书馆',
    status: 'rebuild',
    summary: '图书馆开始从占位页恢复为真实资源页，先重建检索、精选资源和收藏入口。',
  },
  {
    id: 'profile',
    title: '个人中心',
    status: 'rebuild',
    summary: '个人中心开始消费课程学习记录，后续会继续接资料和后端同步。',
  },
];

export const courseCategories: Array<{ key: CourseCategory; label: string }> = [
  { key: 'all', label: '全部' },
  { key: 'mission', label: '宣教神学' },
  { key: 'bible', label: '圣经神学' },
  { key: 'pastoral', label: '实践神学' },
  { key: 'leadership', label: '教会领导' },
];

export const defaultProfile: ProfileState = {
  name: 'AMAS 学员',
  role: '亚洲宣教神学院 学员',
  bio: '当前以源码恢复为主线，先稳定课程、校友圈和个人中心的状态层，再继续恢复聊天、通知和图书馆业务。',
  email: 'student@amas.local',
  location: 'Bangkok',
};
