import type {AnalyzedTrack} from '../types/game';
import {type AnalysisProgress, analyzeAudioBuffer} from './analyzer';

export const MORNING_ETUDE_ID = 'builtin_morning_etude_v1';
export const MORNING_ETUDE_COVER = '/src/assets/images/morning_etude_cover_1798730932158.jpg';

const MIDI_TO_HZ = (midi: number) => 440 * Math.pow(2, (midi - 69) / 12);

/**
 * Synthesizes an original warm, musical 120 BPM piece ("晨光练习曲")
 * using OfflineAudioContext:
 * - Soft acoustic-piano/Rhodes-like voice with natural harmonic decay
 * - Warm plucked bass
 * - Subtle brushed kick, rim/snare, and shaker/hi-hat groove
 * - Structure: Intro (4 bars) -> Verse A (8 bars) -> Chorus (8 bars) -> Bridge (6 bars) -> Finale (6 bars) -> Outro (2 bars) = 34 bars (68 s + tail)
 */
function scheduleWarmPianoNote(
  ctx: OfflineAudioContext,
  dest: AudioNode,
  midi: number,
  startTime: number,
  duration: number,
  velocity: number
) {
  const freq = MIDI_TO_HZ(midi);
  const env = ctx.createGain();
  const filter = ctx.createBiquadFilter();

  filter.type = 'lowpass';
  filter.frequency.setValueAtTime(Math.min(5200, freq * 6.5), startTime);
  filter.frequency.exponentialRampToValueAtTime(Math.max(420, freq * 1.9), startTime + Math.max(0.25, duration * 0.9));

  const osc1 = ctx.createOscillator();
  osc1.type = 'triangle';
  osc1.frequency.setValueAtTime(freq, startTime);

  const osc2 = ctx.createOscillator();
  osc2.type = 'sine';
  osc2.frequency.setValueAtTime(freq * 2, startTime);

  const harmGain = ctx.createGain();
  harmGain.gain.setValueAtTime(0.18, startTime);
  harmGain.gain.exponentialRampToValueAtTime(0.02, startTime + Math.min(0.6, duration));

  osc1.connect(filter);
  osc2.connect(harmGain);
  harmGain.connect(filter);
  filter.connect(env);
  env.connect(dest);

  const peak = velocity * 0.24;
  env.gain.setValueAtTime(0.0001, startTime);
  env.gain.linearRampToValueAtTime(peak, startTime + 0.009);
  env.gain.exponentialRampToValueAtTime(Math.max(0.0001, peak * 0.36), startTime + Math.min(0.28, duration * 0.45));
  env.gain.exponentialRampToValueAtTime(0.0001, startTime + duration + 0.35);

  osc1.start(startTime);
  osc2.start(startTime);
  osc1.stop(startTime + duration + 0.4);
  osc2.stop(startTime + duration + 0.4);
}

function scheduleBass(
  ctx: OfflineAudioContext,
  dest: AudioNode,
  midi: number,
  startTime: number,
  duration: number,
  velocity: number
) {
  const freq = MIDI_TO_HZ(midi);
  const osc = ctx.createOscillator();
  const sub = ctx.createOscillator();
  const filter = ctx.createBiquadFilter();
  const env = ctx.createGain();

  osc.type = 'triangle';
  osc.frequency.setValueAtTime(freq, startTime);
  sub.type = 'sine';
  sub.frequency.setValueAtTime(freq * 0.5, startTime);

  filter.type = 'lowpass';
  filter.frequency.setValueAtTime(340, startTime);
  filter.frequency.exponentialRampToValueAtTime(140, startTime + duration);

  const subGain = ctx.createGain();
  subGain.gain.value = 0.38;

  osc.connect(filter);
  sub.connect(subGain);
  subGain.connect(filter);
  filter.connect(env);
  env.connect(dest);

  env.gain.setValueAtTime(0.0001, startTime);
  env.gain.linearRampToValueAtTime(velocity * 0.32, startTime + 0.012);
  env.gain.exponentialRampToValueAtTime(0.0001, startTime + duration + 0.14);

  osc.start(startTime);
  sub.start(startTime);
  osc.stop(startTime + duration + 0.18);
  sub.stop(startTime + duration + 0.18);
}

