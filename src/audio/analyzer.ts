import {
  type AnalyzedTrack,
  type ChartNote,
  type Difficulty,
  type LaneIndex,
  MAX_AUDIO_DURATION_SEC,
} from '../types/game';

export interface AnalysisProgress {
  stage: string;
  percent: number;
}

interface DetectedOnset {
  time: number;
  strength: number;
  /** Spectral centroid normalized 0..1 across low..high bands */
  brightness: number;
  /** Strongest frequency band 0..3 (low, low-mid, high-mid, high) */
  band: LaneIndex;
  /** Local sustained energy right after onset (for hold note generation) */
  sustainRatio: number;
}

/** In-place iterative radix-2 Cooley-Tukey FFT on Float32Array real/imag buffers */
function fftInPlace(real: Float32Array, imag: Float32Array): void {
  const n = real.length;
  let j = 0;
  for (let i = 1; i < n; i++) {
    let bit = n >> 1;
    for (; j & bit; bit >>= 1) {
      j ^= bit;
    }
    j ^= bit;
    if (i < j) {
      const tr = real[i];
      real[i] = real[j];
      real[j] = tr;
      const ti = imag[i];
      imag[i] = imag[j];
      imag[j] = ti;
    }
  }

  for (let len = 2; len <= n; len <<= 1) {
    const ang = (-2 * Math.PI) / len;
    const wlenR = Math.cos(ang);
    const wlenI = Math.sin(ang);
    const half = len >> 1;
    for (let i = 0; i < n; i += len) {
      let wr = 1;
      let wi = 0;
      for (let k = 0; k < half; k++) {
        const uR = real[i + k];
        const uI = imag[i + k];
        const vR = real[i + k + half] * wr - imag[i + k + half] * wi;
        const vI = real[i + k + half] * wi + imag[i + k + half] * wr;
        real[i + k] = uR + vR;
        imag[i + k] = uI + vI;
        real[i + k + half] = uR - vR;
        imag[i + k + half] = uI - vI;
        const nextWr = wr * wlenR - wi * wlenI;
        wi = wr * wlenI + wi * wlenR;
        wr = nextWr;
      }
    }
  }
}

function yieldFrame(): Promise<void> {
  return new Promise((resolve) => {
    window.setTimeout(resolve, 0);
  });
}

function clamp(v: number, lo: number, hi: number): number {
  return Math.max(lo, Math.min(hi, v));
}

function median(values: number[]): number {
  if (values.length === 0) return 0;
  const sorted = [...values].sort((a, b) => a - b);
  const mid = sorted.length >> 1;
  return sorted.length % 2 === 0 ? (sorted[mid - 1] + sorted[mid]) * 0.5 : sorted[mid];
}

/** Downmix AudioBuffer to mono Float32Array at ~22050 Hz for fast, accurate rhythm DSP */
function mixdownToMono(buffer: AudioBuffer, targetRate = 22050): {samples: Float32Array; sampleRate: number} {
  const numChannels = buffer.numberOfChannels;
  const srcRate = buffer.sampleRate;
  const srcLen = buffer.length;
  const step = srcRate > targetRate * 1.45 ? Math.max(1, Math.round(srcRate / targetRate)) : 1;
  const outRate = srcRate / step;
  const outLen = Math.floor(srcLen / step);
  const out = new Float32Array(outLen);

  const channels: Float32Array[] = [];
  for (let c = 0; c < numChannels; c++) {
    channels.push(buffer.getChannelData(c));
  }

  const invCh = 1 / Math.max(1, numChannels);
  if (step === 1) {
    for (let i = 0; i < outLen; i++) {
      let sum = 0;
      for (let c = 0; c < numChannels; c++) sum += channels[c][i];
      out[i] = sum * invCh;
    }
  } else {
    // Simple box-car anti-aliasing average over `step` samples
    for (let i = 0; i < outLen; i++) {
      const base = i * step;
      let sum = 0;
      for (let s = 0; s < step; s++) {
        for (let c = 0; c < numChannels; c++) {
          sum += channels[c][base + s];
        }
      }
      out[i] = (sum * invCh) / step;
    }
  }

  return {samples: out, sampleRate: outRate};
}

