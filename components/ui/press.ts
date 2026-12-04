import type React from 'react';

/**
 * 卡片这类不方便换成 <button> 的可点区域：键盘能到、回车和空格能按、读屏念得出能点。
 * 用法：<div {...press(() => open(id))} className="…">
 */
export const press = (onPress: (e: React.SyntheticEvent) => void) => ({
  role: 'button' as const,
  tabIndex: 0,
  onClick: onPress,
  onKeyDown: (e: React.KeyboardEvent) => {
    if (e.target !== e.currentTarget || (e.key !== 'Enter' && e.key !== ' ')) return;
    e.preventDefault();
    onPress(e);
  },
});