function scheduleKick(ctx: OfflineAudioContext, dest: AudioNode, startTime: number, velocity: number) {
  const osc = ctx.createOscillator();
  const env = ctx.createGain();
  osc.type = 'sine';
  osc.frequency.setValueAtTime(132, startTime);
  osc.frequency.exponentialRampToValueAtTime(44, startTime + 0.095);

  env.gain.setValueAtTime(0.0001, startTime);
  env.gain.linearRampToValueAtTime(velocity * 0.42, startTime + 0.004);
  env.gain.exponentialRampToValueAtTime(0.0001, startTime + 0.21);

  osc.connect(env);
  env.connect(dest);
  osc.start(startTime);
  osc.stop(startTime + 0.23);
}

function createNoiseBuffer(ctx: OfflineAudioContext): AudioBuffer {
  const len = Math.floor(ctx.sampleRate * 0.35);
  const buf = ctx.createBuffer(1, len, ctx.sampleRate);
  const data = buf.getChannelData(0);
  // Deterministic PRNG so the built-in song sounds identical every time
  let seed = 42197;
  for (let i = 0; i < len; i++) {
    seed = (seed * 1664525 + 1013904223) >>> 0;
    data[i] = (seed / 0xffffffff) * 2 - 1;
  }
  return buf;
}

function scheduleBrushRim(
  ctx: OfflineAudioContext,
  dest: AudioNode,
  noiseBuf: AudioBuffer,
  startTime: number,
  velocity: number
) {
  const src = ctx.createBufferSource();
  src.buffer = noiseBuf;
  const filter = ctx.createBiquadFilter();
  filter.type = 'bandpass';
  filter.frequency.setValueAtTime(1850, startTime);
  filter.Q.value = 1.6;
  const env = ctx.createGain();
  env.gain.setValueAtTime(0.0001, startTime);
  env.gain.linearRampToValueAtTime(velocity * 0.16, startTime + 0.003);
  env.gain.exponentialRampToValueAtTime(0.0001, startTime + 0.095);
  src.connect(filter);
  filter.connect(env);
  env.connect(dest);
  src.start(startTime);
  src.stop(startTime + 0.11);

  // Delicate tonal wood click
  const click = ctx.createOscillator();
  const cEnv = ctx.createGain();
  click.type = 'triangle';
  click.frequency.setValueAtTime(640, startTime);
  click.frequency.exponentialRampToValueAtTime(280, startTime + 0.028);
  cEnv.gain.setValueAtTime(0.0001, startTime);
  cEnv.gain.linearRampToValueAtTime(velocity * 0.11, startTime + 0.002);
  cEnv.gain.exponentialRampToValueAtTime(0.0001, startTime + 0.036);
  click.connect(cEnv);
  cEnv.connect(dest);
  click.start(startTime);
  click.stop(startTime + 0.042);
}

function scheduleHiHat(
  ctx: OfflineAudioContext,
  dest: AudioNode,
  noiseBuf: AudioBuffer,
  startTime: number,
  velocity: number
) {
  const src = ctx.createBufferSource();
  src.buffer = noiseBuf;
  const filter = ctx.createBiquadFilter();
  filter.type = 'highpass';
  filter.frequency.setValueAtTime(7200, startTime);
  const env = ctx.createGain();
  env.gain.setValueAtTime(0.0001, startTime);
  env.gain.linearRampToValueAtTime(velocity * 0.055, startTime + 0.002);
  env.gain.exponentialRampToValueAtTime(0.0001, startTime + 0.042);
  src.connect(filter);
  filter.connect(env);
  env.connect(dest);
  src.start(startTime);
  src.stop(startTime + 0.05);
}