/** Compute normalized waveform preview peaks (160 bars) and smoothed energy curve */
function buildWaveform(samples: Float32Array, bins = 160): {waveform: number[]; energyCurve: number[]} {
  const waveform = new Array<number>(bins).fill(0);
  const energyCurve = new Array<number>(bins).fill(0);
  const len = samples.length;
  if (len === 0) return {waveform, energyCurve};

  const blockSize = Math.max(1, Math.floor(len / bins));
  let maxPeak = 0.0001;
  let maxRms = 0.0001;

  for (let b = 0; b < bins; b++) {
    const start = b * blockSize;
    const end = b === bins - 1 ? len : Math.min(len, start + blockSize);
    let peak = 0;
    let sq = 0;
    // Stride if huge track to stay instantaneous
    const stride = Math.max(1, Math.floor((end - start) / 2048));
    let count = 0;
    for (let i = start; i < end; i += stride) {
      const v = Math.abs(samples[i]);
      if (v > peak) peak = v;
      sq += v * v;
      count++;
    }
    const rms = count > 0 ? Math.sqrt(sq / count) : 0;
    waveform[b] = peak;
    energyCurve[b] = rms;
    if (peak > maxPeak) maxPeak = peak;
    if (rms > maxRms) maxRms = rms;
  }

  for (let b = 0; b < bins; b++) {
    waveform[b] = clamp(waveform[b] / maxPeak, 0.04, 1);
    energyCurve[b] = clamp(energyCurve[b] / maxRms, 0, 1);
  }
  return {waveform, energyCurve};
}

/** Estimate BPM via weighted autocorrelation with parabolic interpolation & prior */
function estimateBpm(
  onsetEnv: Float32Array,
  frameRate: number,
  minBpm = 68,
  maxBpm = 186
): {bpm: number; confidence: number} {
  const n = onsetEnv.length;
  if (n < Math.floor(frameRate * 2)) {
    return {bpm: 120, confidence: 0.2};
  }

  // Smooth onset envelope slightly for tempo periodicity
  const smooth = new Float32Array(n);
  for (let i = 1; i < n - 1; i++) {
    smooth[i] = onsetEnv[i - 1] * 0.2 + onsetEnv[i] * 0.6 + onsetEnv[i + 1] * 0.2;
  }

  // Subtract local mean to suppress DC bias
  let mean = 0;
  for (let i = 0; i < n; i++) mean += smooth[i];
  mean /= n;
  for (let i = 0; i < n; i++) smooth[i] = Math.max(0, smooth[i] - mean * 0.45);

  const minLag = Math.max(4, Math.floor((60 * frameRate) / maxBpm));
  const maxLag = Math.min(Math.floor(n * 0.4), Math.ceil((60 * frameRate) / minBpm));
  if (maxLag <= minLag + 2) {
    return {bpm: 120, confidence: 0.2};
  }

  const ac = new Float32Array(maxLag + 2);
  // Use up to ~120 seconds from the most energetic portion for speed & accuracy
  const windowFrames = Math.min(n, Math.floor(frameRate * 120));
  const startOffset = n > windowFrames ? Math.floor((n - windowFrames) * 0.25) : 0;

  let maxRaw = 0.0001;
  for (let lag = minLag - 1; lag <= maxLag + 1; lag++) {
    let sum = 0;
    const limit = startOffset + windowFrames - lag;
    for (let i = startOffset; i < limit; i++) {
      sum += smooth[i] * smooth[i + lag];
    }
    const norm = sum / Math.max(1, limit - startOffset);
    ac[lag] = norm;
    if (norm > maxRaw) maxRaw = norm;
  }

  // Apply gentle perceptual tempo prior centered at 120 BPM (log-normal)
  const logCenter = Math.log2(120);
  const sigma = 0.58; // octaves
  let bestLag = minLag;
  let bestScore = -1;
  let secondScore = -1;

  for (let lag = minLag; lag <= maxLag; lag++) {
    const bpm = (60 * frameRate) / lag;
    // Slight harmonic reinforcement from 2x lag (half-time) and 0.5x lag (double-time)
    let score = ac[lag] / maxRaw;
    const doubleLag = lag * 2;
    if (doubleLag <= maxLag) score += 0.22 * (ac[doubleLag] / maxRaw);
    const halfLag = Math.round(lag / 2);
    if (halfLag >= minLag) score += 0.14 * (ac[halfLag] / maxRaw);

    const prior = Math.exp(-0.5 * Math.pow((Math.log2(bpm) - logCenter) / sigma, 2));
    const weighted = score * (0.62 + 0.38 * prior);

    if (weighted > bestScore) {
      if (Math.abs(lag - bestLag) > 3) secondScore = bestScore;
      bestScore = weighted;
      bestLag = lag;
    } else if (Math.abs(lag - bestLag) > 3 && weighted > secondScore) {
      secondScore = weighted;
    }
  }

  // Parabolic interpolation around bestLag for sub-frame BPM accuracy
  let refinedLag = bestLag;
  if (bestLag > minLag && bestLag < maxLag) {
    const y0 = ac[bestLag - 1];
    const y1 = ac[bestLag];
    const y2 = ac[bestLag + 1];
    const denom = 2 * (y0 - 2 * y1 + y2);
    if (Math.abs(denom) > 1e-8) {
      const shift = clamp((y0 - y2) / denom, -0.5, 0.5);
      refinedLag = bestLag + shift;
    }
  }

  let bpm = (60 * frameRate) / refinedLag;
  // Normalize extreme octaves toward playable 72..176 range
  while (bpm < 72) bpm *= 2;
  while (bpm > 176) bpm *= 0.5;
  // Snap softly if very close to an integer BPM (common for produced music)
  const nearestInt = Math.round(bpm);
  if (Math.abs(bpm - nearestInt) < 0.28) bpm = nearestInt;
  bpm = Number(bpm.toFixed(1));

  const confidence =
    secondScore > 0 ? clamp((bestScore - secondScore * 0.55) / Math.max(0.01, bestScore), 0.2, 0.98) : 0.72;

  return {bpm, confidence};
}

