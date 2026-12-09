/**
 * 类名只能写完整的字符串：构建时按源码里出现的字面量生成样式，
 * `bg-${color}-500` 这种拼出来的类名不会有样式。
 *
 * 颜色全部来自 styles/theme.mjs：按背景 / 文字 / 边框分开取 CSS 变量，深色模式只换变量。
 *
 * @type {import('tailwindcss').Config}
 */
import plugin from 'tailwindcss/plugin.js';
import { cssVariables, tailwindTheme } from './styles/theme.mjs';

const vars = cssVariables();

export default {
  content: ['./index.html', './*.{ts,tsx}', './{components,services,content,i18n}/**/*.{ts,tsx}'],
  darkMode: ['selector', '[data-theme="dark"]'],
  theme: tailwindTheme(),
  plugins: [
    plugin(({ addBase }) => {
      addBase({ ':root': vars.light, ':root[data-theme="dark"]': vars.dark });
    }),
  ],
};
