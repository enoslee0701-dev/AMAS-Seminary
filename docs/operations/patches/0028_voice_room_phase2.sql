-- ============================================================================
-- 0028_voice_room_phase2.sql — 语音房 2.0 第 2 期的五张表（2026-12-10 P2-10 补第五张：代祷已蒙应允）
--
-- ★ STATUS: PROPOSED PATCH — 未在任何库执行
--   2026-12-10 Enos 批准第 2 期建表（「按你说的定」，见 docs/csc/decisions-2026-12-10-voice.md）。
--   执行由 Enos 手动：审查后移动到 amas-website/supabase/migrations/ 再执行。CSC 不执行任何 SQL。
--
-- 来源：docs/voice-rooms/VOICE_ROOMS_V2_SPEC.md 附录 D。与草案相比的改动：
--   - app_room_reports 增加 detail（举报时的一句补充，≤140 字）；kind / reason / status 加 check。
--   - 身份列外键到 public.profiles(id)，与 app_room_members 同一口径（Supabase UUID）。
--   - 每张表加查询用的索引。
--
-- 后端用到的：
--   app_room_reports / app_room_bans  → backend/src/staging/roomSafetyStore.ts（已写，表没建时接口回 503 NOT_READY）
--   app_room_profiles / app_room_schedules → P2-09 / P2-07 已接上（房间资料持久化、预约）
--   app_prayer_share_states → P2-10（代祷「已蒙应允」/「已归档」；backend/src/staging/prayerAnswerStore.ts）
--     不改原有的 app_prayer_shares，另建一张小表；没有行 = 代祷中。
--
-- ⚠ 需审查的一节：最后的「访问控制」。
--   五张表只给后端（service_role）读写，App 不直连。所以开 RLS、不建任何 policy，并收回 anon / authenticated 的表权限。
--   这是权限改动，按规则由 Enos / 审查者确认后再执行。
-- ============================================================================

begin;

-- 房间资料（标题 / 主题 / 形式 / 公告 / 安全模式）
create table if not exists public.app_room_profiles (
  room_id      text primary key references public.app_rooms(id) on delete cascade,
  theme        text not null,
  -- 2026-12-10 P2-09 改：形式可以不选（与大厅登记一致），故允许 null；补 listed（主持选的「在大厅显示」）
  format       text,
  title        text not null check (char_length(title) between 1 and 40),
  announcement text check (announcement is null or char_length(announcement) <= 200),
  listed       boolean not null default true,
  safety_mode  boolean not null default false,
  updated_by   uuid not null references public.profiles(id) on delete cascade,
  updated_at   timestamptz not null default now()
);

-- 预约
create table if not exists public.app_room_schedules (
  id         uuid primary key default gen_random_uuid(),
  room_id    text not null references public.app_rooms(id) on delete cascade,
  starts_at  timestamptz not null,
  title      text not null check (char_length(title) between 1 and 40),
  -- 2026-12-10 P2-07 补：主题（大厅按主题筛）+ 要不要在大厅「即将开始」显示（宣教分享由后端强制 false）
  theme      text not null,
  listed     boolean not null default true,
  created_by uuid not null references public.profiles(id) on delete cascade,
  created_at timestamptz not null default now()
);
create index if not exists idx_app_room_schedules_room on public.app_room_schedules(room_id, starts_at);
create index if not exists idx_app_room_schedules_listed on public.app_room_schedules(starts_at) where listed;

-- 举报（语音 / 公屏 / 提问 / 其他）
-- id 用 text：与 app_prayer_share_reports 一样，由后端生成（crypto.randomBytes(9).toString('hex')）。
create table if not exists public.app_room_reports (
  id               text primary key,
  room_id          text not null references public.app_rooms(id) on delete cascade,
  target_user_id   uuid not null references public.profiles(id) on delete cascade,
  reporter_user_id uuid not null references public.profiles(id) on delete cascade,
  kind             text not null check (kind in ('voice', 'chat', 'question', 'other')),
  reason           text not null check (reason in ('harassment', 'spam', 'unsafe', 'impersonation', 'other')),
  detail           text check (detail is null or char_length(detail) <= 140),
  status           text not null default 'open' check (status in ('open', 'reviewed', 'dismissed')),
  created_at       timestamptz not null default now(),
  unique (room_id, target_user_id, reporter_user_id)
);
create index if not exists idx_app_room_reports_room on public.app_room_reports(room_id, created_at desc);

-- 房间黑名单（until 为空 = 一直有效，直到主持解除）
create table if not exists public.app_room_bans (
  room_id    text not null references public.app_rooms(id) on delete cascade,
  user_id    uuid not null references public.profiles(id) on delete cascade,
  banned_by  uuid not null references public.profiles(id) on delete cascade,
  until      timestamptz,
  created_at timestamptz not null default now(),
  primary key (room_id, user_id)
);

-- 代祷状态（已蒙应允 / 已归档）。一条代祷最多一行；代祷删了这行跟着删。
create table if not exists public.app_prayer_share_states (
  share_id    text primary key references public.app_prayer_shares(id) on delete cascade,
  room_id     text not null references public.app_rooms(id) on delete cascade,
  answered_at timestamptz,
  answer_note text check (answer_note is null or char_length(answer_note) <= 140),
  archived_at timestamptz,
  updated_by  uuid references public.profiles(id) on delete set null,
  updated_at  timestamptz not null default now()
);
create index if not exists idx_app_prayer_share_states_room on public.app_prayer_share_states(room_id);

-- ── 访问控制（⚠ 需审查）────────────────────────────────────────────────────
alter table public.app_room_profiles  enable row level security;
alter table public.app_room_schedules enable row level security;
alter table public.app_room_reports   enable row level security;
alter table public.app_room_bans      enable row level security;
alter table public.app_prayer_share_states enable row level security;
revoke all on table public.app_room_profiles, public.app_room_schedules,
                    public.app_room_reports, public.app_room_bans,
                    public.app_prayer_share_states
  from anon, authenticated;

commit;
