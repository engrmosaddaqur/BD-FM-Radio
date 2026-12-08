import { useEffect, useRef } from 'react';
import { fmEngine } from '../audio/fmEngine';

interface SpectrumVisualizerProps {
  isPlaying: boolean;
  isBuffering: boolean;
  compact?: boolean;
  variant?: 'mirror' | 'bars';
}

export function SpectrumVisualizer({
  isPlaying,
  isBuffering,
  compact = false,
  variant = 'mirror',
}: SpectrumVisualizerProps) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    let rafId = 0;
    let cancelled = false;
    const isActive = isPlaying || isBuffering;
    const barCount = compact ? 7 : variant === 'mirror' ? 31 : 24;
    const data = new Uint8Array(32);
    const smoothed = new Float32Array(barCount).fill(0.14);
    let phase = 0;

    const render = () => {
      if (cancelled) return;
      const dpr = window.devicePixelRatio || 1;
      const width = canvas.clientWidth;
      const height = canvas.clientHeight;

      if (
        width > 0 &&
        height > 0 &&
        (canvas.width !== Math.floor(width * dpr) || canvas.height !== Math.floor(height * dpr))
      ) {
        canvas.width = Math.floor(width * dpr);
        canvas.height = Math.floor(height * dpr);
      }

      if (width <= 0 || height <= 0) {
        if (isActive) {
          rafId = window.requestAnimationFrame(render);
        }
        return;
      }

      ctx.save();
      ctx.scale(dpr, dpr);
      ctx.clearRect(0, 0, width, height);

      const hasAnalyserData = isActive ? fmEngine.getFrequencyData(data) : false;
      let energySum = 0;
      if (hasAnalyserData) {
        for (let i = 0; i < barCount; i++) {
          energySum += data[i % data.length];
        }
      }

      phase += isPlaying ? 0.085 : 0.015;

      const gap = compact ? 2.5 : 4;
      const barWidth = compact
        ? 2.2
        : Math.max(2.5, Math.min(4, (width - gap * (barCount - 1)) / barCount));
      const totalDrawWidth = barCount * barWidth + (barCount - 1) * gap;
      const startX = Math.max(0, (width - totalDrawWidth) / 2);

      for (let i = 0; i < barCount; i++) {
        const centerIdx = (barCount - 1) / 2;
        const distFromCenter = Math.abs(i - centerIdx) / Math.max(1, centerIdx);
        const envelope = Math.max(0.12, 1 - Math.pow(distFromCenter, 1.35) * 0.88);

        let targetNorm = variant === 'mirror' ? 0.14 * envelope + 0.08 : 0.14;

        if (isPlaying) {
          if (hasAnalyserData && energySum > 10) {
            const bin = Math.min(
              data.length - 1,
              Math.floor((Math.abs(i - centerIdx) / Math.max(1, centerIdx)) * 18)
            );
            const raw = data[bin] / 255;
            targetNorm = Math.max(0.12, Math.min(0.96, (0.28 + raw * 0.72) * envelope));
          } else {
            const waveA = Math.sin(phase * 1.4 + i * 0.55) * 0.25;
            const waveB = Math.cos(phase * 0.9 - i * 0.35) * 0.2;
            targetNorm = Math.max(
              0.12,
              Math.min(0.95, (0.58 + waveA + waveB) * envelope)
            );
          }
          if (isBuffering) {
            targetNorm *= 0.45;
          }
        }

        if (isActive) {
          smoothed[i] += (targetNorm - smoothed[i]) * 0.22;
        } else {
          smoothed[i] = targetNorm;
        }

        const barHeight = Math.max(barWidth, smoothed[i] * (height - 2));
        const x = startX + i * (barWidth + gap);
        const y = variant === 'mirror' ? (height - barHeight) / 2 : height - barHeight;

        ctx.fillStyle = isPlaying
          ? distFromCenter > 0.72 && !compact
            ? 'rgba(16, 185, 129, 0.55)'
            : '#10b981'
          : 'rgba(16, 185, 129, 0.42)';

        ctx.beginPath();
        ctx.roundRect(x, y, barWidth, barHeight, barWidth / 2);
        ctx.fill();
      }

      ctx.restore();
      if (isActive) {
        rafId = window.requestAnimationFrame(render);
      }
    };

    rafId = window.requestAnimationFrame(render);
    const onResize = () => {
      if (!isActive) {
        window.requestAnimationFrame(render);
      }
    };
    window.addEventListener('resize', onResize);

    return () => {
      cancelled = true;
      window.cancelAnimationFrame(rafId);
      window.removeEventListener('resize', onResize);
    };
  }, [isPlaying, isBuffering, compact, variant]);

  return (
    <canvas
      ref={canvasRef}
      className={compact ? 'w-7 h-5 block shrink-0' : 'w-full h-9 block'}
      aria-label="Live audio spectrum"
    />
  );
}
