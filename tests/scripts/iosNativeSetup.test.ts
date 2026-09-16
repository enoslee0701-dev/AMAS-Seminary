import { describe, it, expect } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { RECOVERY_SCHEME, RECOVERY_HOST, RECOVERY_PATH } from '../../services/recoveryDeepLink';

/**
 * iOS 原生工程与 JS 侧的一致性 —— 没有 Xcode 也能查的那部分。
 *
 * 两件在本机（2026-09-16，Mac、无 Xcode）实测发现的事：
 *
 * 1. `ios/App/CapApp-SPM/Package.swift` 自 2026-08-13 首次提交后再没重新生成过，
 *    **漏了 `@capacitor/app`** —— 而 iOS 的 recovery 深链全靠它的
 *    `appUrlOpen` / `getLaunchUrl`（services/recoveryDeepLink.ts）。
 *    插件没被链接，装了 Xcode 也是白build。`npx cap sync ios` 会把它补回来。
 * 2. `ios/App/App/Info.plist` **没有 `CFBundleURLTypes`**：`amas-seminary://` 这个
 *    scheme 在 iOS 上从未注册，系统根本不会把链接交给 App。
 *    Android 侧一直有对应的 intent-filter，文档（docs/AUTH_DEEP_LINK_SETUP.md）也给了
 *    iOS 片段，只是没人贴进去。
 *
 * 单一事实源是 `services/recoveryDeepLink.ts` 的三个常量，原生两端都必须跟它一致。
 */

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const read = (rel: string) => fs.readFileSync(path.join(ROOT, rel), 'utf8');

const PLIST = 'ios/App/App/Info.plist';
const PACKAGE_SWIFT = 'ios/App/CapApp-SPM/Package.swift';
const MANIFEST = 'android/app/src/main/AndroidManifest.xml';

/** package.json 里带原生实现的 Capacitor 插件（core / cli / 平台包不算）。 */
function nativePlugins(): string[] {
  const pkg = JSON.parse(read('package.json'));
  return Object.keys({ ...pkg.dependencies, ...pkg.devDependencies })
    .filter(d => d.startsWith('@capacitor/'))
    .filter(d => !['@capacitor/core', '@capacitor/cli', '@capacitor/ios', '@capacitor/android'].includes(d))
    .filter(d => fs.existsSync(path.join(ROOT, 'node_modules', d, 'Package.swift')));
}

describe('iOS 原生工程与 JS 侧一致（无需 Xcode）', () => {
  it('★ Package.swift 含每一个有 iOS 原生实现的 Capacitor 插件', () => {
    const swift = read(PACKAGE_SWIFT);
    const missing = nativePlugins().filter(dep => !swift.includes(`path: "../../../node_modules/${dep}"`));
    expect(missing, `Package.swift 缺这些插件（跑 npx cap sync ios 补齐）：${missing.join(', ')}`).toEqual([]);
    expect(nativePlugins().length).toBeGreaterThan(0);
  });

  it('★ Info.plist 注册了 recovery 的 custom scheme', () => {
    const plist = read(PLIST);
    expect(plist).toContain('CFBundleURLTypes');
    expect(plist).toContain(`<string>${RECOVERY_SCHEME}</string>`);
  });

  it('☐ Info.plist 保留麦克风用途说明与后台音频', () => {
    const plist = read(PLIST);
    expect(plist).toContain('NSMicrophoneUsageDescription');
    expect(plist).toMatch(/UIBackgroundModes[\s\S]*?<string>audio<\/string>/);
  });

  it('☐ Android 侧仍是精确的 scheme + host + path（两端口径一致）', () => {
    const manifest = read(MANIFEST);
    expect(manifest).toContain(`android:scheme="${RECOVERY_SCHEME}"`);
    expect(manifest).toContain(`android:host="${RECOVERY_HOST}"`);
    expect(manifest).toContain(`android:path="${RECOVERY_PATH}"`);
    expect(manifest, '不许用 pathPrefix —— /recovery-anything 也会命中').not.toContain('android:pathPrefix');
  });
});
