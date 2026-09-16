import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import React, { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import FriendRequestsModal from '../../../components/community/FriendRequestsModal';

/**
 * C-013 · 好友申请：没问到 ≠ 没有。
 *
 * `listIncoming` / `listOutgoing` 失败（没配后端、断网、5xx）时都返回 `[]`，
 * 弹窗于是写着「暂无待处理的好友申请」「你还没有发出过好友申请」——
 * 可能正有人在等你确认。`listFriends` 早就改成带原因返回了，这两条是漏网的。
 *
 * 合同：取不到就说取不到，并给一条重新加载的路；服务端真答复了空才说「暂无」。
 */

const EMPTY_IN = '暂无待处理的好友申请';
const EMPTY_OUT = '你还没有发出过好友申请';
const FAILED = '没能取到好友申请';

let host: HTMLDivElement;
let root: Root;

const render = (props: Partial<React.ComponentProps<typeof FriendRequestsModal>> = {}) => {
  act(() => {
    root.render(
      <FriendRequestsModal
        open
        incoming={[]}
        outgoing={[]}
        tab="incoming"
        onTabChange={() => {}}
        busyIds={new Set<string>()}
        onClose={() => {}}
        onAccept={() => {}}
        onReject={() => {}}
        onCancel={() => {}}
        {...props}
      />,
    );
  });
};
const text = () => document.body.textContent || '';
const button = (t: string) => [...document.querySelectorAll('button')].find(b => (b.textContent || '').trim() === t);

beforeEach(() => {
  host = document.createElement('div');
  document.body.appendChild(host);
  root = createRoot(host);
});
afterEach(() => {
  act(() => root.unmount());
  host.remove();
  document.body.innerHTML = '';
});

describe('C-013 · 好友申请列表取不到时', () => {
  it('★ 收到的：说没能取到，不说「暂无」，并给重新加载', () => {
    const onRetry = vi.fn();
    render({ loadFailed: true, onRetry });
    expect(text()).toContain(FAILED);
    expect(text()).not.toContain(EMPTY_IN);
    const retry = button('重新加载');
    expect(retry).toBeDefined();
    act(() => { retry!.dispatchEvent(new MouseEvent('click', { bubbles: true })); });
    expect(onRetry).toHaveBeenCalledTimes(1);
  });

  it('★ 我发出的：同样不说「还没有发出过」', () => {
    render({ loadFailed: true, tab: 'outgoing' });
    expect(text()).toContain(FAILED);
    expect(text()).not.toContain(EMPTY_OUT);
  });

  it('☐ 取到了空清单：照常说「暂无」，不给重新加载', () => {
    render({ loadFailed: false });
    expect(text()).toContain(EMPTY_IN);
    expect(text()).not.toContain(FAILED);
    expect(button('重新加载')).toBeUndefined();
  });

  it('☐ 取到了内容：既不说空也不说失败', () => {
    render({
      loadFailed: false,
      incoming: [{ id: 'r1', fromUserId: 'u2', fromUserName: '同工', fromUserRole: 'student', fromUserAvatar: null, createdAt: 1 } as any],
    });
    expect(text()).toContain('同工');
    expect(text()).not.toContain(EMPTY_IN);
    expect(text()).not.toContain(FAILED);
  });
});
