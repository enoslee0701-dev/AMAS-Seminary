/**
 * 类名只能写完整的字符串：构建时按源码里出现的字面量生成样式，
 * `bg-${color}-500` 这种拼出来的类名不会有样式。
 *
 * @type {import('tailwindcss').Config}
 */
export default {
  content: ['./index.html', './*.{ts,tsx}', './{components,services,content,i18n}/**/*.{ts,tsx}'],
};
