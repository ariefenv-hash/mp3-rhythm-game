import {analyzeSamples, type AnalysisOptions} from './dsp';

interface Req {
  type: 'analyze';
  id: number;
  channels: Float32Array[];
  sampleRate: number;
  length: number;
  duration: number;
  options: Omit<AnalysisOptions, 'onProgress' | 'cooperativeYield'>;
}

const ctx = self as unknown as {
  onmessage: ((e: MessageEvent<Req>) => void) | null;
  postMessage: (m: unknown) => void;
};

ctx.onmessage = async (e: MessageEvent<Req>) => {
  const {id, channels, sampleRate, length, duration, options} = e.data;
  try {
    const result = await analyzeSamples(channels, sampleRate, length, duration, {
      ...options,
      cooperativeYield: false,
      onProgress: (p) => ctx.postMessage({type: 'progress', id, progress: p}),
    });
    ctx.postMessage({type: 'done', id, result});
  } catch (err) {
    ctx.postMessage({type: 'error', id, message: err instanceof Error ? err.message : String(err)});
  }
};