/**
 * Ellis-style Dynamic Programming beat tracker: locks beats onto real acoustic
 * onsets while allowing gradual tempo elasticity for human-played tracks.
 */
function trackBeatsDP(
  onsetEnv: Float32Array,
  frameRate: number,
  bpm: number,
  duration: number
): {beatTimes: number[]; measureTimes: number[]} {
  const n = onsetEnv.length;
  const periodFrames = (60 * frameRate) / bpm;
  if (n < 16 || periodFrames < 4) {
    const fallbackBeats: number[] = [];
    const periodSec = 60 / bpm;
    for (let t = 0; t < duration; t += periodSec) fallbackBeats.push(t);
    const measureTimes = fallbackBeats.filter((_, idx) => idx % 4 === 0);
    return {beatTimes: fallbackBeats, measureTimes};
  }

  // Smooth onset curve slightly so beat locking is robust against jitter
  const localScore = new Float32Array(n);
  let maxVal = 0.0001;
  for (let i = 0; i < n; i++) {
    const a = i > 0 ? onsetEnv[i - 1] : 0;
    const b = onsetEnv[i];
    const c = i < n - 1 ? onsetEnv[i + 1] : 0;
    const v = a * 0.2 + b * 0.6 + c * 0.2;
    localScore[i] = v;
    if (v > maxVal) maxVal = v;
  }
  for (let i = 0; i < n; i++) localScore[i] /= maxVal;

  const minStep = Math.max(4, Math.floor(periodFrames * 0.55));
  const maxStep = Math.ceil(periodFrames * 1.65);
  const alpha = 12.0; // transition smoothness tightness

  const cumScore = new Float32Array(n);
  const backPtr = new Int32Array(n).fill(-1);

  for (let i = 0; i < n; i++) {
    let bestPrevScore = 0;
    let bestPrev = -1;
    const lo = Math.max(0, i - maxStep);
    const hi = i - minStep;
    for (let j = lo; j <= hi; j++) {
      const dist = i - j;
      const logRatio = Math.log(dist / periodFrames);
      const penalty = -alpha * logRatio * logRatio;
      const candidate = cumScore[j] + penalty;
      if (candidate > bestPrevScore || bestPrev === -1) {
        bestPrevScore = candidate;
        bestPrev = j;
      }
    }
    if (bestPrev !== -1 && bestPrevScore > 0) {
      cumScore[i] = localScore[i] + bestPrevScore;
      backPtr[i] = bestPrev;
    } else {
      cumScore[i] = localScore[i];
      backPtr[i] = -1;
    }
  }

  // Pick ending frame in the last ~2 beat periods with highest cumulative score
  let endFrame = n - 1;
  let bestEnd = -Infinity;
  const searchStart = Math.max(0, n - Math.ceil(periodFrames * 2.5));
  for (let i = searchStart; i < n; i++) {
    if (cumScore[i] > bestEnd) {
      bestEnd = cumScore[i];
      endFrame = i;
    }
  }

  const rawFrames: number[] = [];
  let cursor = endFrame;
  while (cursor >= 0) {
    rawFrames.push(cursor);
    cursor = backPtr[cursor];
  }
  rawFrames.reverse();

  const periodSec = 60 / bpm;
  const beatTimes = rawFrames.map((f) => f / frameRate).filter((t) => t >= 0 && t <= duration);

  // Fill any leading/trailing gap smoothly at the estimated tempo
  if (beatTimes.length === 0) {
    for (let t = 0; t < duration; t += periodSec) beatTimes.push(t);
  } else {
    while (beatTimes[0] > periodSec * 0.92) {
      beatTimes.unshift(beatTimes[0] - periodSec);
    }
    if (beatTimes[0] < 0) beatTimes[0] = 0;
    while (beatTimes[beatTimes.length - 1] + periodSec < duration - 0.1) {
      beatTimes.push(beatTimes[beatTimes.length - 1] + periodSec);
    }
  }

  // Estimate best downbeat phase (0..3) using onset strength sum
  let bestPhase = 0;
  let bestPhaseScore = -1;
  for (let phase = 0; phase < 4; phase++) {
    let s = 0;
    for (let i = phase; i < beatTimes.length; i += 4) {
      const f = clamp(Math.round(beatTimes[i] * frameRate), 0, n - 1);
      s += localScore[f];
    }
    if (s > bestPhaseScore) {
      bestPhaseScore = s;
      bestPhase = phase;
    }
  }

  const measureTimes: number[] = [];
  for (let i = bestPhase; i < beatTimes.length; i += 4) {
    measureTimes.push(beatTimes[i]);
  }

  return {beatTimes, measureTimes};
}

