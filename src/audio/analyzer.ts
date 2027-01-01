import type {AnalyzedTrack} from '../types/game';
import {analyzeSamples, type AnalysisOptions, type AnalysisProgress, type AnalysisResult} from './dsp';

export type {AnalysisProgress} from './dsp';

interface WorkerRequest {
  type: 'analyze';
  id: number;
  channels: Float32Array[];
  sampleRate: number;
  length: number;
  duration: number;
  options: Omit<AnalysisOptions, 'onProgress' | 'cooperativeYield'>;
}

type WorkerResponse =
  | {type: 'progress'; id: number; progress: AnalysisProgress}
  | {type: 'done'; id: number; result: AnalysisResult}
  | {type: 'error'; id: number; message: string};

interface Pending {
  resolve: (r: AnalysisResult) => void;
  reject: (e: Error) => void;
  onProgress?: (p: AnalysisProgress) => void;
}

let sharedWorker: Worker | null = null;
let workerBroken = false;
let nextId = 1;
const pending = new Map<number, Pending>();

function getWorker(): Worker | null {
  if (workerBroken) return null;
  if (sharedWorker) return sharedWorker;
  if (typeof Worker === 'undefined') return null;
  try {
    const w = new Worker(new URL('./analyzer.worker.ts', import.meta.url), {type: 'module'});
    w.onmessage = (e: MessageEvent<WorkerResponse>) => {
      const msg = e.data;
      const job = pending.get(msg.id);
      if (!job) return;
      if (msg.type === 'progress') {
        job.onProgress?.(msg.progress);
      } else if (msg.type === 'done') {
        pending.delete(msg.id);
        job.resolve(msg.result);
      } else {
        pending.delete(msg.id);
        job.reject(new Error(msg.message));
      }
    };
    w.onerror = () => {
      workerBroken = true;
      sharedWorker = null;
      for (const [, job] of pending) job.reject(new Error('分析 Worker 启动失败，改用主线程'));
      pending.clear();
    };
    sharedWorker = w;
    return w;
  } catch {
    workerBroken = true;
    return null;
  }
}

/**
 * 客户端音频分析入口：优先在 Web Worker 内跑 DSP（不阻塞 UI、无需让出宏任务），
 * 不可用时回退到主线程同步 DSP（仍按宏任务让出保证进度可见）。
 * 返回对象保留原始 audioBuffer 供播放使用。
 */
export async function analyzeAudioBuffer(
  audioBuffer: AudioBuffer,
  options: AnalysisOptions
): Promise<AnalyzedTrack> {
  const channels: Float32Array[] = [];
  for (let c = 0; c < audioBuffer.numberOfChannels; c++) {
    channels.push(audioBuffer.getChannelData(c).slice());
  }
  const {onProgress, ...rest} = options;

  let result: AnalysisResult;
  const w = getWorker();
  if (w) {
    try {
      result = await new Promise<AnalysisResult>((resolve, reject) => {
        const id = nextId++;
        pending.set(id, {resolve, reject, onProgress});
        const req: WorkerRequest = {
          type: 'analyze', id,
          channels,
          sampleRate: audioBuffer.sampleRate,
          length: audioBuffer.length,
          duration: audioBuffer.duration,
          options: rest,
        };
        w.postMessage(req, channels.map((c) => c.buffer));
      });
    } catch {
      // Worker 侧失败：声道缓冲可能已被 transfer，重新从 audioBuffer 拷贝一份在主线程重跑
      const fresh = Array.from({length: audioBuffer.numberOfChannels}, (_, c) => audioBuffer.getChannelData(c).slice());
      result = await analyzeSamples(fresh, audioBuffer.sampleRate, audioBuffer.length, audioBuffer.duration,
        {...options, cooperativeYield: true});
    }
  } else {
    result = await analyzeSamples(channels, audioBuffer.sampleRate, audioBuffer.length, audioBuffer.duration,
      {...options, cooperativeYield: true});
  }

  return {...result, audioBuffer};
}
