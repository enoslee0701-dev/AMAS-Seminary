import { describe, it, expect } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

/**
 * docs/ANDROID_BUILD_ENV.md 与 Android 工程实际配置的一致性 —— T-012。
 *
 * 文档写的 AGP / Gradle 版本必须与工程对得上，文档里的命令引用的文件必须存在。
 *
 * Gradle 版本取自 **git 索引**里的 wrapper，而不是工作区文件：
 * 工作区的 `gradle-wrapper.properties` 会被 `gradle wrapper` 任务或 IDE 就地改写
 * （2026-09-15 就被改成过 8.9，低于 AGP 8.13.0 的下限，一跑就失败）。
 * 文档描述的是入库的构建配置；工作区的临时改写不该让文档跟着漂。
 */

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const DOC = fs.readFileSync(path.join(ROOT, 'docs/ANDROID_BUILD_ENV.md'), 'utf8');
const WRAPPER = 'android/gradle/wrapper/gradle-wrapper.properties';

function gradleVersionOf(props: string): string {
  const m = /distributionUrl=.*gradle-([\d.]+)-(?:bin|all)\.zip/.exec(props);
  if (!m) throw new Error(`distributionUrl 里解析不出 Gradle 版本：\n${props}`);
  return m[1];
}

function committedWrapper(): string {
  try {
    return execFileSync('git', ['show', `:${WRAPPER}`], { cwd: ROOT, encoding: 'utf8' });
  } catch {
    return fs.readFileSync(path.join(ROOT, WRAPPER), 'utf8');   // 没有 git 时退回工作区
  }
}

const cmp = (a: string, b: string) => {
  const pa = a.split('.').map(Number); const pb = b.split('.').map(Number);
  for (let i = 0; i < Math.max(pa.length, pb.length); i++) {
    const d = (pa[i] ?? 0) - (pb[i] ?? 0);
    if (d) return d;
  }
  return 0;
};

describe('Android 构建文档 ↔ 工程配置', () => {
  it('★ 文档里的 AGP 版本 = android/build.gradle', () => {
    const agp = /com\.android\.tools\.build:gradle:([\d.]+)/.exec(
      fs.readFileSync(path.join(ROOT, 'android/build.gradle'), 'utf8'))?.[1];
    expect(agp).toBeTruthy();
    expect(DOC).toContain(`| \`android/build.gradle\` | AGP \`${agp}\` |`);
    expect(DOC).toContain(`# AGP ${agp}`);
  });

  it('★ 文档里的 Gradle 版本 = 入库的 wrapper，且不低于文档写的 AGP 下限', () => {
    const committed = gradleVersionOf(committedWrapper());
    expect(DOC).toContain(`| \`gradle-wrapper.properties\` | Gradle \`${committed}\` |`);
    expect(DOC).toMatch(new RegExp(`grep distributionUrl\\s+# gradle-${committed.replace(/\./g, '\\.')}-`));
    const floor = /要求 \*\*Gradle ≥ ([\d.]+)\*\*/.exec(DOC)?.[1];
    expect(floor, '文档要写明 AGP 对 Gradle 的下限').toBeTruthy();
    expect(cmp(committed, floor!)).toBeGreaterThanOrEqual(0);
  });

  it('☐ 文档命令引用的文件与 npm 脚本都存在', () => {
    for (const rel of [
      'android/gradle/wrapper/gradle-wrapper.jar', WRAPPER, 'android/build.gradle', 'android/gradlew.bat',
    ]) {
      expect(fs.existsSync(path.join(ROOT, rel)), rel).toBe(true);
    }
    expect(DOC).toContain('java -classpath gradle/wrapper/gradle-wrapper.jar org.gradle.wrapper.GradleWrapperMain');
    const pkg = JSON.parse(fs.readFileSync(path.join(ROOT, 'package.json'), 'utf8'));
    expect(DOC).toContain('npm run build');
    expect(pkg.scripts.build).toBeTruthy();
  });
});