export async function renderMorningEtudeBuffer(sampleRate = 44100): Promise<AudioBuffer> {
  const bpm = 120;
  const beat = 60 / bpm; // 0.5 s
  const bar = beat * 4; // 2.0 s
  const leadIn = 1.0; // gentle 1s opening silence so first note feels poised
  const totalBars = 34;
  const totalDuration = leadIn + totalBars * bar + 2.5; // ~71.5 s

  const offline = new OfflineAudioContext(2, Math.ceil(totalDuration * sampleRate), sampleRate);

  // Subtle master bus with gentle high-shelf warmth & compressor
  const masterGain = offline.createGain();
  masterGain.gain.value = 0.88;
  const compressor = offline.createDynamicsCompressor();
  compressor.threshold.value = -16;
  compressor.knee.value = 18;
  compressor.ratio.value = 2.6;
  compressor.attack.value = 0.008;
  compressor.release.value = 0.16;

  // Lightweight stereo slap/hall ambience using dual short delays
  const delayL = offline.createDelay(0.4);
  delayL.delayTime.value = 0.18;
  const delayR = offline.createDelay(0.4);
  delayR.delayTime.value = 0.25;
  const fbL = offline.createGain();
  fbL.gain.value = 0.24;
  const fbR = offline.createGain();
  fbR.gain.value = 0.22;
  const wetGain = offline.createGain();
  wetGain.gain.value = 0.16;
  const wetFilter = offline.createBiquadFilter();
  wetFilter.type = 'lowpass';
  wetFilter.frequency.value = 2600;

  const dryBus = offline.createGain();
  dryBus.connect(compressor);
  dryBus.connect(wetFilter);
  wetFilter.connect(delayL);
  wetFilter.connect(delayR);
  delayL.connect(fbL);
  fbL.connect(delayR);
  delayR.connect(fbR);
  fbR.connect(delayL);
  delayL.connect(wetGain);
  delayR.connect(wetGain);
  wetGain.connect(compressor);

  compressor.connect(masterGain);
  masterGain.connect(offline.destination);

  const noiseBuf = createNoiseBuffer(offline);

  // Harmonic progressions (MIDI roots & voicings)
  const progMain: Array<{bass: number; chord: number[]}> = [
    {bass: 48, chord: [60, 64, 67, 71, 74]}, // Cmaj9
    {bass: 45, chord: [57, 60, 64, 67, 71]}, // Am9
    {bass: 41, chord: [53, 57, 60, 64, 67]}, // Fmaj9
    {bass: 43, chord: [55, 59, 62, 65, 69]}, // G9
  ];

  const progBridge: Array<{bass: number; chord: number[]}> = [
    {bass: 41, chord: [53, 57, 60, 64]}, // Fmaj7
    {bass: 40, chord: [52, 55, 59, 62]}, // Em7
    {bass: 45, chord: [57, 60, 64, 67]}, // Am7
    {bass: 43, chord: [55, 60, 62, 65]}, // G7sus4
  ];

  // Expressive melody motifs (beat offset, midi, duration in beats, velocity)
  const verseMelody: Array<Array<[number, number, number, number]>> = [
    [
      [0, 76, 1.5, 0.8],
      [1.5, 74, 0.5, 0.65],
      [2, 72, 1.0, 0.78],
      [3, 71, 1.0, 0.7],
    ],
    [
      [0, 72, 1.5, 0.82],
      [2, 69, 1.0, 0.74],
      [3, 72, 1.0, 0.72],
    ],
    [
      [0, 74, 1.0, 0.8],
      [1, 76, 1.0, 0.82],
      [2, 79, 1.5, 0.88],
      [3.5, 76, 0.5, 0.68],
    ],
    [
      [0, 74, 2.0, 0.85],
      [2.5, 72, 0.5, 0.65],
      [3, 71, 1.0, 0.72],
    ],
  ];

  const chorusMelody: Array<Array<[number, number, number, number]>> = [
    [
      [0, 79, 1.0, 0.92],
      [1, 76, 0.5, 0.76],
      [1.5, 79, 0.5, 0.82],
      [2, 83, 1.0, 0.96],
      [3, 81, 0.5, 0.8],
      [3.5, 79, 0.5, 0.78],
    ],
    [
      [0, 76, 1.0, 0.88],
      [1, 72, 0.5, 0.74],
      [1.5, 74, 0.5, 0.78],
      [2, 76, 1.5, 0.88],
      [3.5, 72, 0.5, 0.72],
    ],
    [
      [0, 77, 1.0, 0.9],
      [1, 76, 0.5, 0.76],
      [1.5, 74, 0.5, 0.76],
      [2, 72, 1.0, 0.86],
      [3, 76, 1.0, 0.82],
    ],
    [
      [0, 79, 1.5, 0.94],
      [1.5, 74, 0.5, 0.74],
      [2, 76, 1.0, 0.84],
      [3, 74, 1.0, 0.78],
    ],
  ];

  for (let b = 0; b < totalBars; b++) {
    const barStart = leadIn + b * bar;

    // Intro: bars 0..3
    if (b < 4) {
      const h = progMain[b % 4];
      scheduleWarmPianoNote(offline, dryBus, h.chord[0], barStart, beat * 3.5, 0.62);
      scheduleWarmPianoNote(offline, dryBus, h.chord[1], barStart + beat * 1, beat * 2.5, 0.52);
      scheduleWarmPianoNote(offline, dryBus, h.chord[2], barStart + beat * 2, beat * 1.8, 0.58);
      scheduleWarmPianoNote(offline, dryBus, h.chord[3], barStart + beat * 3, beat * 1.0, 0.55);
      if (b >= 2) {
        scheduleKick(offline, dryBus, barStart, 0.55);
        scheduleHiHat(offline, dryBus, noiseBuf, barStart + beat * 2, 0.45);
      }
      continue;
    }

    // Verse A: bars 4..11
    if (b < 12) {
      const step = b - 4;
      const h = progMain[step % 4];
      scheduleBass(offline, dryBus, h.bass, barStart, beat * 1.8, 0.72);
      scheduleBass(offline, dryBus, h.bass, barStart + beat * 2, beat * 1.6, 0.58);

      // Rolling quarter/eighth piano accompaniment
      for (let i = 0; i < 4; i++) {
        const note = h.chord[i % h.chord.length];
        scheduleWarmPianoNote(offline, dryBus, note, barStart + i * beat, beat * 0.9, 0.52);
      }
      // Melody
      for (const [off, midi, dur, vel] of verseMelody[step % 4]) {
        scheduleWarmPianoNote(offline, dryBus, midi, barStart + off * beat, dur * beat, vel * 0.88);
      }
      // Light rhythmic pulse
      scheduleKick(offline, dryBus, barStart, 0.78);
      scheduleBrushRim(offline, dryBus, noiseBuf, barStart + beat * 1, 0.55);
      scheduleKick(offline, dryBus, barStart + beat * 2, 0.7);
      scheduleBrushRim(offline, dryBus, noiseBuf, barStart + beat * 3, 0.62);
      for (let e = 0; e < 8; e++) {
        scheduleHiHat(offline, dryBus, noiseBuf, barStart + e * (beat * 0.5), e % 2 === 0 ? 0.5 : 0.3);
      }
      continue;
    }

    // Chorus 1: bars 12..19
    if (b < 20) {
      const step = b - 12;
      const h = progMain[step % 4];
      // Driving octave bass
      for (let i = 0; i < 4; i++) {
        scheduleBass(
          offline,
          dryBus,
          i % 2 === 0 ? h.bass : h.bass + 12,
          barStart + i * beat,
          beat * 0.82,
          i === 0 ? 0.9 : 0.72
        );
      }
      // Bright sparkling arpeggio
      for (let e = 0; e < 8; e++) {
        const arpNote = h.chord[e % h.chord.length] + (e >= 4 ? 12 : 0);
        scheduleWarmPianoNote(offline, dryBus, arpNote, barStart + e * (beat * 0.5), beat * 0.45, 0.42);
      }
      // Full chorus melody
      for (const [off, midi, dur, vel] of chorusMelody[step % 4]) {
        scheduleWarmPianoNote(offline, dryBus, midi, barStart + off * beat, dur * beat, vel);
      }
      // Energetic 4-on-the-floor studio groove
      scheduleKick(offline, dryBus, barStart, 0.96);
      scheduleKick(offline, dryBus, barStart + beat * 1, 0.8);
      scheduleBrushRim(offline, dryBus, noiseBuf, barStart + beat * 1, 0.82);
      scheduleKick(offline, dryBus, barStart + beat * 2, 0.92);
      scheduleKick(offline, dryBus, barStart + beat * 3, 0.84);
      scheduleBrushRim(offline, dryBus, noiseBuf, barStart + beat * 3, 0.88);
      for (let e = 0; e < 8; e++) {
        scheduleHiHat(offline, dryBus, noiseBuf, barStart + e * (beat * 0.5), e % 2 === 1 ? 0.78 : 0.48);
      }
      continue;
    }

    // Bridge (Sparse, expressive sustain passage to showcase 稀疏乐段补拍 & 长按): bars 20..25
    if (b < 26) {
      const step = b - 20;
      const h = progBridge[step % 4];
      scheduleBass(offline, dryBus, h.bass, barStart, beat * 3.6, 0.62);
      h.chord.forEach((m, idx) => {
        scheduleWarmPianoNote(offline, dryBus, m, barStart + idx * 0.03, beat * 3.6, 0.54);
      });
      if (step % 2 === 1) {
        scheduleWarmPianoNote(offline, dryBus, h.chord[3] + 12, barStart + beat * 2, beat * 1.8, 0.68);
      }
      scheduleKick(offline, dryBus, barStart, 0.55);
      continue;
    }

    // Finale Chorus: bars 26..31
    if (b < 32) {
      const step = b - 26;
      const h = progMain[step % 4];
      for (let i = 0; i < 4; i++) {
        scheduleBass(
          offline,
          dryBus,
          i % 2 === 0 ? h.bass : h.bass + 7,
          barStart + i * beat,
          beat * 0.85,
          0.88
        );
      }
      for (let e = 0; e < 8; e++) {
        scheduleWarmPianoNote(
          offline,
          dryBus,
          h.chord[e % h.chord.length],
          barStart + e * (beat * 0.5),
          beat * 0.46,
          0.46
        );
      }
      for (const [off, midi, dur, vel] of chorusMelody[step % 4]) {
        scheduleWarmPianoNote(offline, dryBus, midi, barStart + off * beat, dur * beat, vel * 1.02);
        // Subtle octave sparkle on downbeats
        if (off === 0) {
          scheduleWarmPianoNote(offline, dryBus, midi - 12, barStart, dur * beat, 0.48);
        }
      }
      scheduleKick(offline, dryBus, barStart, 1.0);
      scheduleBrushRim(offline, dryBus, noiseBuf, barStart + beat * 1, 0.88);
      scheduleKick(offline, dryBus, barStart + beat * 2, 0.96);
      scheduleBrushRim(offline, dryBus, noiseBuf, barStart + beat * 3, 0.92);
      for (let e = 0; e < 8; e++) {
        scheduleHiHat(offline, dryBus, noiseBuf, barStart + e * (beat * 0.5), e % 2 === 1 ? 0.84 : 0.52);
      }
      continue;
    }

    // Outro: bars 32..33 (soft resolution)
    if (b === 32) {
      const chord = [60, 64, 67, 71, 76]; // Cmaj7
      chord.forEach((m, idx) => {
        scheduleWarmPianoNote(offline, dryBus, m, barStart + idx * beat * 0.5, beat * 2.8, 0.58 - idx * 0.05);
      });
      scheduleBass(offline, dryBus, 48, barStart, beat * 3.5, 0.65);
    } else {
      const chord = [60, 64, 67, 72];
      chord.forEach((m, idx) => {
        scheduleWarmPianoNote(offline, dryBus, m, barStart + idx * 0.05, beat * 4.2, 0.6);
      });
      scheduleBass(offline, dryBus, 36, barStart, beat * 4.2, 0.62);
    }
  }

  return offline.startRendering();
}