/** Find nearest beat index for a timestamp via binary search */
function nearestBeatDistance(beatTimes: number[], time: number): {idx: number; dist: number; period: number} {
  if (beatTimes.length === 0) return {idx: 0, dist: 1, period: 0.5};
  let lo = 0;
  let hi = beatTimes.length - 1;
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    if (beatTimes[mid] < time) lo = mid + 1;
    else hi = mid;
  }
  const cand1 = beatTimes[lo];
  const cand0 = lo > 0 ? beatTimes[lo - 1] : cand1;
  const idx = Math.abs(cand0 - time) <= Math.abs(cand1 - time) ? Math.max(0, lo - 1) : lo;
  const next = beatTimes[Math.min(beatTimes.length - 1, idx + 1)];
  const prev = beatTimes[Math.max(0, idx - 1)];
  const period =
    idx < beatTimes.length - 1 ? Math.max(0.22, next - beatTimes[idx]) : Math.max(0.22, beatTimes[idx] - prev);
  return {idx, dist: Math.abs(beatTimes[idx] - time), period};
}

/** Extract true acoustic onsets via adaptive local threshold peak picking with sub-frame parabolic accuracy */
function pickOnsets(
  combinedFlux: Float32Array,
  bandFlux: Float32Array[],
  rmsEnv: Float32Array,
  frameRate: number,
  duration: number
): DetectedOnset[] {
  const n = combinedFlux.length;
  if (n < 10) return [];

  // Normalize global RMS ceiling so silence is strictly ignored
  let maxRms = 0.0001;
  for (let i = 0; i < n; i++) {
    if (rmsEnv[i] > maxRms) maxRms = rmsEnv[i];
  }
  const silenceFloor = maxRms * 0.045;

  // Global baseline for adaptive sensitivity
  const positiveFlux: number[] = [];
  for (let i = 0; i < n; i += Math.max(1, Math.floor(n / 1500))) {
    if (combinedFlux[i] > 0) positiveFlux.push(combinedFlux[i]);
  }
  const globalMed = median(positiveFlux);
  const maxFlux = positiveFlux.reduce((a, b) => Math.max(a, b), 0.0001);
  const minAbsFloor = Math.max(globalMed * 0.85, maxFlux * 0.045);

  const halfWin = Math.max(8, Math.round(frameRate * 0.22)); // ~220ms local context
  const minGapFrames = Math.max(5, Math.round(frameRate * 0.072)); // 72ms minimum IOI

  const rawOnsets: DetectedOnset[] = [];
  let lastPeakFrame = -minGapFrames;

  // Running prefix sum for O(1) local mean computation
  const prefix = new Float64Array(n + 1);
  for (let i = 0; i < n; i++) prefix[i + 1] = prefix[i] + combinedFlux[i];

  for (let i = 2; i < n - 2; i++) {
    const val = combinedFlux[i];
    if (val <= minAbsFloor || rmsEnv[i] < silenceFloor) continue;

    // Strict local peak in ±2 frames
    if (
      val < combinedFlux[i - 1] ||
      val < combinedFlux[i + 1] ||
      val < combinedFlux[i - 2] ||
      val < combinedFlux[i + 2]
    ) {
      continue;
    }

    const lo = Math.max(0, i - halfWin);
    const hi = Math.min(n, i + halfWin + 1);
    const localMean = (prefix[hi] - prefix[lo]) / Math.max(1, hi - lo);
    const threshold = localMean * 1.48 + globalMed * 0.42;

    if (val < threshold) continue;

    // Enforce minimum inter-onset interval, keeping stronger peak if too close
    if (i - lastPeakFrame < minGapFrames) {
      if (rawOnsets.length > 0 && val > rawOnsets[rawOnsets.length - 1].strength) {
        // Replace previous weaker peak
        rawOnsets.pop();
      } else {
        continue;
      }
    }

    // Sub-frame parabolic interpolation for crisp timing accuracy (~2-5 ms)
    const y0 = combinedFlux[i - 1];
    const y1 = combinedFlux[i];
    const y2 = combinedFlux[i + 1];
    const denom = 2 * (y0 - 2 * y1 + y2);
    const shift = Math.abs(denom) > 1e-8 ? clamp((y0 - y2) / denom, -0.5, 0.5) : 0;
    const exactTime = (i + shift) / frameRate;

    if (exactTime < 0.08 || exactTime > duration - 0.15) continue;

    // Determine dominant frequency band and spectral brightness
    let bSum = 0;
    let bWeighted = 0;
    let bestBand: LaneIndex = 0;
    let bestBandVal = -1;
    for (let b = 0; b < 4; b++) {
      const bv = Math.max(0, bandFlux[b][i] + 0.35 * (bandFlux[b][i - 1] + bandFlux[b][i + 1]));
      bSum += bv;
      bWeighted += bv * b;
      if (bv > bestBandVal) {
        bestBandVal = bv;
        bestBand = b as LaneIndex;
      }
    }
    const brightness = bSum > 1e-6 ? clamp(bWeighted / (bSum * 3), 0, 1) : 0.5;

    // Estimate sustain ratio: compare average RMS 180..480ms ahead vs peak RMS
    const peakRms = Math.max(rmsEnv[i], rmsEnv[Math.min(n - 1, i + 1)], 1e-6);
    const sStart = Math.min(n - 1, i + Math.round(frameRate * 0.16));
    const sEnd = Math.min(n, i + Math.round(frameRate * 0.52));
    let tailSum = 0;
    let tailCount = 0;
    for (let k = sStart; k < sEnd; k++) {
      tailSum += rmsEnv[k];
      tailCount++;
    }
    const tailMean = tailCount > 0 ? tailSum / tailCount : 0;
    const sustainRatio = clamp(tailMean / peakRms, 0, 1.2);

    rawOnsets.push({
      time: exactTime,
      strength: val,
      brightness,
      band: bestBand,
      sustainRatio,
    });
    lastPeakFrame = i;
  }

  // Normalize strengths to [0, 1] using 95th percentile so loud peaks don't crush quieter musical phrases
  if (rawOnsets.length === 0) return [];
  const sortedStr = rawOnsets.map((o) => o.strength).sort((a, b) => a - b);
  const p95 = sortedStr[Math.min(sortedStr.length - 1, Math.floor(sortedStr.length * 0.95))] || 1;
  for (const o of rawOnsets) {
    o.strength = clamp(o.strength / p95, 0.08, 1.0);
  }
  return rawOnsets;
}

