import {currentPalette} from '../theme/palette';
import React, {useEffect, useRef} from 'react';

interface WaveformPreviewProps {
  waveform: number[];
  /** Optional playback progress 0..1 */
  progress?: number;
  height?: number;
  className?: string;
}

export const WaveformPreview: React.FC<WaveformPreviewProps> = ({
  waveform,
  progress = 0,
  height = 46,
  className = '',
}) => {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const width = canvas.clientWidth || 320;
    canvas.width = Math.round(width * dpr);
    canvas.height = Math.round(height * dpr);
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

    ctx.clearRect(0, 0, width, height);
    const count = waveform.length;
    if (count === 0) return;

    const step = width / count;
    const barW = Math.max(1.5, step * 0.62);
    const midY = height * 0.5;

    for (let i = 0; i < count; i++) {
      const amp = waveform[i];
      const barH = Math.max(3, amp * (height - 6));
      const x = i * step + (step - barW) * 0.5;
      const frac = i / count;
      ctx.fillStyle =
        frac <= progress ? currentPalette().accent : 'rgba(243, 240, 232, 0.22)';
      ctx.beginPath();
      ctx.roundRect(x, midY - barH * 0.5, barW, barH, 1.5);
      ctx.fill();
    }
  }, [waveform, progress, height]);

  return (
    <canvas
      ref={canvasRef}
      style={{height}}
      className={`block w-full ${className}`}
      aria-hidden="true"
    />
  );
};
