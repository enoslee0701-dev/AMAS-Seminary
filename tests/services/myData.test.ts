import { describe, it, expect, beforeEach } from 'vitest';
import { localRecordsOf } from '../../services/myData';

describe('导出我的资料', () => {
  beforeEach(() => localStorage.clear());
  it('★ 只有自己的；别人的、归属不明的、登录凭证都不在里面', () => {
    localStorage.setItem('amas_pt_state:user:u1', '{"journal":["我的反思"]}');
    localStorage.setItem('amas_ct_state_v2:u1', '{"v":2}');
    localStorage.setItem('amas_chat_messages:v2:u1:s9', '[]');
    localStorage.setItem('amas_pt_state:user:u12', '{"journal":["别人的反思"]}');
    localStorage.setItem('amas_ct_state_v2:unclaimed:v1', '{"secret":1}');
    localStorage.setItem('amas_access_token', 'TOKEN');
    localStorage.setItem('amas_refresh_token:u1', 'TOKEN');
    const out = localRecordsOf('u1');
    expect(Object.keys(out)).toHaveLength(3);
    expect(out['口袋神学（含反思）']).toEqual({ journal: ['我的反思'] });
    expect(JSON.stringify(out)).not.toMatch(/别人的|secret|TOKEN/);
  });
});
