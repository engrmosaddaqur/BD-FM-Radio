import { useState } from 'react';
import { Radio } from 'lucide-react';

interface StationArtworkProps {
  src: string;
  alt: string;
  frequency?: string;
  className?: string;
}

export function StationArtwork({
  src,
  alt,
  frequency,
  className = 'w-14 h-14 rounded-xl',
}: StationArtworkProps) {
  const [hasError, setHasError] = useState(false);

  if (hasError || !src) {
    return (
      <div
        className={`relative overflow-hidden flex flex-col items-center justify-center bg-gradient-to-br from-zinc-800 via-zinc-900 to-[#3b1c14] text-zinc-200 border border-zinc-200 dark:border-zinc-800 ${className}`}
        aria-label={alt}
      >
        <Radio className="w-5 h-5 text-[#D94E28]" aria-hidden="true" />
        {frequency && (
          <span className="mt-1 font-mono text-[10px] font-medium tabular-nums text-zinc-300">
            {frequency}
          </span>
        )}
      </div>
    );
  }

  return (
    <img
      src={src}
      alt={alt}
      referrerPolicy="no-referrer"
      onError={() => setHasError(true)}
      className={`object-cover bg-zinc-200 dark:bg-zinc-800 ${className}`}
    />
  );
}
