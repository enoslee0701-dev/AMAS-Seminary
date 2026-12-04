import React from 'react';
import Dialog from '../../ui/Dialog';
import { PRAISE_SONGS } from '../constants';

/** 只是一份清单。没有播放键，因为点了也不会有声音 —— 播放要先取得诗歌授权。 */
const PlaylistModal: React.FC<{ onClose: () => void }> = ({ onClose }) => (
  <Dialog title="推荐诗歌" onClose={onClose} placement="sheet">
    <ul>
      {PRAISE_SONGS.map(song => (
        <li key={song.id} className="py-3 border-b border-slate-100 last:border-0">
          <p className="text-[15px] font-medium text-slate-900">{song.title}</p>
          <p className="text-xs text-slate-500 mt-0.5">{song.artist}</p>
        </li>
      ))}
    </ul>
    <p className="text-xs text-slate-500 leading-relaxed pt-3">
      App 内暂不能播放诗歌，可以用其他设备播放，一同敬拜。
    </p>
  </Dialog>
);

export default PlaylistModal;
