// @vitest-environment happy-dom
/**
 * 课程分享链接要真的能打开那门课（方案 S0-12）。
 * 改之前分享的是 window.location.href：安装包里是 capacitor://localhost，别人打不开；
 * 网页上是首页地址，打开也进不到这门课。
 */
import { afterEach, describe, expect, it } from 'vitest';
import { courseLink, takeLinkedCourseId } from '../../services/courseLink';

afterEach(() => {
  delete (window as any).Capacitor;
  window.history.replaceState(null, '', '/');
});

describe('课程链接', () => {
  it('★ 打开链接能取回同一门课，而且只取一次', () => {
    const link = courseLink('c 1/希腊语')!;
    const url = new URL(link);
    window.history.replaceState(null, '', url.pathname + url.search);
    expect(takeLinkedCourseId()).toBe('c 1/希腊语');
    expect(takeLinkedCourseId()).toBeNull();
  });

  it('★ 在安装包里没有能给别人打开的地址，就不给链接', () => {
    (window as any).Capacitor = { isNativePlatform: () => true };
    expect(courseLink('c1')).toBeNull();
  });
});