/** Generate a musical, readable, play-tested 4-lane chart for a specific difficulty */
function buildChartForDifficulty(
  difficulty: Difficulty,
  onsets: DetectedOnset[],
  beatTimes: number[],
  energyCurve: number[],
  duration: number,
  bpm: number
): ChartNote[] {
  const beatSec = 60 / Math.max(60, bpm);
  const config =
    difficulty === 'easy'
      ? {
          minGapSec: Math.max(0.36, beatSec * 0.88),
          strengthFloor: 0.34,
          allowChords: false,
          chordThreshold: 2,
          holdProbThreshold: 0.72,
          holdMinSec: Math.max(0.55, beatSec * 1.15),
          holdMaxSec: Math.max(1.8, beatSec * 3.5),
          sparseFillGapSec: Math.max(1.9, beatSec * 3.8),
          sparseFillStepBeats: 2,
          leadInSec: 0.85,
          maxNotesPerSec: 2.3,
        }
      : difficulty === 'normal'
      ? {
          minGapSec: Math.max(0.21, beatSec * 0.48),
          strengthFloor: 0.21,
          allowChords: false,
          chordThreshold: 0.96,
          holdProbThreshold: 0.64,
          holdMinSec: Math.max(0.45, beatSec * 0.95),
          holdMaxSec: Math.max(1.6, beatSec * 3.0),
          sparseFillGapSec: Math.max(1.35, beatSec * 2.6),
          sparseFillStepBeats: 1,
          leadInSec: 0.75,
          maxNotesPerSec: 4.2,
        }
      : {
          minGapSec: Math.max(0.115, beatSec * 0.24),
          strengthFloor: 0.12,
          allowChords: true,
          chordThreshold: 0.78,
          holdProbThreshold: 0.62,
          holdMinSec: Math.max(0.38, beatSec * 0.8),
          holdMaxSec: Math.max(1.4, beatSec * 2.5),
          sparseFillGapSec: Math.max(0.95, beatSec * 1.9),
          sparseFillStepBeats: 1,
          leadInSec: 0.65,
          maxNotesPerSec: 6.8,
        };

  // Helper to query local song energy 0..1 at time t
  const energyAt = (t: number) => {
    if (energyCurve.length === 0 || duration <= 0) return 0.5;
    const idx = clamp(Math.floor((t / duration) * energyCurve.length), 0, energyCurve.length - 1);
    return energyCurve[idx];
  };

  // Step 1: Select playable musical onsets (snapping softly when already very close to the beat grid)
  const selected: Array<{
    time: number;
    strength: number;
    brightness: number;
    band: LaneIndex;
    sustainRatio: number;
    isFilled?: boolean;
  }> = [];

  for (const o of onsets) {
    if (o.time < config.leadInSec || o.time > duration - 0.65) continue;
    const localEnergy = energyAt(o.time);
    // Slightly relax threshold in quieter passages so verses aren't deserted
    const dynamicFloor = config.strengthFloor * (0.72 + 0.36 * localEnergy);
    const beatInfo = nearestBeatDistance(beatTimes, o.time);
    const nearBeat = beatInfo.dist < beatInfo.period * 0.13;
    const nearHalfBeat = Math.abs(beatInfo.dist - beatInfo.period * 0.5) < beatInfo.period * 0.1;

    // On easy mode, strongly prefer on-beat or half-beat strong accents
    const effectiveFloor = nearBeat
      ? dynamicFloor * 0.75
      : difficulty === 'easy'
      ? dynamicFloor * 1.5
      : nearHalfBeat
      ? dynamicFloor * 0.92
      : dynamicFloor * 1.15;

    if (o.strength < effectiveFloor) continue;

    // Subtle magnetic beat alignment only when error is < 18ms (keeps live groove authentic while tightening jitter)
    let noteTime = o.time;
    if (beatInfo.dist < 0.018 && beatInfo.idx >= 0) {
      noteTime = beatTimes[beatInfo.idx];
    }

    const prev = selected[selected.length - 1];
    if (prev && noteTime - prev.time < config.minGapSec) {
      if (o.strength > prev.strength * 1.18) {
        selected[selected.length - 1] = {...o, time: noteTime};
      }
      continue;
    }

    selected.push({...o, time: noteTime});
  }

  // Step 2: Sparse section fill (稀疏乐段补拍) using the tracked beat grid inside active non-silent regions
  const filled: typeof selected = [];
  const beatStep = config.sparseFillStepBeats;
  const insertGapBeats = (startT: number, endT: number) => {
    for (let bi = 0; bi < beatTimes.length; bi += beatStep) {
      const bt = beatTimes[bi];
      if (bt < config.leadInSec || bt > duration - 0.85) continue;
      if (bt <= startT + config.minGapSec * 1.05) continue;
      if (bt >= endT - config.minGapSec * 1.05) break;
      const e = energyAt(bt);
      // Only fill when there is genuine musical energy (skip true intros/outros of silence)
      if (e < 0.12) continue;
      filled.push({
        time: bt,
        strength: clamp(0.28 + e * 0.35, 0.25, 0.6),
        brightness: 0.25 + ((bi % 4) / 3) * 0.5,
        band: (bi % 4) as LaneIndex,
        sustainRatio: 0.3,
        isFilled: true,
      });
    }
  };

  if (selected.length === 0) {
    insertGapBeats(config.leadInSec - 0.2, duration - 0.6);
  } else {
    if (selected[0].time - config.leadInSec > config.sparseFillGapSec) {
      insertGapBeats(config.leadInSec - 0.2, selected[0].time);
    }
    for (let i = 0; i < selected.length; i++) {
      filled.push(selected[i]);
      if (i < selected.length - 1) {
        const gap = selected[i + 1].time - selected[i].time;
        if (gap > config.sparseFillGapSec) {
          insertGapBeats(selected[i].time, selected[i + 1].time);
        }
      }
    }
    const lastT = selected[selected.length - 1].time;
    if (duration - 0.8 - lastT > config.sparseFillGapSec) {
      insertGapBeats(lastT, duration - 0.6);
    }
  }

  filled.sort((a, b) => a.time - b.time);

  // Step 3: Assign ergonomic musical lanes with anti-jack & smooth hand alternation
  const notes: ChartNote[] = [];
  let lastLane: LaneIndex = 1;
  const laneOccupiedUntil: [number, number, number, number] = [-10, -10, -10, -10];
  let noteId = 1;
  let consecutiveSameLane = 0;

  for (let i = 0; i < filled.length; i++) {
    const ev = filled[i];
    const targetLaneFloat = clamp(ev.brightness * 3.1 + (ev.band * 0.25 - 0.3), 0, 3);
    let lane: LaneIndex = Math.round(targetLaneFloat) as LaneIndex;

    // Avoid uncomfortable rapid jacks on the same lane
    const timeSinceLastOnLane = ev.time - laneOccupiedUntil[lane];
    const minSameLaneGap = difficulty === 'hard' ? 0.165 : difficulty === 'normal' ? 0.26 : 0.42;

    if (timeSinceLastOnLane < minSameLaneGap || (lane === lastLane && consecutiveSameLane >= 1)) {
      // Pick the musically closest free lane with balanced left/right hand alternation
      const preferredOrder: LaneIndex[] =
        lastLane <= 1 ? [2, 3, 1, 0] : [1, 0, 2, 3];
      let chosen: LaneIndex | null = null;
      let bestCost = Infinity;
      for (const candidate of preferredOrder) {
        if (ev.time < laneOccupiedUntil[candidate] + 0.09) continue;
        const distCost = Math.abs(candidate - targetLaneFloat) * 0.8;
        const handBonus = (lastLane <= 1 && candidate >= 2) || (lastLane >= 2 && candidate <= 1) ? -0.45 : 0;
        const jackPenalty = candidate === lastLane ? 1.8 : 0;
        const cost = distCost + handBonus + jackPenalty;
        if (cost < bestCost) {
          bestCost = cost;
          chosen = candidate;
        }
      }
      if (chosen === null) continue;
      lane = chosen;
    }

    // Determine sustain (长按) duration when energy genuinely sustains AND next note allows room
    let durationSec = 0;
    const nextSameOrAnyGap = i < filled.length - 1 ? filled[i + 1].time - ev.time : duration - ev.time;
    const canHold =
      !ev.isFilled &&
      ev.sustainRatio >= config.holdProbThreshold &&
      nextSameOrAnyGap >= config.holdMinSec + 0.18;

    if (canHold) {
      // Snap hold duration to nearest half-beat / beat fraction
      const maxAllow = Math.min(config.holdMaxSec, nextSameOrAnyGap - 0.16);
      const beatUnits = Math.floor((maxAllow / beatSec) * 2) / 2;
      if (beatUnits >= 1) {
        const snapped = clamp(beatUnits * beatSec, config.holdMinSec, maxAllow);
        if (snapped >= config.holdMinSec) {
          durationSec = Number(snapped.toFixed(3));
        }
      }
    }

    notes.push({
      id: noteId++,
      lane,
      time: Number(ev.time.toFixed(4)),
      duration: durationSec,
      isFilled: ev.isFilled,
      strength: ev.strength,
    });

    laneOccupiedUntil[lane] = ev.time + durationSec;
    consecutiveSameLane = lane === lastLane ? consecutiveSameLane + 1 : 0;
    lastLane = lane;

    // Optional double-chord accent in Hard mode on strong downbeat transients
    if (
      config.allowChords &&
      !ev.isFilled &&
      durationSec === 0 &&
      ev.strength >= config.chordThreshold &&
      i % 2 === 0
    ) {
      const mirrorLane: LaneIndex =
        lane === 0 ? 3 : lane === 3 ? 0 : lane === 1 ? 2 : 1;
      if (ev.time > laneOccupiedUntil[mirrorLane] + 0.22) {
        notes.push({
          id: noteId++,
          lane: mirrorLane,
          time: Number(ev.time.toFixed(4)),
          duration: 0,
          strength: ev.strength,
        });
        laneOccupiedUntil[mirrorLane] = ev.time;
      }
    }
  }

  // Final sliding-window density guard so sudden drum fills never spike unplayably
  const sorted = notes.sort((a, b) => a.time - b.time || a.lane - b.lane);
  const windowSec = 1.0;
  const maxPerWin = Math.ceil(config.maxNotesPerSec);
  const filtered: ChartNote[] = [];
  for (const n of sorted) {
    let recent = 0;
    for (let j = filtered.length - 1; j >= 0; j--) {
      if (n.time - filtered[j].time > windowSec) break;
      recent++;
    }
    if (recent >= maxPerWin && !n.isFilled && n.strength < 0.92 && n.duration === 0) {
      continue;
    }
    filtered.push(n);
  }
  return filtered;
}

