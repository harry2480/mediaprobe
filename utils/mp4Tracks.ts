import type { TrackInfo } from '../types.ts';

/**
 * ISO BMFF（MP4 / MOV / M4A / 3GP）のボックス構造を読み、トラックごとの
 * ペイロード量と再生時間からビットレートを求める。
 * サンプルサイズ表（stsz / stz2、断片化 MP4 は trun）の合計を使うので、
 * コンテナのオーバーヘッドや他トラックは含まない実測値になる。
 */

export type RangeReader = (offset: number, length: number) => Promise<Uint8Array>;

export const fileRangeReader = (file: Blob): RangeReader => async (offset, length) =>
  new Uint8Array(await file.slice(offset, offset + length).arrayBuffer());

interface Box {
  type: string;
  start: number;   // バッファ内でのボックス先頭
  dataStart: number; // ヘッダー直後
  end: number;
}

const fourcc = (b: Uint8Array, o: number) =>
  String.fromCharCode(b[o], b[o + 1], b[o + 2], b[o + 3]);

const u32 = (v: DataView, o: number) => v.getUint32(o);
const u64 = (v: DataView, o: number) => v.getUint32(o) * 2 ** 32 + v.getUint32(o + 4);

/** バッファ内 [from, to) にある子ボックスを列挙する */
const childBoxes = (buf: Uint8Array, from: number, to: number): Box[] => {
  const v = new DataView(buf.buffer, buf.byteOffset, buf.byteLength);
  const boxes: Box[] = [];
  let p = from;
  while (p + 8 <= to) {
    let size = u32(v, p);
    const type = fourcc(buf, p + 4);
    let header = 8;
    if (size === 1) {
      if (p + 16 > to) break;
      size = u64(v, p + 8);
      header = 16;
    } else if (size === 0) {
      size = to - p;
    }
    if (size < header || p + size > to) break;
    boxes.push({ type, start: p, dataStart: p + header, end: p + size });
    p += size;
  }
  return boxes;
};

const find = (buf: Uint8Array, parent: Box, type: string) =>
  childBoxes(buf, parent.dataStart, parent.end).find(b => b.type === type);

const findPath = (buf: Uint8Array, parent: Box, path: string[]): Box | undefined => {
  let cur: Box | undefined = parent;
  for (const t of path) {
    if (!cur) return undefined;
    cur = find(buf, cur, t);
  }
  return cur;
};

/**
 * QuickTime のサウンド記述（stsd のエントリ）から、PCM フレーム数をバイト数に換算する。
 * entry はエントリ先頭（size フィールド）の位置。
 */
const qtPcmBytes = (v: DataView, entry: number, end: number, frames: number): number | undefined => {
  if (entry + 36 > end) return undefined;
  const version = v.getUint16(entry + 16);
  const channels = v.getUint16(entry + 24);
  const bits = v.getUint16(entry + 26);
  if (version === 1 && entry + 52 <= end) {
    const samplesPerPacket = u32(v, entry + 36);
    const bytesPerFrame = u32(v, entry + 44);
    if (samplesPerPacket > 0 && bytesPerFrame > 0) return (frames / samplesPerPacket) * bytesPerFrame;
  }
  if (version === 0 && channels > 0 && bits > 0) return frames * channels * (bits / 8);
  return undefined;
};

interface TrackAccum {
  id: number;
  handler: string;
  codec?: string;
  timescale: number;
  mdhdDuration: number;
  bytes: number;
  sampleCount: number;
  fragDuration: number; // 断片化 MP4 のサンプル時間合計（timescale 単位）
  defaultSampleSize: number;
  defaultSampleDuration: number;
}

