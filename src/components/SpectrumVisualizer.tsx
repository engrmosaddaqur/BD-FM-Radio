import { useEffect, useRef } from 'react';
import { fmEngine } from '../audio/fmEngine';

interface SpectrumVisualizerProps {
  isPlaying: boolean;
  isBuffering: boolean;
  compact?: boolean;
}

export function SpectrumVisualizer({
  isPlaying,
  isBuffering,
  compact = false,
}: SpectrumVisualizerProps) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    let rafId = 0;
    const barCount = compact ? 12 : 24;
    const data = new Uint8Array(32);
    const smoothed = new Float32Array(barCount).fill(0.12);
    let phase = 0;

    const render = () => {
      const dpr = window.devicePixelRatio || 1;
      const width = canvas.clientWidth;
      const height = canvas.clientHeight;

      if (canvas.width !== Math.floor(width * dpr) || canvas.height !== Math.floor(height * dpr)) {
        canvas.width = Math.floor(width * dpr);
        canvas.height = Math.floor(height * dpr);
      }

      ctx.save();
      ctx.scale(dpr, dpr);
      ctx.clearRect(0, 0, width, height);

      const hasAnalyserData = fmEngine.getFrequencyData(data);
      let energySum = 0;
      if (hasAnalyserData) {
        for (let i = 0; i < barCount; i++) {
          energySum += data[i % data.length];
        }
      }

      phase += isPlaying ? 0.09 : 0.015;

      const gap = compact ? 3 : 4;
      const barWidth = Math.max(2.5, (width - gap * (barCount - 1)) / barCount);

      for (let i = 0; i < barCount; i++) {
        let targetNorm = 0.14;

        if (isPlaying) {
          if (hasAnalyserData && energySum > 10) {
            const raw = data[Math.min(data.length - 1, Math.floor((i / barCount) * 20))] / 255;
            targetNorm = Math.max(0.18, raw);
          } else {
            const waveA = Math.sin(phase * 1.4 + i * 0.5) * 0.28;
            const waveB = Math.cos(phase * 0.9 - i * 0.3) * 0.22;
            const centerBias = 1 - Math.abs(i - barCount / 2) / (barCount * 0.75);
            targetNorm = Math.max(0.16, Math.min(0.95, (0.45 + waveA + waveB) * centerBias + 0.16));
          }
          if (isBuffering) {
            targetNorm *= 0.45;
          }
        }

        smoothed[i] += (targetNorm - smoothed[i]) * 0.22;
        const barHeight = Math.max(3, smoothed[i] * (height - 2));
        const x = i * (barWidth + gap);
        const y = height - barHeight;

        ctx.fillStyle = isPlaying
          ? '#3b82f6'
          : 'rgba(148, 163, 184, 0.35)';

        ctx.beginPath();
        ctx.roundRect(x, y, barWidth, barHeight, 1.5);
        ctx.fill();
      }

      ctx.restore();
      rafId = window.requestAnimationFrame(render);
    };

    rafId = window.requestAnimationFrame(render);
    return () => window.cancelAnimationFrame(rafId);
  }, [isPlaying, isBuffering, compact]);

  return (
    <canvas
      ref={canvasRef}
      className={compact ? 'w-16 h-6 block' : 'w-full h-10 block'}
      aria-label="Live audio spectrum"
    />
  );
}
