import { describe, it, expect } from 'vitest';
import { summarizeBitrates } from '../mediaProcessor.ts';

describe('summarizeBitrates', () => {
  it('合計ビット数 ÷ 合計再生時間で平均を出す', () => {
    // 1MB/10秒 (800kbps) と 1MB/30秒 (≈266.7kbps)
    const s = summarizeBitrates([
      { fileSize: 1_000_000, duration: 10 },
      { fileSize: 1_000_000, duration: 30 },
    ]);
    expect(s.measuredCount).toBe(2);
    expect(s.totalDuration).toBe(40);
    expect(s.averageBitrate).toBeCloseTo(400_000);
    expect(s.meanBitrate).toBeCloseTo((800_000 + 266_666.67) / 2, 0);
  });

  it('再生時間が無い・不正なファイルは除外する', () => {
    const s = summarizeBitrates([
      { fileSize: 1_000_000, duration: 8 },
      { fileSize: 5_000_000 },
      { fileSize: 5_000_000, duration: Infinity },
      { fileSize: 5_000_000, duration: 0 },
      { fileSize: 5_000_000, duration: NaN },
    ]);
    expect(s.fileCount).toBe(5);
    expect(s.measuredCount).toBe(1);
    expect(s.averageBitrate).toBeCloseTo(1_000_000);
  });

  it('対象が無ければ平均は undefined', () => {
    const s = summarizeBitrates([{ fileSize: 100 }]);
    expect(s.averageBitrate).toBeUndefined();
    expect(s.meanBitrate).toBeUndefined();
  });

  it('映像・音声はトラックの合計ビット数 ÷ 合計時間で平均する', () => {
    const s = summarizeBitrates([
      { fileSize: 2_000_000, duration: 10, tracks: [
        { id: 1, type: 'video', bytes: 1_000_000, duration: 10 },  // 800kbps
        { id: 2, type: 'audio', bytes: 100_000, duration: 10 },    // 80kbps
      ] },
      { fileSize: 2_000_000, duration: 30, tracks: [
        { id: 1, type: 'video', bytes: 1_000_000, duration: 30 },
        { id: 2, type: 'audio', bytes: 300_000, duration: 30 },
      ] },
      { fileSize: 500_000, duration: 5 }, // MP4 以外：トラック集計から除外
    ]);
    expect(s.trackMeasuredCount).toBe(2);
    expect(s.videoAverageBitrate).toBeCloseTo(2_000_000 * 8 / 40);
    expect(s.audioAverageBitrate).toBeCloseTo(80_000);
  });
});