const parseTrak = (buf: Uint8Array, trak: Box): TrackAccum | undefined => {
  const v = new DataView(buf.buffer, buf.byteOffset, buf.byteLength);
  const tkhd = find(buf, trak, 'tkhd');
  const mdia = find(buf, trak, 'mdia');
  if (!tkhd || !mdia) return undefined;
  const tkhdVer = buf[tkhd.dataStart];
  const id = u32(v, tkhd.dataStart + (tkhdVer === 1 ? 20 : 12));

  const mdhd = find(buf, mdia, 'mdhd');
  const hdlr = find(buf, mdia, 'hdlr');
  if (!mdhd || !hdlr) return undefined;
  const mdhdVer = buf[mdhd.dataStart];
  const timescale = u32(v, mdhd.dataStart + (mdhdVer === 1 ? 20 : 12));
  const mdhdDuration = mdhdVer === 1 ? u64(v, mdhd.dataStart + 24) : u32(v, mdhd.dataStart + 16);
  const handler = fourcc(buf, hdlr.dataStart + 8);

  const stbl = findPath(buf, mdia, ['minf', 'stbl']);
  let codec: string | undefined;
  let bytes = 0;
  let sampleCount = 0;
  if (stbl) {
    const stsd = find(buf, stbl, 'stsd');
    if (stsd && u32(v, stsd.dataStart + 4) > 0) codec = fourcc(buf, stsd.dataStart + 12).trim();

    const stsz = find(buf, stbl, 'stsz');
    const stz2 = find(buf, stbl, 'stz2');
    if (stsz) {
      const fixed = u32(v, stsz.dataStart + 4);
      sampleCount = u32(v, stsz.dataStart + 8);
      if (fixed === 1 && handler === 'soun' && stsd) {
        // 旧 QuickTime の PCM（twos / sowt / raw など）は sample_size=1 で、
        // sample_count が PCM のフレーム数を表す。サウンド記述からバイト数に換算する
        bytes = qtPcmBytes(v, stsd.dataStart + 8, stsd.end, sampleCount) ?? sampleCount;
      } else if (fixed !== 0) {
        bytes = fixed * sampleCount;
      } else {
        const base = stsz.dataStart + 12;
        const n = Math.min(sampleCount, Math.floor((stsz.end - base) / 4));
        for (let i = 0; i < n; i++) bytes += u32(v, base + i * 4);
      }
    } else if (stz2) {
      const fieldSize = buf[stz2.dataStart + 7];
      sampleCount = u32(v, stz2.dataStart + 8);
      const base = stz2.dataStart + 12;
      // 壊れた sample_count で巨大ループにならないよう、ボックスの長さで打ち切る
      const n = fieldSize === 4 || fieldSize === 8 || fieldSize === 16
        ? Math.min(sampleCount, Math.floor(((stz2.end - base) * 8) / fieldSize))
        : 0;
      for (let i = 0; i < n; i++) {
        if (fieldSize === 16) bytes += v.getUint16(base + i * 2);
        else if (fieldSize === 8) bytes += buf[base + i];
        else if (fieldSize === 4) {
          const byte = buf[base + (i >> 1)];
          bytes += i % 2 === 0 ? byte >> 4 : byte & 0x0f;
        }
      }
    }
  }

  return {
    id, handler, codec, timescale, mdhdDuration, bytes, sampleCount,
    fragDuration: 0, defaultSampleSize: 0, defaultSampleDuration: 0,
  };
};

/** 断片化 MP4 の moof を読み、各トラックのサンプルサイズ・時間を加算する */
const accumulateMoof = (buf: Uint8Array, moof: Box, tracks: Map<number, TrackAccum>) => {
  const v = new DataView(buf.buffer, buf.byteOffset, buf.byteLength);
  for (const traf of childBoxes(buf, moof.dataStart, moof.end).filter(b => b.type === 'traf')) {
    const tfhd = find(buf, traf, 'tfhd');
    if (!tfhd) continue;
    const tfFlags = u32(v, tfhd.dataStart) & 0xffffff;
    const track = tracks.get(u32(v, tfhd.dataStart + 4));
    if (!track) continue;
    let p = tfhd.dataStart + 8;
    if (tfFlags & 0x1) p += 8;
    if (tfFlags & 0x2) p += 4;
    let defDur = track.defaultSampleDuration;
    let defSize = track.defaultSampleSize;
    if (tfFlags & 0x8) { defDur = u32(v, p); p += 4; }
    if (tfFlags & 0x10) { defSize = u32(v, p); p += 4; }

    for (const trun of childBoxes(buf, traf.dataStart, traf.end).filter(b => b.type === 'trun')) {
      const flags = u32(v, trun.dataStart) & 0xffffff;
      const count = u32(v, trun.dataStart + 4);
      let q = trun.dataStart + 8;
      if (flags & 0x1) q += 4;
      if (flags & 0x4) q += 4;
      const perSample = 4 * [0x100, 0x200, 0x400, 0x800].filter(f => flags & f).length;
      if (perSample === 0) {
        // サンプルごとの値が無い trun は既定値 × 件数で足りる（ループ不要）
        track.bytes += count * defSize;
        track.fragDuration += count * defDur;
        track.sampleCount += count;
        continue;
      }
      // 実際に入っている件数を超えて隣のボックスを読まないようにする
      const n = Math.min(count, Math.floor((trun.end - q) / perSample));
      for (let i = 0; i < n; i++) {
        let dur = defDur;
        let size = defSize;
        if (flags & 0x100) { dur = u32(v, q); q += 4; }
        if (flags & 0x200) { size = u32(v, q); q += 4; }
        if (flags & 0x400) q += 4;
        if (flags & 0x800) q += 4;
        track.bytes += size;
        track.fragDuration += dur;
        track.sampleCount++;
      }
    }
  }
};

