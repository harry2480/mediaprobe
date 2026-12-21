
import React, { useState, useCallback, useRef } from 'react';
import {
  Upload,
  Settings,
  Activity,
  Zap,
  AlertCircle,
  Clock,
  HardDrive,
  Maximize2,
  Info,
  Printer,
  Database,
  ShieldCheck,
  Lock,
  Music,
  Camera,
  MapPin,
  Palette,
  FileImage,
  Layers,
  ImageOff,
  Copy,
  Check
} from 'lucide-react';
import { AnalysisStatus } from './types.ts';
import type { MediaMetadata } from './types.ts';
import { extractMetadata, formatBitrate, formatBytes, formatDuration } from './utils/mediaProcessor.ts';
import InfoGrid from './components/InfoGrid.tsx';
import BatchSummary from './components/BatchSummary.tsx';
import MetadataSection from './components/MetadataSection.tsx';
import { RawDataViewer } from './src/components/RawDataViewer.tsx';

const App: React.FC = () => {
  const [metadata, setMetadata] = useState<MediaMetadata | null>(null);
  const [currentFile, setCurrentFile] = useState<File | null>(null);
  const [status, setStatus] = useState<AnalysisStatus>(AnalysisStatus.IDLE);
  const [error, setError] = useState<string | null>(null);
  const [isDragging, setIsDragging] = useState(false);
  const [copiedToClipboard, setCopiedToClipboard] = useState(false);
  const [debugInfo, setDebugInfo] = useState<any>(null);
  const [showDebug, setShowDebug] = useState(false);
  // 複数ファイル投入時の解析結果（files[i] と items[i] が対応）
  const [batch, setBatch] = useState<{ files: File[]; items: MediaMetadata[] } | null>(null);
  const [batchProgress, setBatchProgress] = useState<{ done: number; total: number } | null>(null);
  // 解析を始めるたび・リセットのたびに増やす。古い解析の結果は捨てる
  const runId = useRef(0);
  const discard = (items: MediaMetadata[]) =>
    items.forEach(m => m.previewUrl && URL.revokeObjectURL(m.previewUrl));

  const processFile = async (selectedFile: File) => {
    const id = ++runId.current;
    setError(null);
    setMetadata(null);
    setDebugInfo(null);
    setBatch(null);
    setBatchProgress(null);
    setCurrentFile(selectedFile);
    setStatus(AnalysisStatus.EXTRACTING);

    try {
      const meta = await extractMetadata(selectedFile);
      if (id !== runId.current) return discard([meta]);
      setMetadata(meta);
      setStatus(AnalysisStatus.COMPLETED);
    } catch (err) {
      if (id !== runId.current) return;
      console.error(err);
      setError("解析に失敗しました。ファイル形式が非対応か、読み込み中にエラーが発生しました。");
      setStatus(AnalysisStatus.ERROR);
    }
  };

  const processFiles = async (selectedFiles: File[]) => {
    if (selectedFiles.length === 0) return;
    if (selectedFiles.length === 1) return processFile(selectedFiles[0]);

    const id = ++runId.current;
    setError(null);
    setMetadata(null);
    setDebugInfo(null);
    setCurrentFile(null);
    setBatch(null);
    setStatus(AnalysisStatus.EXTRACTING);
    setBatchProgress({ done: 0, total: selectedFiles.length });

    // 音声デコードでメモリを使うため、並列にせず 1 件ずつ処理する
    const items: MediaMetadata[] = [];
    for (const f of selectedFiles) {
      try {
        const meta = await extractMetadata(f);
        if (id !== runId.current) return discard([...items, meta]);
        items.push(meta);
      } catch (err) {
        if (id !== runId.current) return discard(items);
        console.error(err);
        items.push({ fileName: f.name, fileSize: f.size, mimeType: f.type || 'application/octet-stream', lastModified: f.lastModified });
      }
      setBatchProgress({ done: items.length, total: selectedFiles.length });
    }
    setBatch({ files: selectedFiles, items });
    setBatchProgress(null);
    setStatus(AnalysisStatus.COMPLETED);
  };

  const onDrop = useCallback((e: React.DragEvent) => {
    e.preventDefault();
    setIsDragging(false);
    processFiles(Array.from(e.dataTransfer.files ?? []));
  }, []);

  const selectBatchItem = (index: number) => {
    if (!batch) return;
    setDebugInfo(null);
    setMetadata(batch.items[index]);
    setCurrentFile(batch.files[index]);
  };

  const backToBatch = () => {
    setDebugInfo(null);
    setMetadata(null);
    setCurrentFile(null);
  };

  const reset = () => {
    runId.current++;
    if (metadata?.previewUrl) URL.revokeObjectURL(metadata.previewUrl);
    batch?.items.forEach(m => { if (m.previewUrl && m.previewUrl !== metadata?.previewUrl) URL.revokeObjectURL(m.previewUrl); });
    setMetadata(null);
    setBatch(null);
    setBatchProgress(null);
    setCurrentFile(null);
    setStatus(AnalysisStatus.IDLE);
    setError(null);
    setCopiedToClipboard(false);
  };

  const formatMetadataForClipboard = (meta: MediaMetadata): string => {
    const lines: string[] = [];
    lines.push(`[${meta.fileName}]`);

    const isRawFile = meta.dng || meta.tiff;

    if (isRawFile) {
      lines.push(`\n【RAW現像に必須】`);
      if (meta.exif?.make) lines.push(`カメラメーカー: ${meta.exif.make}`);
      if (meta.exif?.model) lines.push(`カメラモデル: ${meta.exif.model}`);
      if (meta.exif?.iso) lines.push(`ISO: ${meta.exif.iso}`);
      if (meta.exif?.aperture) lines.push(`絞り値: f/${meta.exif.aperture}`);
      if (meta.exif?.exposureTime) lines.push(`露出時間: 1/${Math.round(1 / meta.exif.exposureTime)}s`);
      if (meta.exif?.focalLength) lines.push(`焦点距離: ${meta.exif.focalLength} mm`);
      if (meta.exif?.whiteBalance !== undefined) lines.push(`ホワイトバランス: ${meta.exif.whiteBalance}`);

      if (meta.dng) {
        if (meta.dng.colorMatrix1) lines.push(`カラーマトリックス1: 使用`);
        if (meta.dng.calibrationIlluminant1) lines.push(`キャリブレーション光源1: ${meta.dng.calibrationIlluminant1}`);
        if (meta.dng.calibrationIlluminant2) lines.push(`キャリブレーション光源2: ${meta.dng.calibrationIlluminant2}`);
      }

      lines.push(`\n【参考情報】`);
      if (meta.width && meta.height) lines.push(`解像度: ${meta.width}×${meta.height}`);
      lines.push(`ファイルサイズ: ${formatBytes(meta.fileSize)}`);
      if (meta.exif?.lensModel) lines.push(`レンズ: ${meta.exif.lensModel}`);
    } else {
      lines.push(`ファイルサイズ: ${formatBytes(meta.fileSize)}`);
      if (meta.width && meta.height) lines.push(`解像度: ${meta.width}×${meta.height}`);
      if (meta.duration) lines.push(`再生時間: ${formatDuration(meta.duration)}`);
      if (meta.totalBitrate) lines.push(`ビットレート: ${(meta.totalBitrate / 1000000).toFixed(2)} Mbps`);
      if (meta.sampleRate) lines.push(`サンプリング周波数: ${(meta.sampleRate / 1000).toFixed(1)} kHz`);
      if (meta.channels) lines.push(`チャンネル数: ${meta.channels} ch`);
      if (meta.exif?.make) lines.push(`カメラメーカー: ${meta.exif.make}`);
      if (meta.exif?.model) lines.push(`カメラモデル: ${meta.exif.model}`);
      if (meta.exif?.iso) lines.push(`ISO: ${meta.exif.iso}`);
      if (meta.exif?.aperture) lines.push(`絞り値: f/${meta.exif.aperture}`);
      if (meta.exif?.exposureTime) lines.push(`露出時間: 1/${Math.round(1 / meta.exif.exposureTime)}s`);
      if (meta.exif?.focalLength) lines.push(`焦点距離: ${meta.exif.focalLength} mm`);
      if (meta.exif?.lensModel) lines.push(`レンズ: ${meta.exif.lensModel}`);
    }

    return lines.join('\n');
  };

  const copyMetadataToClipboard = async () => {
    if (!metadata) return;
    try {
      const text = formatMetadataForClipboard(metadata);
      await navigator.clipboard.writeText(text);
      setCopiedToClipboard(true);
      setTimeout(() => setCopiedToClipboard(false), 2000);
    } catch (err) {
      console.error('Failed to copy to clipboard:', err);
    }
  };

  React.useEffect(() => {
    const handleKeyPress = (e: KeyboardEvent) => {
      if (e.ctrlKey || e.metaKey) return;
      if (e.target instanceof HTMLInputElement || e.target instanceof HTMLTextAreaElement) return;

      switch (e.key.toLowerCase()) {
        case 'r':
          if (status !== AnalysisStatus.IDLE) {
            e.preventDefault();
            reset();
          }
          break;
        case 'c':
          if (metadata && !e.ctrlKey && !e.metaKey) {
            e.preventDefault();
            copyMetadataToClipboard();
          }
          break;
      }
    };

    window.addEventListener('keydown', handleKeyPress);
    return () => window.removeEventListener('keydown', handleKeyPress);
  }, [status, metadata]);

  const formatAperture = (f?: number) => f !== undefined ? `f/${f}` : undefined;
  const formatExposure = (s?: number): string | undefined => {
    if (s === undefined) return undefined;
    if (s >= 1) return `${s}s`;
    return `1/${Math.round(1 / s)}s`;
  };
  const formatFocalLength = (mm?: number) => mm !== undefined ? `${mm} mm` : undefined;
  const formatMatrix = (m?: number[]) => m?.map(v => v.toFixed(4)).join(', ');
  const formatOrientation = (o?: number): string | undefined => {
    const map: Record<number, string> = {
      1: 'Normal', 2: 'Flipped H', 3: 'Rotated 180°', 4: 'Flipped V',
      6: 'Rotated 90° CW', 8: 'Rotated 90° CCW',
    };
    return o !== undefined ? (map[o] ?? String(o)) : undefined;
  };
  const formatWhiteBalance = (wb?: number | string): string | undefined => {
    if (wb === undefined) return undefined;
    if (typeof wb === 'string') return wb;
    return wb === 0 ? 'Auto' : wb === 1 ? 'Manual' : String(wb);
  };
  const formatFlash = (f?: number | string): string | undefined => {
    if (f === undefined) return undefined;
    if (typeof f === 'string') return f;
    return (f & 0x1) ? '発光' : '発光なし';
  };
  const formatGpsCoord = (deg?: number, isLat?: boolean): string | undefined => {
    if (deg === undefined) return undefined;
    const abs = Math.abs(deg);
    const d = Math.floor(abs);
    const m = Math.floor((abs - d) * 60);
    const s = ((abs - d - m / 60) * 3600).toFixed(1);
    const dir = isLat ? (deg >= 0 ? 'N' : 'S') : (deg >= 0 ? 'E' : 'W');
    return `${d}° ${m}' ${s}" ${dir}`;
  };
  const formatExposureProgram = (ep?: number | string): string | undefined => {
    if (ep === undefined) return undefined;
    const map: Record<number | string, string> = {
      0: 'Not defined', 1: 'Manual', 2: 'Program AE', 3: 'Aperture Priority',
      4: 'Shutter Priority', 5: 'Creative (Slow Speed)', 6: 'Action (High Speed)',
      7: 'Portrait', 8: 'Landscape',
    };
    return typeof ep === 'string' ? ep : (map[ep] ?? String(ep));
  };
  const formatIlluminant = (il?: number): string | undefined => {
    if (il === undefined) return undefined;
    const map: Record<number, string> = {
      0: 'Unknown', 1: 'Daylight', 2: 'Fluorescent', 3: 'Tungsten',
      4: 'Flash', 9: 'Fine weather', 10: 'Cloudy weather', 11: 'Shade',
      12: 'Daylight fluorescent', 13: 'Day white fluorescent', 14: 'Cool white fluorescent',
      15: 'White fluorescent', 17: 'Standard light A', 18: 'Standard light B',
      19: 'Standard light C', 20: 'D55', 21: 'D65', 22: 'D75', 23: 'D50',
      24: 'ISO studio tungsten',
    };
    return map[il] ?? String(il);
  };
  const formatCompression = (c?: number | string): string | undefined => {
    if (c === undefined) return undefined;
    const map: Record<number | string, string> = {
      1: 'Uncompressed', 2: 'CCITT 1D', 3: 'T4/Group 3 Fax',
      4: 'T6/Group 4 Fax', 5: 'LZW', 6: 'JPEG', 7: 'JPEG (Old)',
      8: 'Deflate', 32773: 'PackBits', 32809: 'Thunderscan',
    };
    return typeof c === 'string' ? c : (map[c] ?? String(c));
  };
  const formatPhotometricInterpretation = (pi?: number | string): string | undefined => {
    if (pi === undefined) return undefined;
    const map: Record<number | string, string> = {
      0: 'WhiteIsZero', 1: 'BlackIsZero', 2: 'RGB', 3: 'Palette color',
      4: 'Transparency mask', 5: 'CMYK', 6: 'YCbCr', 8: 'CIELab',
      9: 'ICCLab', 10: 'ITULab', 32803: 'CFA (Bayer)',
    };
    return typeof pi === 'string' ? pi : (map[pi] ?? String(pi));
  };
  const formatResUnit = (u?: number): string | undefined =>
    ({ 1: 'None', 2: 'inch', 3: 'cm' })[u ?? 0] ?? undefined;
  const formatCustomRendering = (cr?: number | string): string | undefined => {
    if (cr === undefined) return undefined;
    const map: Record<number | string, string> = { 0: 'Normal', 1: 'Custom' };
    return typeof cr === 'string' ? cr : (map[cr] ?? String(cr));
  };
  const formatNoiseReduction = (nr?: number): string | undefined => {
    if (nr === undefined) return undefined;
    const map: Record<number, string> = { 0: 'Off', 1: 'On' };
    return map[nr] ?? String(nr);
  };

  return (
    <div className="min-h-screen bg-[#09090b] text-zinc-100 flex flex-col font-sans selection:bg-blue-500/30">
      <header className="sticky top-0 z-50 bg-black/60 backdrop-blur-md border-b border-zinc-800 py-4 px-6 flex items-center justify-between">
        <div className="flex items-center gap-2">
          <div className="w-8 h-8 bg-blue-600 rounded-lg flex items-center justify-center shadow-lg shadow-blue-900/20">
            <Activity size={18} className="text-white" />
          </div>
          <h1 className="text-xl font-bold tracking-tight">MediaProbe <span className="text-zinc-500 font-normal">技術解析</span></h1>
        </div>
        <div className="flex items-center gap-4">
          <div className="flex items-center gap-1.5 bg-green-500/10 px-2 py-1 rounded border border-green-500/20 hidden sm:flex">
            <Lock size={12} className="text-green-500" />
            <span className="text-[10px] font-bold text-green-500 uppercase">完全ローカル解析 (プライバシー保護)</span>
          </div>
          {status !== AnalysisStatus.IDLE && (
            <button
              onClick={reset}
              title="キーボード: R キー"
              className="text-xs bg-zinc-800 hover:bg-zinc-700 px-4 py-1.5 rounded-full transition-all border border-zinc-700 hover:border-zinc-600"
            >
              別のファイルを解析 <span className="hidden sm:inline text-zinc-500 ml-1">[R]</span>
            </button>
          )}
        </div>
      </header>

      <main className="flex-1 max-w-6xl w-full mx-auto p-4 md:p-8 space-y-8">
        {status === AnalysisStatus.IDLE && (
          <div className="h-[70vh] flex flex-col items-center justify-center space-y-12">
            <div className="text-center space-y-4 max-w-xl animate-in fade-in slide-in-from-top-4">
              <h2 className="text-4xl md:text-5xl font-black bg-gradient-to-br from-white to-zinc-600 bg-clip-text text-transparent leading-tight">
                メディアを精密に<br/>プロファイリング
              </h2>
              <p className="text-zinc-400 text-lg">
                ビットレート、解像度、圧縮率、想定印刷サイズ。<br/>
                容量制限なし。100%デバイス上で動作する高速解析ツール。
              </p>
            </div>
            
            <label 
              className={`w-full max-w-3xl group cursor-pointer`}
              onDragOver={(e) => { e.preventDefault(); setIsDragging(true); }}
              onDragLeave={() => setIsDragging(false)}
              onDrop={onDrop}
            >
              <div className={`relative border-2 border-dashed rounded-[2.5rem] p-16 flex flex-col items-center gap-6 transition-all duration-500 
                ${isDragging ? 'border-blue-500 bg-blue-500/5 scale-[1.02] rotate-1' : 'border-zinc-800 bg-zinc-900/20 hover:border-zinc-700 hover:bg-zinc-900/40'} `}>
                <div className={`w-20 h-20 rounded-2xl flex items-center justify-center border-2 transition-all duration-500
                  ${isDragging ? 'bg-blue-600 border-blue-400 rotate-12 scale-110 shadow-xl shadow-blue-500/20' : 'bg-zinc-900 border-zinc-800 text-zinc-500 group-hover:text-zinc-200'}`}>
                  <Upload size={32} />
                </div>
                <div className="text-center space-y-2">
                  <p className="text-zinc-200 font-bold text-xl">ファイルをドロップして解析開始</p>
                  <p className="text-zinc-500 text-xs">複数ファイルを入れると平均ビットレートを集計します</p>
                  <p className="text-zinc-500 font-mono text-xs">動画 / 音声 / 写真 / 各種技術フォーマット</p>
                </div>
                <div className="mt-4 px-4 py-2 bg-zinc-800/50 rounded-full border border-zinc-700/50 flex items-center gap-2">
                  <Info size={14} className="text-blue-400" />
                  <span className="text-[11px] text-zinc-400 font-medium">ブラウザ内処理のため、容量制限はありません。アップロードは行われません。</span>
                </div>
                <input type="file" multiple className="hidden" onChange={(e) => processFiles(Array.from(e.target.files ?? []))} />
              </div>
            </label>
          </div>
        )}

        {status === AnalysisStatus.EXTRACTING && (
          <div className="h-[60vh] flex flex-col items-center justify-center gap-6 animate-pulse">
            <div className="w-12 h-12 border-4 border-blue-500/20 border-t-blue-500 rounded-full animate-spin"></div>
            <p className="text-zinc-500 font-mono text-sm tracking-widest uppercase">技術仕様を精密スキャン中...</p>
            {batchProgress && (
              <p className="text-zinc-600 font-mono text-xs">{batchProgress.done} / {batchProgress.total} ファイル</p>
            )}
          </div>
        )}

        {status === AnalysisStatus.ERROR && (
          <div className="bg-red-500/10 border border-red-500/50 p-8 rounded-[2rem] flex flex-col items-center gap-4 max-w-lg mx-auto text-center">
            <div className="w-12 h-12 bg-red-500 rounded-full flex items-center justify-center text-white"><AlertCircle size={24}/></div>
            <h4 className="font-bold text-xl text-white">解析エラー</h4>
            <p className="text-red-400/80 text-sm leading-relaxed">{error}</p>
            <button onClick={reset} className="mt-4 bg-zinc-800 px-6 py-2 rounded-xl text-sm font-bold hover:bg-zinc-700 transition-colors">再試行</button>
          </div>
        )}

        {status === AnalysisStatus.COMPLETED && batch && !metadata && (
          <BatchSummary items={batch.items} onSelect={selectBatchItem} />
        )}

        {metadata && (
          <div className="animate-in fade-in slide-in-from-bottom-8 duration-700 space-y-8 pb-12">
            {batch && (
              <button onClick={backToBatch} className="text-xs bg-zinc-800 hover:bg-zinc-700 px-4 py-1.5 rounded-full transition-all border border-zinc-700">
                ← 一覧に戻る（{batch.items.length} ファイル）
              </button>
            )}
            <div className="grid lg:grid-cols-12 gap-8 items-stretch">
              {/* Preview Box */}
              <div className="lg:col-span-5 bg-zinc-900 rounded-[2rem] border border-zinc-800 overflow-hidden relative shadow-2xl">
                {metadata.mimeType.startsWith('image/') && !/\.(dng|cr2|cr3|arw|nef|nrw|raf|rw2|orf|srw|x3f|tiff?)$/i.test(metadata.fileName) ? (
                  <img src={metadata.previewUrl} alt="preview" className="w-full h-full object-contain bg-zinc-950 min-h-[300px]" />
                ) : metadata.mimeType.startsWith('video/') ? (
                  <video src={metadata.previewUrl} className="w-full h-full object-contain bg-zinc-950 min-h-[300px]" controls muted />
                ) : /\.(dng|cr2|cr3|arw|nef|nrw|raf|rw2|orf|srw|x3f|tiff?)$/i.test(metadata.fileName) ? (
                  <div className="w-full h-full flex flex-col items-stretch justify-start min-h-[300px] bg-zinc-950/80 rounded-[2rem] overflow-hidden">
                    {/* ここで新しく作ったWASM対応のRawDataViewerを呼び出します */}
                    <RawDataViewer file={currentFile} />
                  </div>
                ) : (
                  <div className="w-full h-full flex flex-col items-center justify-center gap-4 min-h-[300px]">
                    <div className="w-24 h-24 bg-zinc-800 rounded-full flex items-center justify-center text-zinc-500"><Music size={40}/></div>
                    <p className="text-zinc-500 font-mono text-xs uppercase tracking-widest">音声ペイロードのみ</p>
                  </div>
                )}
                {metadata.standardLabel && (
                  <div className="absolute top-4 left-4 bg-blue-600 text-white text-[10px] font-black px-3 py-1 rounded-full shadow-lg uppercase tracking-tighter">
                    規格: {metadata.standardLabel}
                  </div>
                )}
              </div>

              {/* Basic Info Box */}
              <div className="lg:col-span-7 bg-zinc-900/40 p-8 rounded-[2.5rem] border border-zinc-800 flex flex-col justify-between space-y-6">
                <div className="space-y-4">
                  <div className="flex items-center gap-3">
                    <span className="bg-zinc-800 text-zinc-400 text-[10px] font-bold px-2.5 py-1 rounded-md border border-zinc-700 uppercase">{metadata.mimeType}</span>
                    <span className="flex items-center gap-1.5 text-green-500 text-[10px] font-black uppercase tracking-widest"><ShieldCheck size={14}/> 高精度データ抽出完了</span>
                  </div>
                  <h2 className="text-3xl font-black truncate leading-tight tracking-tight">{metadata.fileName}</h2>
                </div>
                
                <div className="grid grid-cols-2 md:grid-cols-3 gap-6 pt-4">
                  <div className="space-y-1">
                    <p className="text-zinc-500 text-[10px] uppercase font-bold tracking-widest flex items-center gap-1.5"><HardDrive size={12}/> ファイルサイズ</p>
                    <p className="text-xl font-black font-mono">{formatBytes(metadata.fileSize)}</p>
                  </div>
                  <div className="space-y-1">
                    <p className="text-zinc-500 text-[10px] uppercase font-bold tracking-widest flex items-center gap-1.5"><Maximize2 size={12}/> 解像度</p>
                    <p className="text-xl font-black font-mono">{metadata.width ? `${metadata.width}×${metadata.height}` : 'N/A'}</p>
                  </div>
                  <div className="space-y-1">
                    <p className="text-zinc-500 text-[10px] uppercase font-bold tracking-widest flex items-center gap-1.5"><Clock size={12}/> 再生時間</p>
                    <p className="text-xl font-black font-mono">{metadata.duration ? formatDuration(metadata.duration) : 'N/A'}</p>
                  </div>
                </div>
              </div>
            </div>

            <div className="flex gap-3 flex-wrap">
              <button
                onClick={copyMetadataToClipboard}
                title="キーボード: C キー"
                className={`flex items-center gap-2 px-4 py-2 rounded-full text-xs font-bold uppercase transition-all border ${
                  copiedToClipboard
                    ? 'bg-green-500/20 border-green-500/50 text-green-400'
                    : 'bg-blue-500/10 border-blue-500/30 text-blue-400 hover:border-blue-500/50 hover:bg-blue-500/20'
                }`}
              >
                {copiedToClipboard ? (
                  <>
                    <Check size={16} />
                    コピーしました
                  </>
                ) : (
                  <>
                    <Copy size={16} />
                    メタデータをコピー <span className="hidden sm:inline text-current/60 ml-1">[C]</span>
                  </>
                )}
              </button>
            </div>

            <section className="space-y-4">
              <div className="flex items-center gap-4 px-2">
                <h3 className="text-xs font-black uppercase tracking-[0.2em] text-zinc-500 flex items-center gap-2">
                  <Settings size={14} className="text-blue-500"/> 詳細テクニカルプロファイリング
                </h3>
                <div className="flex-1 h-[1px] bg-zinc-800/50"></div>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
                <div className="md:col-span-2 bg-zinc-900/20 border border-zinc-800 rounded-3xl p-6 space-y-6">
                  <div className="flex items-center justify-between">
                    <div className="space-y-1">
                      <p className="text-[10px] font-bold text-zinc-500 uppercase flex items-center gap-2"><Zap size={14}/> データ密度と圧縮効率</p>
                      <h4 className="text-lg font-bold text-zinc-200">圧縮効率分析</h4>
                    </div>
                    {metadata.compressionRatio && (
                       <div className="text-right">
                         <p className="text-2xl font-black text-blue-500">{metadata.compressionRatio.toFixed(1)}%</p>
                         <p className="text-[9px] text-zinc-600 font-bold uppercase tracking-widest">RAWサイズ比率</p>
                       </div>
                    )}
                  </div>
                  
                  <div className="grid grid-cols-2 gap-4">
                    <div className="bg-zinc-950/50 border border-zinc-800/50 p-4 rounded-2xl">
                      <p className="text-[10px] text-zinc-500 font-bold uppercase mb-1">推定非圧縮サイズ</p>
                      <p className="text-lg font-mono font-bold text-zinc-300">{formatBytes(metadata.uncompressedSize || 0)}</p>
                    </div>
                    <div className="bg-zinc-950/50 border border-zinc-800/50 p-4 rounded-2xl">
                      <p className="text-[10px] text-zinc-500 font-bold uppercase mb-1">総ビットレート（コンテナ込み）</p>
                      <p className="text-lg font-mono font-bold text-zinc-300">{formatBitrate(metadata.totalBitrate)}</p>
                    </div>
                    {(['video', 'audio'] as const).map(type => {
                      const tracks = metadata.tracks?.filter(t => t.type === type) ?? [];
                      const bitrate = type === 'video' ? metadata.videoBitrate : metadata.audioBitrate;
                      if (!metadata.duration) return null; // 画像など
                      if (metadata.tracks ? tracks.length === 0 : type === 'video' && !metadata.width) return null;
                      return (
                        <div key={type} className="bg-zinc-950/50 border border-zinc-800/50 p-4 rounded-2xl">
                          <p className="text-[10px] text-zinc-500 font-bold uppercase mb-1">{type === 'video' ? '映像' : '音声'}ビットレート</p>
                          <p className="text-lg font-mono font-bold text-zinc-300">{formatBitrate(bitrate)}</p>
                          {tracks.length > 0 && (
                            <p className="text-[10px] text-zinc-600 font-mono mt-1">{tracks.map(t => t.codec ?? '?').join(' / ')}</p>
                          )}
                        </div>
                      );
                    })}
                  </div>
                  {metadata.duration && !metadata.tracks && (
                    <p className="text-[10px] text-zinc-600 leading-relaxed">
                      映像・音声別のビットレートは MP4 / MOV / M4A 形式のみ対応しています。この形式では総ビットレートのみ表示します。
                    </p>
                  )}
                </div>

                <div className="bg-blue-600/5 border border-blue-500/20 rounded-3xl p-6 flex flex-col justify-between">
                   {metadata.printSizes ? (
                     <>
                       <div className="space-y-1">
                         <p className="text-[10px] font-bold text-blue-400 uppercase flex items-center gap-2"><Printer size={14}/> 印刷仕様</p>
                         <h4 className="text-lg font-bold">印刷サイズ推定</h4>
                       </div>
                       <div className="space-y-3 pt-4">
                         {metadata.printSizes.map(p => (
                           <div key={p.dpi} className="flex justify-between items-center text-xs">
                             <span className="text-zinc-500 font-bold">{p.dpi} DPI</span>
                             <span className="font-mono text-zinc-200 font-bold">{p.widthCm.toFixed(1)} x {p.heightCm.toFixed(1)} cm</span>
                           </div>
                         ))}
                       </div>
                     </>
                   ) : metadata.storageOneHour ? (
                     <>
                       <div className="space-y-1">
                         <p className="text-[10px] font-bold text-blue-400 uppercase flex items-center gap-2"><Database size={14}/> ストレージ要件</p>
                         <h4 className="text-lg font-bold">1時間あたりの占有量</h4>
                       </div>
                       <div className="pt-4">
                         <p className="text-3xl font-black text-blue-500 font-mono tracking-tighter">
                           {formatBytes(metadata.storageOneHour)}
                         </p>
                         <p className="text-[10px] text-zinc-500 mt-2 leading-relaxed">
                           このビットレートで収録した場合の推定ストレージ使用量です。
                         </p>
                       </div>
                     </>
                   ) : (
                     <div className="h-full flex items-center justify-center">
                        <p className="text-zinc-600 text-[10px] font-bold uppercase tracking-widest italic">追加の技術指標なし</p>
                     </div>
                   )}
                </div>
              </div>

              <InfoGrid items={[
                { label: 'アスペクト比', value: metadata.aspectRatio, icon: <Maximize2 size={18}/> },
                { label: 'サンプリング周波数', value: metadata.sampleRate ? `${(metadata.sampleRate / 1000).toFixed(1)} kHz` : 'N/A', icon: <Activity size={18}/> },
                { label: 'チャンネル数', value: metadata.channels ? `${metadata.channels} ch` : 'N/A', icon: <Settings size={18}/> },
              ]} />
            </section>

            <section className="space-y-4">
              <MetadataSection
                title="カラー / プロファイル情報"
                icon={<Palette size={14} />}
                accentClass="bg-purple-500/10 text-purple-400"
                items={[
                  { label: '幅（ピクセル）', value: metadata.colorInfo?.width },
                  { label: '高さ（ピクセル）', value: metadata.colorInfo?.height },
                  { label: 'カラーモデル', value: metadata.colorInfo?.colorModel },
                  { label: 'カラースペース', value: metadata.colorInfo?.colorSpace },
                  { label: 'プロファイル名', value: metadata.colorInfo?.profileName },
                  { label: 'ビット深度', value: metadata.colorInfo?.bitDepth !== undefined ? `${metadata.colorInfo.bitDepth} bit` : undefined },
                  { label: '方向', value: formatOrientation(metadata.colorInfo?.orientation) },
                ]}
              />

              <MetadataSection
                title="EXIF カメラ情報"
                icon={<Camera size={14} />}
                accentClass="bg-blue-500/10 text-blue-400"
                items={[
                  { label: '絞り値', value: formatAperture(metadata.exif?.aperture) },
                  { label: 'Fナンバー', value: metadata.exif?.aperture !== undefined ? metadata.exif.aperture.toFixed(1) : undefined },
                  { label: '輝度値', value: metadata.exif?.brightness !== undefined ? metadata.exif.brightness.toFixed(2) : undefined },
                  { label: 'カスタムレンダリング', value: formatCustomRendering(metadata.exif?.customRendering) },
                  { label: 'デジタル化日時', value: metadata.exif?.dateTimeDigitized },
                  { label: 'オリジナル作成日時', value: metadata.exif?.dateTimeOriginal },
                  { label: 'Exifバージョン', value: metadata.exif?.exifVersion },
                  { label: '露出補正値', value: metadata.exif?.exposureCompensation !== undefined ? metadata.exif.exposureCompensation.toFixed(2) : undefined },
                  { label: '露出モード', value: formatExposureProgram(metadata.exif?.exposureProgram) },
                  { label: '露出プログラム', value: formatExposureProgram(metadata.exif?.exposureProgram) },
                  { label: '露出時間', value: formatExposure(metadata.exif?.exposureTime) },
                  { label: 'フラッシュ', value: formatFlash(metadata.exif?.flash) },
                  { label: '焦点距離', value: formatFocalLength(metadata.exif?.focalLength) },
                  { label: '35mm換算レンズ焦点距離', value: formatFocalLength(metadata.exif?.focalLength35) },
                  { label: 'ISO感度', value: metadata.exif?.iso },
                  { label: 'レンズ製造元', value: metadata.exif?.lensMake },
                  { label: 'レンズ名', value: metadata.exif?.lensModel },
                  { label: 'シャッタースピード', value: metadata.exif?.shutterSpeed !== undefined ? formatExposure(Math.pow(2, -metadata.exif.shutterSpeed)) : metadata.exif?.exposureTime !== undefined ? formatExposure(metadata.exif.exposureTime) : undefined },
                  { label: '被写体領域', value: metadata.exif?.subjectArea?.join(', ') },
                  { label: 'ホワイトバランス', value: formatWhiteBalance(metadata.exif?.whiteBalance) },
                  { label: 'カメラメーカー', value: metadata.exif?.make },
                  { label: 'カメラモデル', value: metadata.exif?.model },
                  { label: '測光モード', value: metadata.exif?.meteringMode !== undefined ? String(metadata.exif.meteringMode) : undefined },
                  { label: 'ソフトウェア', value: metadata.exif?.software },
                ]}
              />

              <MetadataSection
                title="GPS 位置情報"
                icon={<MapPin size={14} />}
                accentClass="bg-green-500/10 text-green-400"
                items={[
                  { label: '高度', value: metadata.gps?.altitude !== undefined ? `${metadata.gps.altitude.toFixed(1)} m` : undefined },
                  { label: '高度の基準', value: metadata.gps?.altitudeRef === 0 ? '海抜上' : metadata.gps?.altitudeRef === 1 ? '海抜下' : undefined },
                  { label: 'GPS日付', value: metadata.gps?.gpsDateStamp },
                  { label: '目的地の方向', value: metadata.gps?.destDirection !== undefined ? `${metadata.gps.destDirection.toFixed(1)}°` : undefined },
                  { label: '目的地の方向の単位', value: metadata.gps?.destDirectionRef },
                  { label: '画像の方向', value: metadata.gps?.imgDirection !== undefined ? `${metadata.gps.imgDirection.toFixed(1)}°` : undefined },
                  { label: '画像の方向の単位', value: metadata.gps?.imgDirectionRef },
                  { label: '緯度', value: formatGpsCoord(metadata.gps?.latitude, true) },
                  { label: '経度', value: formatGpsCoord(metadata.gps?.longitude, false) },
                  { label: '速度', value: metadata.gps?.speed !== undefined ? metadata.gps.speed.toFixed(2) : undefined },
                  { label: '速度の単位', value: metadata.gps?.speedRef },
                  { label: 'GPS時刻', value: metadata.gps?.gpsTimeStamp },
                ]}
              />

              <MetadataSection
                title="TIFF / 画像仕様"
                icon={<FileImage size={14} />}
                accentClass="bg-amber-500/10 text-amber-400"
                items={[
                  { label: '圧縮の種類', value: formatCompression(metadata.tiff?.compression) },
                  { label: '日時', value: metadata.tiff?.dateTime },
                  { label: '製造元', value: metadata.tiff?.make },
                  { label: '機種名', value: metadata.tiff?.model },
                  { label: '画素構成', value: formatPhotometricInterpretation(metadata.tiff?.photometricInterpretation) },
                  { label: '使用ソフトウェア名', value: metadata.tiff?.software },
                ]}
              />

              <MetadataSection
                title="DNG / RAW プロファイル"
                icon={<Layers size={14} />}
                accentClass="bg-rose-500/10 text-rose-400"
                items={[
                  { label: 'AnalogBalance', value: formatMatrix(metadata.dng?.analogBalance) },
                  { label: 'AsShotNeutral', value: formatMatrix(metadata.dng?.asShotNeutral) },
                  { label: 'BaselineExposure', value: metadata.dng?.baselineExposure !== undefined ? metadata.dng.baselineExposure.toFixed(4) : undefined },
                  { label: 'BaselineSharpness', value: metadata.dng?.baselineSharpness !== undefined ? metadata.dng.baselineSharpness.toFixed(4) : undefined },
                  { label: 'BlackLevel', value: Array.isArray(metadata.dng?.blackLevel) ? (metadata.dng.blackLevel as number[]).join(', ') : metadata.dng?.blackLevel !== undefined ? String(metadata.dng.blackLevel) : undefined },
                  { label: 'CalibrationIlluminant1', value: formatIlluminant(metadata.dng?.calibrationIlluminant1) },
                  { label: 'CalibrationIlluminant2', value: formatIlluminant(metadata.dng?.calibrationIlluminant2) },
                  { label: 'ColorMatrix1', value: formatMatrix(metadata.dng?.colorMatrix1) },
                  { label: 'ColorMatrix2', value: formatMatrix(metadata.dng?.colorMatrix2) },
                  { label: 'DefaultBlackRender', value: metadata.dng?.defaultBlackRender !== undefined ? String(metadata.dng.defaultBlackRender) : undefined },
                  { label: 'DNG出力バージョン', value: metadata.dng?.dngOutVersion },
                  { label: 'DNGバージョン', value: Array.isArray(metadata.dng?.dngVersion) ? (metadata.dng.dngVersion as number[]).join('.') : metadata.dng?.dngVersion !== undefined ? String(metadata.dng.dngVersion) : undefined },
                  { label: 'NoiseProfile', value: Array.isArray(metadata.dng?.noiseProfile) ? `[${(metadata.dng.noiseProfile as number[]).length} values]` : undefined },
                  { label: 'NoiseReductionApplied', value: formatNoiseReduction(metadata.dng?.noiseReductionApplied) },
                  { label: 'WhiteLevel', value: metadata.dng?.whiteLevel },
                  { label: 'カメラの固有名称', value: metadata.dng?.uniqueCameraModel },
                ]}
              />
            </section>

            {/\.(dng|cr2|cr3|arw|nef|nrw|raf|rw2|orf|srw|x3f|tiff?)$/i.test(metadata.fileName) && (
              <button
                onClick={() => {
                  const rawMetadata = (window as any).debugRawMetadata;
                  setDebugInfo(rawMetadata);
                  setShowDebug(!showDebug);
                }}
                className="w-full bg-zinc-900/40 border border-zinc-800/50 p-4 rounded-[2rem] text-left hover:border-zinc-700 transition-all"
              >
                <p className="text-xs text-zinc-500 font-bold uppercase tracking-widest">
                  {showDebug ? '▼' : '▶'} RAW デバッグ情報（GitHub確認用）
                </p>
              </button>
            )}

            {showDebug && debugInfo && (
              <div className="bg-zinc-900/20 border border-zinc-800/50 p-6 rounded-[2rem] font-mono text-[10px] overflow-auto max-h-96">
                <p className="text-zinc-300 mb-2">
                  <strong>ファイル:</strong> {debugInfo.fileName}
                </p>
                <p className="text-zinc-300 mb-4">
                  <strong>ファイルサイズ:</strong> {formatBytes(debugInfo.fileSize)}
                </p>
                <details className="space-y-2">
                  <summary className="text-blue-400 cursor-pointer font-bold">TIFF 情報 (展開)</summary>
                  <pre className="text-zinc-400 bg-zinc-950/50 p-2 rounded overflow-x-auto">
                    {JSON.stringify(debugInfo.exifData.tiff, null, 2)}
                  </pre>
                </details>
                <details className="space-y-2 mt-2">
                  <summary className="text-blue-400 cursor-pointer font-bold">DNG 情報 (展開)</summary>
                  <pre className="text-zinc-400 bg-zinc-950/50 p-2 rounded overflow-x-auto">
                    {JSON.stringify(debugInfo.exifData.dng, null, 2)}
                  </pre>
                </details>
                <details className="space-y-2 mt-2">
                  <summary className="text-blue-400 cursor-pointer font-bold">ColorInfo (展開)</summary>
                  <pre className="text-zinc-400 bg-zinc-950/50 p-2 rounded overflow-x-auto">
                    {JSON.stringify(debugInfo.exifData.colorInfo, null, 2)}
                  </pre>
                </details>
                <details className="space-y-2 mt-2">
                  <summary className="text-blue-400 cursor-pointer font-bold">EXIF (展開)</summary>
                  <pre className="text-zinc-400 bg-zinc-950/50 p-2 rounded overflow-x-auto">
                    {JSON.stringify(debugInfo.exifData.exif, null, 2)}
                  </pre>
                </details>
              </div>
            )}

            <div className="bg-zinc-900/40 border border-zinc-800 p-6 rounded-[2rem] flex flex-col md:flex-row items-center justify-between gap-6">
              <div className="flex items-start gap-4 max-w-2xl">
                <span className="text-blue-500 shrink-0 mt-1"><Info size={18}/></span>
                <p className="text-xs text-zinc-400 leading-relaxed">
                  <span className="text-zinc-200 font-bold">プロのヒント:</span>
                  {metadata.mimeType.startsWith('image/')
                    ? " 圧縮率が5%を下回る場合、高度な効率化コーデック（WebP/AVIF等）または大きな情報欠損が発生している可能性があります。"
                    : " コンテナの構造（MP4/MOV等）によって総ビットレートと実効ビットレートには僅かな差が生じます。"}
                </p>
              </div>
              <div className="shrink-0 font-mono text-[10px] text-zinc-600 uppercase tracking-[0.2em]">
                技術解析エンジン / セキュアモード（オフライン対応）
              </div>
            </div>
          </div>
        )}
      </main>

      <footer className="p-8 border-t border-zinc-800 flex flex-col md:flex-row items-center justify-between gap-4">
        <div className="flex items-center gap-4">
          <p className="text-zinc-600 text-[10px] font-mono tracking-tight uppercase">MediaProbe 技術仕様解析エンジン © 2024</p>
          <div className="w-[1px] h-3 bg-zinc-800"></div>
          <p className="text-zinc-600 text-[10px] font-mono tracking-tight uppercase">高精度メディアプロファイラー</p>
        </div>
        <p className="text-zinc-700 text-[10px] font-mono uppercase tracking-widest">映像資産管理・品質管理向けツール</p>
      </footer>
    </div>
  );
};

export default App;
