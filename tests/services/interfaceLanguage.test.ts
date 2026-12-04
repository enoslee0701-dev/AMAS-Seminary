import { describe, it, expect, beforeEach, vi } from 'vitest';

const flags = { languageSwitch: false };
vi.mock('../../services/features', () => ({ features: { get languageSwitch() { return flags.languageSwitch; } } }));

const boot = async () => {
  vi.resetModules();
  return (await import('../../i18n')).default.language;
};

beforeEach(() => { localStorage.clear(); flags.languageSwitch = false; });

describe('界面语言', () => {
  it('英文没翻完之前一律中文：系统是英文、以前切过英文，都不会中英混排', async () => {
    vi.spyOn(navigator, 'language', 'get').mockReturnValue('en-US');
    expect(await boot()).toBe('zh-CN');
    localStorage.setItem('amas_lang', 'en');
    expect(await boot()).toBe('zh-CN');
  });

  it('开关打开后，照用户选的来', async () => {
    flags.languageSwitch = true;
    localStorage.setItem('amas_lang', 'en');
    expect(await boot()).toBe('en');
  });
});
