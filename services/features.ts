/**
 * 哪些功能对用户开放。**全 App 只在这里决定**，页面不自己读环境变量。
 *
 * 依据：《AMAS App 全面审查与完善方案》第七节。Enos 还没答复的项按方案推荐执行，
 * 想改主意只要设对应的构建变量，不用改代码。
 *
 *   chat            好友 / 群聊天。消息只存在本机、对方收不到，接通之前正式版收起。
 *   samples         内置的示例动态 / 会话 / 联系人 / 代祷。正式版一条都不出现，没有内容就说「暂无」。
 *   aiPastor        祷告室 AI 语音牧师。等学院定下 AI 政策和教义边界再开。
 *   adminShortcut   登录页的管理员快捷入口，只给开发用。
 *   languageSwitch  英文还没翻完，切过去会中英混排。
 *   passwordChange  App 内改密码。后端的旧端点已经移除，新的还没接，正式版先收起表单。
 *   courseEditing   在 App 里改课程目录。目录由官网一侧管理（D-43），App 的写入一律被拒绝。
 *   privacyToggles  隐私开关（谁能看资料、私信……）。服务器还没有对应的规则，拨了不起作用，正式版先收起。
 *
 * chat / samples / adminShortcut 在开发模式（vite dev）默认打开，便于继续开发和跑回归脚本。
 */

const env = (): Record<string, unknown> =>
  (import.meta as unknown as { env?: Record<string, unknown> }).env ?? {};

const isDev = (): boolean => env().DEV === true;

function flag(name: string, fallback: boolean): boolean {
  const raw = String(env()[name] ?? '').trim().toLowerCase();
  if (raw === 'true' || raw === '1') return true;
  if (raw === 'false' || raw === '0') return false;
  return fallback;
}

export const features = {
  get chat() { return flag('VITE_CHAT_ENABLED', isDev()); },
  get samples() { return flag('VITE_SAMPLE_CONTENT', isDev()); },
  get aiPastor() { return flag('VITE_AI_PASTOR_ENABLED', false); },
  get adminShortcut() { return isDev() && flag('VITE_ADMIN_SHORTCUT', true); },
  get passwordChange() { return flag('VITE_PASSWORD_CHANGE', isDev()); },
  get courseEditing() { return flag('VITE_COURSE_EDITING', isDev()); },
  get privacyToggles() { return flag('VITE_PRIVACY_TOGGLES', isDev()); },
  get languageSwitch() { return flag('VITE_LANGUAGE_SWITCH', false); },
};
