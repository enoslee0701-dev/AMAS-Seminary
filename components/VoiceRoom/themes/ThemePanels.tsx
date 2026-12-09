import React, { useEffect, useMemo, useState } from 'react';
import { ChevronRight, ListMusic } from 'lucide-react';
import SlidesPanel, { notesToSectionsText, type SlidesPreset } from '../board/SlidesPanel';
import SetlistPanel from '../board/SetlistPanel';
import SermonNotesPanel, { DEFAULT_SERMON_NOTES } from '../SermonNotesPanel';
import FellowshipShareWall from '../FellowshipShareWall';
import DevotionGuide from '../formats/DevotionGuide';
import { needsSafetyMode } from '../formats/missionSafety';
import { STUDY_TEMPLATE, TOPIC_CARDS } from '../formats/templates';
import { runStage } from '../stage/stageActions';
import type { RoomBoard } from '../board/useRoomBoard';
import type { RoomStage } from '../stage/useRoomStage';
import type { RoomType } from '../types';
import { readScoped } from '../../../services/scopedLocalStore';
import { loadSongs } from '../../../services/songs';

/**
 * 主题区（设计文档 §6.3「主题区（随主题变）」、§11.2「VoiceRoomOverlay 逐步拆薄」）。
 *
 * 讲道 / 宣教的提纲、敬拜的歌单与歌词、团契话题卡、查经问题卡与应用墙、灵修引导、
 * 团契分享墙、宣教代祷墙——原来都直接写在 VoiceRoomOverlay 里，这里原样搬出来，行为不变。
 * 读经室的经文区还和外壳的读经状态缠在一起，暂时留在外壳。
 */

interface Props {
  theme: RoomType;
  roomId: string;
  board: RoomBoard;
  stage: RoomStage;
  isManager: boolean;
  showToast: (m: string) => void;
  /** 分享墙要等进房（presence 不再是 loading）后才能读，否则一律 403。 */
  sharesReady: boolean;
  fontSize: number;
  onFontSizeChange: (n: number) => void;
  onOpenPlaylist: () => void;
}

const ThemePanels: React.FC<Props> = ({
  theme, roomId, board, stage, isManager, showToast, sharesReady, fontSize, onFontSizeChange, onOpenPlaylist,
}) => {
  /** 讲道 / 宣教分享：主持可以把自己在本机写的讲道大纲直接放上去（按身份分桶的那一份）。 */
  const outlinePresets = useMemo<SlidesPreset[]>(() => {
    if (!isManager || (theme !== 'preaching' && theme !== 'mission')) return [];
    let notes: string | null = null;
    try { notes = readScoped(`amas_sermon_notes_${roomId}`); } catch { notes = null; }
    return notes && notes.trim() && notes !== DEFAULT_SERMON_NOTES
      ? [{ title: '我在本机写的大纲', text: notesToSectionsText(notes) }] : [];
  // 打开编辑框时才读；房间 / 身份变了重新读
  }, [isManager, theme, roomId, board.state?.revision]);
  /** 团契话题卡：内置 30 张，每次打开房间洗一次牌。 */
  const topicPresets = useMemo<SlidesPreset[]>(() => {
    const deck = [...TOPIC_CARDS];
    for (let i = deck.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [deck[i], deck[j]] = [deck[j]!, deck[i]!]; }
    return [{ title: '破冰话题', text: deck.join('\n\n') }];
  }, []);
  /** 敬拜室：主持可以从「推荐诗歌」里挑现成歌词放上去（与诗歌列表里给大家看的是同一份）。 */
  const [songPresets, setSongPresets] = useState<SlidesPreset[]>([]);
  useEffect(() => {
    if (theme !== 'praise' || !isManager) return;
    let gone = false;
    void loadSongs().then(list => {
      if (!gone) setSongPresets(list.filter(x => x.lyrics).map(x => ({ title: x.title, text: x.lyrics })));
    }).catch(() => {});
    return () => { gone = true; };
  }, [theme, isManager]);

  return (
    <>
      {/* V-10 讲道提纲同步：主持放上去，讲到哪一点全房高亮哪一点；可以直接用自己在本机写的大纲 */}
      {(theme === 'preaching' || theme === 'mission') && (
        <SlidesPanel board={board} variant="outline" isManager={isManager} showToast={showToast} presets={outlinePresets} />
      )}
      {/* 提纲只存在本机，谁都可以写，用不着是房主。 */}
      {theme === 'preaching' && (
        <SermonNotesPanel roomId={roomId} isHost fontSize={fontSize} onFontSizeChange={onFontSizeChange} />
      )}

      {/* V-16 本场歌单：唱到第几首全房同步；与歌词看板并存 */}
      {theme === 'praise' && (
        <SetlistPanel board={board} isManager={isManager} showToast={showToast} presets={songPresets} />
      )}
      {theme === 'praise' && (
        <SlidesPanel board={board} variant="lyrics" isManager={isManager} showToast={showToast} presets={songPresets} />
      )}
      {theme === 'praise' && (
        <button type="button" onClick={onOpenPlaylist} className="w-full flex items-center gap-3 rounded-2xl bg-white/10 p-4 text-left">
          <ListMusic size={22} className="text-amber-200 shrink-0" aria-hidden="true" />
          <span className="flex-1 min-w-0">
            <span className="block text-[16px] font-bold">推荐诗歌</span>
            <span className="block text-xs text-amber-200/80 mt-0.5">看歌词、播放录音</span>
          </span>
          <ChevronRight size={18} className="text-white/50 shrink-0" aria-hidden="true" />
        </button>
      )}

      {/* V-11 团契话题卡：主持抽一张，台上轮流回答 */}
      {theme === 'fellowship' && (
        <SlidesPanel board={board} variant="topics" isManager={isManager} showToast={showToast} presets={topicPresets} />
      )}
      {/* V-11 查经问题卡：观察 → 解释 → 应用；每张卡开始时可以一起安静读 2 分钟 */}
      {theme === 'study' && (
        <SlidesPanel board={board} variant="study" isManager={isManager} showToast={showToast}
          presets={[{ title: '归纳查经', text: STUDY_TEMPLATE.join('\n\n') }]}
          managerExtra={(
            <button type="button" className="min-h-[44px] px-3 rounded-full text-sm font-bold bg-white/10 text-white"
              onClick={() => { void runStage(stage, { type: 'start_timer', label: '安静读经', seconds: 120 }, showToast); }}>
              安静读 2 分钟
            </button>
          )} />
      )}
      {/* V-15 应用墙：查经结束时每人写一句「我的应用」（沿用分享墙，可匿名） */}
      {theme === 'study' && (
        <FellowshipShareWall roomId={roomId} ready={sharesReady} showToast={showToast} variant="study" />
      )}
      {/* V-11 灵修引导：晨更 / 默想读经 / 省察祷告 */}
      {theme === 'devotion' && (
        <DevotionGuide board={board} stage={stage} showToast={showToast} />
      )}

      {/* P1-3 分享墙：复用祷告室的分享机制（按 room_id 分区）。 */}
      {theme === 'fellowship' && (
        <FellowshipShareWall roomId={roomId} ready={sharesReady} showToast={showToast} />
      )}
      {/* V-11b 宣教代祷墙：同一套分享墙（匿名、举报、隐藏、删除），默认匿名，提醒不写真实地名人名 */}
      {needsSafetyMode(theme) && (
        <FellowshipShareWall roomId={roomId} ready={sharesReady} showToast={showToast} variant="mission" />
      )}
    </>
  );
};

export default ThemePanels;
