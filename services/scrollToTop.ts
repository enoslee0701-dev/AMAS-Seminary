/** 换到一个新页面时回到顶部。在滚的有时是文档，有时是 <main>，两个都归零。 */
export function scrollToTop(): void {
  window.scrollTo(0, 0);
  if (document.scrollingElement) document.scrollingElement.scrollTop = 0;
  document.querySelectorAll('main').forEach(el => { el.scrollTop = 0; });
}
