import React, { useEffect, useState } from 'react';
import { ChevronLeft, ChevronRight } from 'lucide-react';
import Dialog from '../../ui/Dialog';
import { loadSongs, type Song } from '../../../services/songs';

/** 诗歌清单。放了音频的可以播放，放了歌词的可以看词（content/songs.md）。 */
const PlaylistModal: React.FC<{ onClose: () => void }> = ({ onClose }) => {
  const [songs, setSongs] = useState<Song[] | null>(null);
  const [open, setOpen] = useState<Song | null>(null);
  const [failed, setFailed] = useState(false);
  useEffect(() => { void loadSongs().then(setSongs); }, []);

  if (open) {
    return (
      <Dialog
        title={open.title}
        onClose={onClose}
        placement="sheet"
        leading={(
          <button type="button" onClick={() => { setOpen(null); setFailed(false); }} aria-label="返回诗歌清单" className="-ml-3 flex h-11 w-11 shrink-0 items-center justify-center rounded-full text-slate-700 active:bg-slate-100">
            <ChevronLeft size={22} aria-hidden="true" />
          </button>
        )}
      >
        {open.credit && <p className="mb-3 text-[13px] text-slate-600">{open.credit}</p>}
        {open.audio && <audio controls src={open.audio} onError={() => setFailed(true)} className="mb-4 w-full" />}
        {failed && <p role="alert" className="mb-4 text-sm text-rose-700">这首歌放不出来。可能是没有网络，或文件还没有放上去。</p>}
        {open.lyrics && <p className="whitespace-pre-line text-base leading-8 text-slate-800">{open.lyrics}</p>}
      </Dialog>
    );
  }

  return (
    <Dialog title="推荐诗歌" onClose={onClose} placement="sheet">
      {songs?.length === 0 && <p className="py-6 text-center text-sm text-slate-600">还没有诗歌</p>}
      <ul>
        {songs?.map(song => (
          <li key={song.title} className="border-b border-slate-100 last:border-0">
            {song.audio || song.lyrics ? (
              <button type="button" onClick={() => setOpen(song)} className="flex min-h-[56px] w-full items-center py-3 text-left">
                <span className="min-w-0 flex-1">
                  <span className="block text-[15px] font-medium text-slate-900">{song.title}</span>
                  <span className="mt-0.5 block text-xs text-slate-600">{song.credit}</span>
                </span>
                <ChevronRight size={18} className="shrink-0 text-slate-500" aria-hidden="true" />
              </button>
            ) : (
              <div className="py-3">
                <p className="text-[15px] font-medium text-slate-900">{song.title}</p>
                <p className="mt-0.5 text-xs text-slate-600">{song.credit}</p>
              </div>
            )}
          </li>
        ))}
      </ul>
      {songs?.some(s => !s.audio) && (
        <p className="pt-3 text-xs leading-relaxed text-slate-600">没有录音的诗歌，可以用其他设备播放，一同敬拜。</p>
      )}
    </Dialog>
  );
};

export default PlaylistModal;
