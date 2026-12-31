import type {JudgmentType} from '../types/game';

/**
 * Lightweight, zero-latency Web Audio API feedback synthesizer for
 * note hit clicks, calibration metronome woodblocks, and gentle completion chimes.
 */
class StudioSfx {
  private ctx: AudioContext | null = null;

  attachContext(ctx: AudioContext) {
    this.ctx = ctx;
  }

  private getContext(): AudioContext | null {
    if (!this.ctx && typeof window !== 'undefined') {
      const AC =
        window.AudioContext ||
        (window as unknown as {webkitAudioContext: typeof AudioContext}).webkitAudioContext;
      if (AC) {
        this.ctx = new AC();
      }
    }
    return this.ctx;
  }

  playHit(judgment: JudgmentType, lane: number, volume = 0.25) {
    const ctx = this.getContext();
    if (!ctx || ctx.state !== 'running' || judgment === 'miss') return;

    const now = ctx.currentTime;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();

    // Subtle tuned woodblock frequencies across 4 lanes
    const baseFreqs = [392, 440, 523.25, 587.33];
    const freq = baseFreqs[lane % 4] * (judgment === 'perfect' ? 1.0 : judgment === 'great' ? 0.98 : 0.92);

    osc.type = 'triangle';
    osc.frequency.setValueAtTime(freq, now);
    osc.frequency.exponentialRampToValueAtTime(freq * 0.65, now + 0.045);

    const amp =
      volume * (judgment === 'perfect' ? 0.16 : judgment === 'great' ? 0.12 : 0.08);
    gain.gain.setValueAtTime(0.0001, now);
    gain.gain.linearRampToValueAtTime(amp, now + 0.003);
    gain.gain.exponentialRampToValueAtTime(0.0001, now + 0.055);

    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start(now);
    osc.stop(now + 0.06);
  }

  playMetronomeTick(targetCtx: AudioContext, atTime: number, accented: boolean, volume = 0.5) {
    const osc = targetCtx.createOscillator();
    const gain = targetCtx.createGain();

    osc.type = 'sine';
    const startFreq = accented ? 1046.5 : 783.99;
    osc.frequency.setValueAtTime(startFreq, atTime);
    osc.frequency.exponentialRampToValueAtTime(startFreq * 0.48, atTime + 0.04);

    gain.gain.setValueAtTime(0.0001, atTime);
    gain.gain.linearRampToValueAtTime(volume * (accented ? 0.42 : 0.28), atTime + 0.002);
    gain.gain.exponentialRampToValueAtTime(0.0001, atTime + 0.05);

    osc.connect(gain);
    gain.connect(targetCtx.destination);
    osc.start(atTime);
    osc.stop(atTime + 0.055);
  }
}

export const studioSfx = new StudioSfx();