/**
 * 解析自带的 16-bit PCM WAV（标准 RIFF 头），直接构造 AudioBuffer。
 * 不走 decodeAudioData：避免浏览器把 22050 Hz 重采样到 AudioContext 采样率而偏离分析基准。
 */
function parseInt16Wav(buf: ArrayBuffer): {samples: Float32Array<ArrayBuffer>; sampleRate: number} {
  const dv = new DataView(buf);
  const tag = (o: number) => String.fromCharCode(dv.getUint8(o), dv.getUint8(o + 1), dv.getUint8(o + 2), dv.getUint8(o + 3));
  if (tag(0) !== 'RIFF' || tag(8) !== 'WAVE') throw new Error('内置曲目资源格式不正确');
  let off = 12;
  let sampleRate = 0;
  let bits = 0;
  let channels = 0;
  let dataOff = -1;
  let dataLen = 0;
  while (off + 8 <= dv.byteLength) {
    const id = tag(off);
    const size = dv.getUint32(off + 4, true);
    if (id === 'fmt ' && size >= 16) {
      channels = dv.getUint16(off + 10, true);
      sampleRate = dv.getUint32(off + 12, true);
      bits = dv.getUint16(off + 22, true);
    } else if (id === 'data') {
      dataOff = off + 8;
      dataLen = size;
    }
    off += 8 + size + (size & 1);
    if (dataOff >= 0 && sampleRate > 0) break;
  }
  if (dataOff < 0 || bits !== 16 || channels < 1 || sampleRate < 8000) {
    throw new Error('内置曲目资源缺少可用的 PCM 数据');
  }
  const count = Math.min(dataLen >> 1, (dv.byteLength - dataOff) >> 1) / channels;
  const samples = new Float32Array(new ArrayBuffer(Math.floor(count) * 4));
  const inv = 1 / (32768 * channels);
  for (let i = 0; i < samples.length; i++) {
    let sum = 0;
    for (let c = 0; c < channels; c++) sum += dv.getInt16(dataOff + (i * channels + c) * 2, true);
    samples[i] = sum * inv;
  }
  return {samples, sampleRate};
}