/**
 * Main client-side audio analyzer. Processes an already-decoded AudioBuffer
 * entirely locally in the browser and outputs BPM, tracked beats, waveform,
 * and 3 difficulty charts.
 */
export async function analyzeAudioBuffer(
  audioBuffer: AudioBuffer,
  options: {
    id: string;
    title: string;
    subtitle: string;
    isBuiltIn: boolean;
    fileSizeBytes: number;
    coverUrl?: string;
    bpmHint?: number;
    onProgress?: (p: AnalysisProgress) => void;
  }
): Promise<AnalyzedTrack> {
  const {onProgress} = options;
  const duration = audioBuffer.duration;
  if (duration > MAX_AUDIO_DURATION_SEC + 1) {
    throw new Error('音频时长超过 8 分钟上限，请裁剪或选择更短的曲目。');
  }
  if (duration < 4) {
    throw new Error('音频时长过短（至少需要 4 秒），请换一首完整曲目。');
  }

  onProgress?.({stage: '准备单声道分析信号', percent: 18});
  await yieldFrame();

  const {samples, sampleRate} = mixdownToMono(audioBuffer, 22050);
  const {waveform, energyCurve} = buildWaveform(samples, 160);

  onProgress?.({stage: '提取多频段频谱起音', percent: 34});
  await yieldFrame();

  // FFT parameters: 512-pt Hann window, hop 256 (~11.6 ms per frame at 22050 Hz)
  const fftSize = 512;
  const hopSize = 256;
  const halfBins = fftSize >> 1;
  const numFrames = Math.max(1, Math.floor((samples.length - fftSize) / hopSize));
  const frameRate = sampleRate / hopSize;

  const hann = new Float32Array(fftSize);
  for (let i = 0; i < fftSize; i++) {
    hann[i] = 0.5 * (1 - Math.cos((2 * Math.PI * i) / (fftSize - 1)));
  }

  // Perceptual 4-band bin boundaries (Hz -> bin index)
  const hzPerBin = sampleRate / fftSize;
  const bandEdgesHz = [40, 180, 700, 2600, Math.min(10000, sampleRate * 0.48)];
  const bandEdges = bandEdgesHz.map((hz) => clamp(Math.round(hz / hzPerBin), 1, halfBins - 1));
  const bandWeights = [1.35, 1.15, 1.0, 0.72]; // emphasize kick/bass & vocal/snare clarity

  const combinedFlux = new Float32Array(numFrames);
  const bandFlux: Float32Array[] = [
    new Float32Array(numFrames),
    new Float32Array(numFrames),
    new Float32Array(numFrames),
    new Float32Array(numFrames),
  ];
  const rmsEnv = new Float32Array(numFrames);

  const real = new Float32Array(fftSize);
  const imag = new Float32Array(fftSize);
  const prevMag = new Float32Array(halfBins);
  const mag = new Float32Array(halfBins);

  const logScale = 6.0; // log-compression factor for ODF sensitivity across quiet & loud sections
  const chunkFrames = 1400;

  for (let f = 0; f < numFrames; f++) {
    const start = f * hopSize;
    let sq = 0;
    for (let i = 0; i < fftSize; i++) {
      const s = samples[start + i];
      sq += s * s;
      real[i] = s * hann[i];
      imag[i] = 0;
    }
    rmsEnv[f] = Math.sqrt(sq / fftSize);

    fftInPlace(real, imag);

    let total = 0;
    for (let b = 0; b < 4; b++) {
      const bLo = bandEdges[b];
      const bHi = Math.max(bLo + 1, bandEdges[b + 1]);
      let bSum = 0;
      for (let k = bLo; k < bHi; k++) {
        const rawM = Math.hypot(real[k], imag[k]);
        const compressed = Math.log1p(rawM * logScale);
        mag[k] = compressed;
        const diff = compressed - prevMag[k];
        if (diff > 0) bSum += diff;
      }
      const bNorm = bSum / Math.max(1, bHi - bLo);
      bandFlux[b][f] = bNorm;
      total += bNorm * bandWeights[b];
    }
    combinedFlux[f] = total;

    for (let k = 0; k < halfBins; k++) {
      prevMag[k] = mag[k];
    }

    if (f > 0 && f % chunkFrames === 0) {
      const pct = 34 + Math.round((f / numFrames) * 34);
      onProgress?.({stage: '提取多频段频谱起音', percent: pct});
      await yieldFrame();
    }
  }

  onProgress?.({stage: '估算 BPM 与动态节拍跟踪', percent: 74});
  await yieldFrame();

  const estimated = estimateBpm(combinedFlux, frameRate);
  const bpm = options.bpmHint ? options.bpmHint : estimated.bpm;
  const {beatTimes, measureTimes} = trackBeatsDP(combinedFlux, frameRate, bpm, duration);

  onProgress?.({stage: '检测起音并生成三档四轨谱面', percent: 88});
  await yieldFrame();

  const onsets = pickOnsets(combinedFlux, bandFlux, rmsEnv, frameRate, duration);

  const charts: Record<Difficulty, ChartNote[]> = {
    easy: buildChartForDifficulty('easy', onsets, beatTimes, energyCurve, duration, bpm),
    normal: buildChartForDifficulty('normal', onsets, beatTimes, energyCurve, duration, bpm),
    hard: buildChartForDifficulty('hard', onsets, beatTimes, energyCurve, duration, bpm),
  };

  onProgress?.({stage: '解析完成', percent: 100});

  return {
    id: options.id,
    title: options.title,
    subtitle: options.subtitle,
    isBuiltIn: options.isBuiltIn,
    fileSizeBytes: options.fileSizeBytes,
    duration,
    bpm,
    confidence: options.bpmHint ? 0.99 : estimated.confidence,
    beatTimes,
    measureTimes,
    waveform,
    energyCurve,
    onsetCount: onsets.length,
    charts,
    audioBuffer,
    coverUrl: options.coverUrl,
  };
}
