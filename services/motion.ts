/** 手机里打开了「减弱动态效果」：不自动轮播，滚动直接到位。CSS 动画在 styles/app.css 里统一关掉。 */
export const prefersReducedMotion = (): boolean =>
  typeof window !== 'undefined' && Boolean(window.matchMedia?.('(prefers-reduced-motion: reduce)').matches);

export const scrollBehavior = (): ScrollBehavior => (prefersReducedMotion() ? 'auto' : 'smooth');