/** 载入预渲染 PCM 并还原成双声道 AudioBuffer（两声道同源 mono，mixdown 与原始渲染同口径）。 */
async function loadBuiltinPcm(): Promise<AudioBuffer> {
  const url = `${import.meta.env.BASE_URL}builtin/morning-etude-22050.wav`;
  const res = await fetch(url);
  if (!res.ok) throw new Error(`内置曲目资源加载失败 (${res.status})`);
  const {samples, sampleRate} = parseInt16Wav(await res.arrayBuffer());
  const AC = window.AudioContext ||
    (window as unknown as {webkitAudioContext: typeof AudioContext}).webkitAudioContext;
  const ctx = new AC();
  try {
    const buffer = ctx.createBuffer(2, samples.length, sampleRate);
    buffer.copyToChannel(samples, 0);
    buffer.copyToChannel(samples, 1);
    return buffer;
  } finally {
    void ctx.close();
  }
}

export async function loadMorningEtudeTrack(
  onProgress?: (p: AnalysisProgress) => void
): Promise<AnalyzedTrack> {
  onProgress?.({stage: '载入内置《晨光练习曲》', percent: 12});
  let buffer: AudioBuffer;
  try {
    buffer = await loadBuiltinPcm();
  } catch {
    // 静态资源不可用（老 WebView / 离线资源缺失）时回退到确定性离线合成
    buffer = await renderMorningEtudeBuffer(44100);
  }
  return analyzeAudioBuffer(buffer, {
    id: MORNING_ETUDE_ID,
    title: '晨光练习曲',
    subtitle: '内置钢琴与轻打击演示曲 · 无需准备音频',
    isBuiltIn: true,
    fileSizeBytes: 0,
    coverUrl: MORNING_ETUDE_COVER,
    bpmHint: 120,
    onProgress,
  });
}