const KNOWN_TOP_LEVEL = new Set(['ftyp', 'moov', 'mdat', 'free', 'skip', 'wide', 'pnot', 'moof', 'styp', 'sidx', 'uuid']);
const MAX_MOOV_BYTES = 256 * 1024 * 1024;

const handlerToType = (h: string): TrackInfo['type'] =>
  h === 'vide' ? 'video' : h === 'soun' ? 'audio' : 'other';

/**
 * MP4 系ファイルのトラック情報を返す。MP4 系でない・壊れている場合は undefined。
 */
export const parseMp4Tracks = async (read: RangeReader, fileSize: number): Promise<TrackInfo[] | undefined> => {
  // トップレベルのボックスをヘッダーだけ読みながら走査する（mdat の中身は読まない）
  const top: { type: string; offset: number; size: number; header: number }[] = [];
  let offset = 0;
  while (offset + 8 <= fileSize) {
    const h = await read(offset, 16);
    if (h.length < 8) break;
    const hv = new DataView(h.buffer, h.byteOffset, h.byteLength);
    const type = fourcc(h, 4);
    if (top.length === 0 && !KNOWN_TOP_LEVEL.has(type)) return undefined;
    let size = u32(hv, 0);
    let header = 8;
    if (size === 1) {
      if (h.length < 16) break;
      size = u64(hv, 8);
      header = 16;
    } else if (size === 0) {
      size = fileSize - offset;
    }
    if (size < header) break;
    top.push({ type, offset, size, header });
    offset += size;
  }

  const moovEntry = top.find(b => b.type === 'moov');
  if (!moovEntry || moovEntry.size > MAX_MOOV_BYTES) return undefined;
  const moovBuf = await read(moovEntry.offset, moovEntry.size);
  const moov: Box = { type: 'moov', start: 0, dataStart: moovEntry.header, end: moovBuf.length };

  const tracks = new Map<number, TrackAccum>();
  for (const trak of childBoxes(moovBuf, moov.dataStart, moov.end).filter(b => b.type === 'trak')) {
    const t = parseTrak(moovBuf, trak);
    if (t) tracks.set(t.id, t);
  }
  if (tracks.size === 0) return undefined;

  // 断片化 MP4：trex の既定値を拾ってから moof を加算する
  const mvex = find(moovBuf, moov, 'mvex');
  if (mvex) {
    const mv = new DataView(moovBuf.buffer, moovBuf.byteOffset, moovBuf.byteLength);
    for (const trex of childBoxes(moovBuf, mvex.dataStart, mvex.end).filter(b => b.type === 'trex')) {
      const t = tracks.get(u32(mv, trex.dataStart + 4));
      if (!t) continue;
      t.defaultSampleDuration = u32(mv, trex.dataStart + 12);
      t.defaultSampleSize = u32(mv, trex.dataStart + 16);
    }
  }
  for (const m of top.filter(b => b.type === 'moof')) {
    const buf = await read(m.offset, m.size);
    accumulateMoof(buf, { type: 'moof', start: 0, dataStart: m.header, end: buf.length }, tracks);
  }

  const result: TrackInfo[] = [];
  for (const t of tracks.values()) {
    if (!t.timescale) continue;
    const units = t.mdhdDuration > 0 && t.fragDuration === 0 ? t.mdhdDuration : (t.fragDuration || t.mdhdDuration);
    const duration = units / t.timescale;
    result.push({
      id: t.id,
      type: handlerToType(t.handler),
      codec: t.codec,
      bytes: t.bytes,
      duration,
      bitrate: duration > 0 && t.bytes > 0 ? (t.bytes * 8) / duration : undefined,
    });
  }
  return result.length ? result : undefined;
};
