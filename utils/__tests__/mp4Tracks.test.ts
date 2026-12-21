import { describe, it, expect } from 'vitest';
import { parseMp4Tracks, type RangeReader } from '../mp4Tracks.ts';

// --- 最小限の MP4 ボックスを組み立てるヘルパー ---
const be32 = (n: number) => [(n >>> 24) & 255, (n >>> 16) & 255, (n >>> 8) & 255, n & 255];
const str = (s: string) => [...s].map(c => c.charCodeAt(0));
const box = (type: string, ...payload: number[][]) => {
  const body = payload.flat();
  return [...be32(8 + body.length), ...str(type), ...body];
};
const full = (type: string, version: number, flags: number, ...payload: number[][]) =>
  box(type, [version, (flags >> 16) & 255, (flags >> 8) & 255, flags & 255], ...payload);

const tkhd = (id: number) => full('tkhd', 0, 0, be32(0), be32(0), be32(id), new Array(68).fill(0));
const mdhd = (timescale: number, duration: number) =>
  full('mdhd', 0, 0, be32(0), be32(0), be32(timescale), be32(duration), be32(0));
const hdlr = (h: string) => full('hdlr', 0, 0, be32(0), str(h), new Array(12).fill(0), [0]);
const stsd = (fmt: string) => full('stsd', 0, 0, be32(1), box(fmt, new Array(8).fill(0)));
const stsz = (sizes: number[]) => full('stsz', 0, 0, be32(0), be32(sizes.length), sizes.flatMap(be32));
const stszFixed = (size: number, count: number) => full('stsz', 0, 0, be32(size), be32(count));

const trak = (id: number, handler: string, fmt: string, ts: number, dur: number, sizeBox: number[]) =>
  box('trak', tkhd(id), box('mdia', mdhd(ts, dur), hdlr(handler),
    box('minf', box('stbl', stsd(fmt), sizeBox))));

const reader = (bytes: number[]): RangeReader => {
  const u = new Uint8Array(bytes);
  return async (o, l) => u.slice(o, o + l);
};

describe('parseMp4Tracks', () => {
  it('stsz の合計と mdhd の時間から映像・音声のビットレートを出す', async () => {
    const file = [
      ...box('ftyp', str('isom'), be32(0)),
      ...box('mdat', new Array(64).fill(0)),
      ...box('moov',
        trak(1, 'vide', 'avc1', 1000, 2000, stsz([100_000, 150_000])), // 250kB / 2s = 1Mbps
        trak(2, 'soun', 'mp4a', 48000, 96000, stszFixed(4_000, 4)),     // 16kB / 2s = 64kbps
      ),
    ];
    const tracks = await parseMp4Tracks(reader(file), file.length);
    expect(tracks).toHaveLength(2);
    const v = tracks!.find(t => t.type === 'video')!;
    const a = tracks!.find(t => t.type === 'audio')!;
    expect(v.codec).toBe('avc1');
    expect(v.bitrate).toBeCloseTo(1_000_000);
    expect(a.codec).toBe('mp4a');
    expect(a.duration).toBeCloseTo(2);
    expect(a.bitrate).toBeCloseTo(64_000);
  });

  it('断片化 MP4 は trex / trun からサイズと時間を集計する', async () => {
    const trex = full('trex', 0, 0, be32(1), be32(1), be32(500), be32(0), be32(0));
    const tfhd = full('tfhd', 0, 0x10, be32(1), be32(1_000)); // 既定サンプルサイズ 1000
    const trun = full('trun', 0, 0x200, be32(2), be32(3_000), be32(5_000)); // サイズ明示
    const trunDefault = full('trun', 0, 0, be32(4)); // 既定値 4 サンプル
    const file = [
      ...box('ftyp', str('iso6'), be32(0)),
      ...box('moov', trak(1, 'vide', 'hvc1', 1000, 0, stsz([])), box('mvex', trex)),
      ...box('moof', box('traf', tfhd, trun)),
      ...box('mdat', new Array(16).fill(0)),
      ...box('moof', box('traf', tfhd, trunDefault)),
      ...box('mdat', new Array(16).fill(0)),
    ];
    const [t] = (await parseMp4Tracks(reader(file), file.length))!;
    expect(t.bytes).toBe(3_000 + 5_000 + 4 * 1_000);
    expect(t.duration).toBeCloseTo(6 * 0.5);
    expect(t.bitrate).toBeCloseTo((12_000 * 8) / 3);
  });

  it('MP4 系でなければ undefined', async () => {
    const file = [...str('ID3'), ...new Array(32).fill(0)];
    expect(await parseMp4Tracks(reader(file), file.length)).toBeUndefined();
  });

  it('stz2 の sample_count が壊れていてもボックスの長さで打ち切る', async () => {
    const stz2 = full('stz2', 0, 0, [0, 0, 0, 8], be32(0xffffffff), [10, 20, 30, 40]);
    const file = [
      ...box('ftyp', str('isom'), be32(0)),
      ...box('moov', trak(1, 'soun', 'mp4a', 1000, 1000, stz2)),
    ];
    const started = Date.now();
    const [t] = (await parseMp4Tracks(reader(file), file.length))!;
    expect(Date.now() - started).toBeLessThan(1000);
    expect(t.bytes).toBe(100);
  });

  it('trun の sample_count が壊れていても固まらず、隣のボックスを読まない', async () => {
    const trex = full('trex', 0, 0, be32(1), be32(1), be32(100), be32(10), be32(0));
    const tfhd = full('tfhd', 0, 0, be32(1));
    // サイズ明示で 2 件分しか無いのに件数は巨大
    const trunSized = full('trun', 0, 0x200, be32(0xffffffff), be32(7), be32(9));
    const file = [
      ...box('ftyp', str('iso6'), be32(0)),
      ...box('moov', trak(1, 'vide', 'avc1', 1000, 0, stsz([])), box('mvex', trex)),
      ...box('moof', box('traf', tfhd, trunSized)),
    ];
    const started = Date.now();
    const [t] = (await parseMp4Tracks(reader(file), file.length))!;
    expect(Date.now() - started).toBeLessThan(1000);
    expect(t.bytes).toBe(16);
  });

  it('旧 QuickTime の PCM（sample_size=1）はフレーム数 × ch × bit で換算する', async () => {
    // サウンド記述 v0: 2ch / 16bit
    const pcmEntry = box('twos',
      new Array(6).fill(0), [0, 1],          // reserved, data_reference_index
      [0, 0], [0, 0], be32(0),               // version 0, revision, vendor
      [0, 2], [0, 16], [0, 0], [0, 0],       // channels, sample size, compression, packet size
      be32(48000 << 16));
    const stsdPcm = full('stsd', 0, 0, be32(1), pcmEntry);
    const pcmTrak = box('trak', tkhd(1), box('mdia', mdhd(48000, 48000), hdlr('soun'),
      box('minf', box('stbl', stsdPcm, stszFixed(1, 48000)))));
    const file = [...box('ftyp', str('qt  '), be32(0)), ...box('moov', pcmTrak)];
    const [t] = (await parseMp4Tracks(reader(file), file.length))!;
    expect(t.codec).toBe('twos');
    expect(t.bitrate).toBeCloseTo(1_536_000);
  });
});

