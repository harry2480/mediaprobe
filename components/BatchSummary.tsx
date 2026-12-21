import React from 'react';
import { Activity, Clock, HardDrive, Layers, ChevronRight } from 'lucide-react';
import type { MediaMetadata } from '../types.ts';
import { formatBitrate, formatBytes, formatDuration, summarizeBitrates } from '../utils/mediaProcessor.ts';

interface BatchSummaryProps {
  items: MediaMetadata[];
  onSelect: (index: number) => void;
}

const fileBitrate = (m: MediaMetadata) =>
  m.duration && Number.isFinite(m.duration) && m.duration > 0 ? (m.fileSize * 8) / m.duration : undefined;

const BatchSummary: React.FC<BatchSummaryProps> = ({ items, onSelect }) => {
  const summary = summarizeBitrates(items);
  const excluded = summary.fileCount - summary.measuredCount;

  return (
    <div className="animate-in fade-in slide-in-from-bottom-8 duration-700 space-y-8 pb-12">
      <div className="bg-zinc-900/40 p-8 rounded-[2.5rem] border border-zinc-800 space-y-6">
        <div className="space-y-1">
          <p className="text-[10px] font-bold text-zinc-500 uppercase flex items-center gap-2"><Layers size={14}/> 複数ファイル集計</p>
          <h2 className="text-3xl font-black tracking-tight">{summary.fileCount} ファイル</h2>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
          <div className="md:col-span-1 bg-blue-600/5 border border-blue-500/20 rounded-3xl p-6">
            <p className="text-[10px] font-bold text-blue-400 uppercase flex items-center gap-2"><Activity size={14}/> 平均ビットレート</p>
            <p className="text-3xl font-black text-blue-500 font-mono tracking-tighter pt-3">{formatBitrate(summary.averageBitrate)}</p>
            <p className="text-[10px] text-zinc-500 mt-2 leading-relaxed">
              合計サイズ ÷ 合計再生時間（コンテナ込みの総ビットレート）。全ファイルを連結した場合の値です。
            </p>
          </div>
          <div className="bg-zinc-950/50 border border-zinc-800/50 p-6 rounded-3xl">
            <p className="text-[10px] text-zinc-500 font-bold uppercase mb-1">単純平均（ファイルごとの値の平均）</p>
            <p className="text-lg font-mono font-bold text-zinc-300">{formatBitrate(summary.meanBitrate)}</p>
            <p className="text-[10px] text-zinc-600 mt-2 leading-relaxed">短いファイルも長いファイルも同じ重みで平均した値です。</p>
          </div>
          <div className="bg-zinc-950/50 border border-zinc-800/50 p-6 rounded-3xl space-y-3">
            <div>
              <p className="text-[10px] text-zinc-500 font-bold uppercase flex items-center gap-1.5"><Clock size={12}/> 合計再生時間</p>
              <p className="text-lg font-mono font-bold text-zinc-300">{formatDuration(summary.totalDuration)}</p>
            </div>
            <div>
              <p className="text-[10px] text-zinc-500 font-bold uppercase flex items-center gap-1.5"><HardDrive size={12}/> 合計サイズ（集計対象）</p>
              <p className="text-lg font-mono font-bold text-zinc-300">{formatBytes(summary.totalBytes)}</p>
            </div>
          </div>
        </div>

        {summary.trackMeasuredCount > 0 && (
          <div className="grid grid-cols-2 gap-4">
            <div className="bg-zinc-950/50 border border-zinc-800/50 p-4 rounded-2xl">
              <p className="text-[10px] text-zinc-500 font-bold uppercase mb-1">映像の平均ビットレート</p>
              <p className="text-lg font-mono font-bold text-zinc-300">{formatBitrate(summary.videoAverageBitrate)}</p>
            </div>
            <div className="bg-zinc-950/50 border border-zinc-800/50 p-4 rounded-2xl">
              <p className="text-[10px] text-zinc-500 font-bold uppercase mb-1">音声の平均ビットレート</p>
              <p className="text-lg font-mono font-bold text-zinc-300">{formatBitrate(summary.audioAverageBitrate)}</p>
            </div>
            {summary.trackMeasuredCount < summary.measuredCount && (
              <p className="col-span-2 text-[11px] text-zinc-500">
                映像・音声別の平均は、MP4 / MOV / M4A の {summary.trackMeasuredCount} ファイルだけで集計しています。
              </p>
            )}
          </div>
        )}

        {excluded > 0 && (
          <p className="text-[11px] text-zinc-500">
            再生時間を取得できなかった {excluded} ファイル（画像など）は平均から除外しています。
          </p>
        )}
      </div>

      <div className="bg-zinc-900/20 border border-zinc-800 rounded-3xl overflow-x-auto">
        <table className="w-full text-sm">
          <thead>
            <tr className="text-[10px] text-zinc-500 uppercase tracking-widest border-b border-zinc-800 whitespace-nowrap">
              <th className="text-left font-bold px-6 py-3">ファイル名</th>
              <th className="text-right font-bold px-4 py-3">再生時間</th>
              <th className="text-right font-bold px-4 py-3">サイズ</th>
              <th className="text-right font-bold px-4 py-3">総ビットレート</th>
              <th className="text-right font-bold px-4 py-3">映像</th>
              <th className="text-right font-bold px-4 py-3">音声</th>
              <th className="w-8"></th>
            </tr>
          </thead>
          <tbody>
            {items.map((m, i) => {
              const br = fileBitrate(m);
              return (
                <tr
                  key={`${m.fileName}-${i}`}
                  onClick={() => onSelect(i)}
                  className="border-b border-zinc-800/50 last:border-0 hover:bg-zinc-800/30 cursor-pointer transition-colors"
                >
                  <td className="px-6 py-3 min-w-[10rem] max-w-[20rem]">
                    <p className="truncate font-bold text-zinc-200">{m.fileName}</p>
                    <p className="text-[10px] text-zinc-600 font-mono">{m.mimeType}</p>
                  </td>
                  <td className="px-4 py-3 text-right font-mono text-zinc-300 whitespace-nowrap">{br ? formatDuration(m.duration!) : '—'}</td>
                  <td className="px-4 py-3 text-right font-mono text-zinc-300 whitespace-nowrap">{formatBytes(m.fileSize)}</td>
                  <td className="px-4 py-3 text-right font-mono text-zinc-300 whitespace-nowrap">{br ? formatBitrate(br) : '—'}</td>
                  <td className="px-4 py-3 text-right font-mono text-zinc-400 whitespace-nowrap">{m.videoBitrate ? formatBitrate(m.videoBitrate) : '—'}</td>
                  <td className="px-4 py-3 text-right font-mono text-zinc-400 whitespace-nowrap">{m.audioBitrate ? formatBitrate(m.audioBitrate) : '—'}</td>
                  <td className="pr-4 text-zinc-600"><ChevronRight size={16}/></td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </div>
  );
};

export default BatchSummary;
