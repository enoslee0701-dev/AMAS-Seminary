import type { ReactNode } from 'react';
import type { VoiceRoom } from '../../types/app';

// ---- Inline SVG icons (1.5px stroke, Lucide-inspired) --------------------

export const MicBroadcastIcon = () => (
  <svg viewBox="0 0 24 24" width="22" height="22" aria-hidden="true">
    <rect x="9" y="3" width="6" height="11" rx="3" fill="none" stroke="currentColor" strokeWidth="1.5" />
    <path d="M5 11a7 7 0 0 0 14 0M12 18v3M8 21h8" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" />
  </svg>
);

export const GlobeIcon = () => (
  <svg viewBox="0 0 24 24" width="22" height="22" aria-hidden="true">
    <circle cx="12" cy="12" r="9" fill="none" stroke="currentColor" strokeWidth="1.5" />
    <path d="M3 12h18M12 3c2.8 3 2.8 15 0 18M12 3c-2.8 3-2.8 15 0 18" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" />
  </svg>
);

export const PrayingHandsIcon = () => (
  <svg viewBox="0 0 24 24" width="22" height="22" aria-hidden="true">
    <path d="M10 3 8 11c-.3 1.4-1.5 2-3 2v5c0 1.7 1.3 3 3 3h3l2-7V3a1 1 0 0 0-3 0Zm4 0v14l2 3h3a3 3 0 0 0 3-3v-5c-1.5 0-2.7-.6-3-2L17 3a1 1 0 0 0-3 0Z" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinejoin="round" />
  </svg>
);

export const UsersIcon = () => (
  <svg viewBox="0 0 24 24" width="22" height="22" aria-hidden="true">
    <circle cx="9" cy="8" r="3.2" fill="none" stroke="currentColor" strokeWidth="1.5" />
    <circle cx="17" cy="9.5" r="2.4" fill="none" stroke="currentColor" strokeWidth="1.5" />
    <path d="M3 19c0-3 2.7-5 6-5s6 2 6 5M14.5 19c.1-1.8 1-3.3 2.5-4 1.9 0 4 1.4 4 4" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" />
  </svg>
);

export const PlusIcon = () => (
  <svg viewBox="0 0 24 24" width="28" height="28" aria-hidden="true">
    <path d="M12 5v14M5 12h14" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" />
  </svg>
);

export const ArrowRightIcon = () => (
  <svg viewBox="0 0 24 24" width="16" height="16" aria-hidden="true">
    <path d="M5 12h14m-5-6 6 6-6 6" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
  </svg>
);

export const ChevronRightIcon = () => (
  <svg viewBox="0 0 24 24" width="16" height="16" aria-hidden="true">
    <path d="m9 6 6 6-6 6" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
  </svg>
);

const RoomPrayerIcon = () => (
  <svg viewBox="0 0 24 24" width="26" height="26" aria-hidden="true">
    <path d="M10 3 8.5 11c-.3 1.4-1.5 2-3 2v4a3 3 0 0 0 3 3h3.5l2-7V3a1 1 0 0 0-4 0Zm4 0v13l2 4h3.5a3 3 0 0 0 3-3v-4c-1.5 0-2.7-.6-3-2L17 3a1 1 0 0 0-3 0Z" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinejoin="round" />
  </svg>
);

const RoomMusicIcon = () => (
  <svg viewBox="0 0 24 24" width="26" height="26" aria-hidden="true">
    <path d="M9 18V6l10-2v12" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" />
    <circle cx="7" cy="18" r="2.2" fill="none" stroke="currentColor" strokeWidth="1.5" />
    <circle cx="17" cy="16" r="2.2" fill="none" stroke="currentColor" strokeWidth="1.5" />
  </svg>
);

const RoomBookIcon = () => (
  <svg viewBox="0 0 24 24" width="26" height="26" aria-hidden="true">
    <path d="M12 6.5C10 5 7.5 4.5 4 4.5v13c3.5 0 6 .5 8 2m0-15c2-1.5 4.5-2 8-2v13c-3.5 0-6 .5-8 2m0-15v15" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" />
  </svg>
);

const RoomMegaphoneIcon = () => (
  <svg viewBox="0 0 24 24" width="26" height="26" aria-hidden="true">
    <path d="M4 10v4l12 6V4Zm12 0h3a2 2 0 0 1 0 4h-3M7 14v3a2 2 0 0 0 4 0v-1.5" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" />
  </svg>
);

const RoomTeacupIcon = () => (
  <svg viewBox="0 0 24 24" width="26" height="26" aria-hidden="true">
    <path d="M4 7h13v7a5 5 0 0 1-5 5H9a5 5 0 0 1-5-5V7Zm13 2h2a2.5 2.5 0 0 1 0 5h-2M6 3v2M10 3v2M14 3v2" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" />
  </svg>
);

// ---- Room tile mapping ----------------------------------------------------
// Covers the 4-room dataset today (and is robust to the 5-room iOS layout).

export type RoomVariant = 'prayer' | 'praise' | 'bible' | 'preach' | 'fellowship';

export const variantIcon: Record<RoomVariant, ReactNode> = {
  prayer: <RoomPrayerIcon />,
  praise: <RoomMusicIcon />,
  bible: <RoomBookIcon />,
  preach: <RoomMegaphoneIcon />,
  fellowship: <RoomTeacupIcon />,
};

export function resolveRoomVariant(room: VoiceRoom, index: number): RoomVariant {
  const id = room.id.toLowerCase();
  const t = room.title;
  if (id.includes('prayer') || t.includes('祷告') || t.includes('代祷')) return 'prayer';
  if (id.includes('praise') || t.includes('赞美') || t.includes('敬拜')) return 'praise';
  if (id.includes('bible') || id.includes('acts') || t.includes('读经') || t.includes('圣经') || room.topic === '课程复盘') return 'bible';
  if (id.includes('preach') || id.includes('office') || t.includes('讲道') || t.includes('信息') || room.topic === '导师答疑') return 'preach';
  if (id.includes('fellowship') || id.includes('leadership') || t.includes('交通') || t.includes('协作') || room.topic === '同工交通') return 'fellowship';
  const fallback: RoomVariant[] = ['prayer', 'praise', 'bible', 'preach', 'fellowship'];
  return fallback[index % fallback.length];
}

// ---- Avatar (colored circle + initials, deterministic hue per name) -------

function hashHue(value: string): number {
  let hash = 0;
  for (let i = 0; i < value.length; i += 1) hash = (hash * 31 + value.charCodeAt(i)) % 360;
  return (hash + 360) % 360;
}

function initials(name: string): string {
  const trimmed = name.trim();
  if (!trimmed) return 'AM';
  if (/[一-鿿]/.test(trimmed)) return trimmed.slice(0, 2);
  const parts = trimmed.split(/\s+/).slice(0, 2);
  return parts.map((p) => p.charAt(0).toUpperCase()).join('') || trimmed.slice(0, 2).toUpperCase();
}

export function Avatar({ name, size = 32 }: { name: string; size?: number }) {
  const hue = hashHue(name);
  const style = {
    width: `${size}px`,
    height: `${size}px`,
    background: `linear-gradient(135deg, hsl(${hue}, 70%, 62%), hsl(${(hue + 40) % 360}, 65%, 52%))`,
    fontSize: `${Math.max(10, Math.round(size * 0.38))}px`,
  } as const;
  return (
    <span className="community-v2-avatar" style={style} aria-hidden="true">
      {initials(name)}
    </span>
  );
}
