import { Station } from '../types/radio';

interface StationBadgeProps {
  station: Station;
  size?: 'md' | 'lg';
}

const BADGE_GRADIENTS = [
  'from-emerald-400 to-emerald-800',
  'from-rose-500 to-rose-900',
  'from-sky-400 to-blue-700',
  'from-green-500 to-emerald-900',
  'from-amber-500 to-orange-800',
  'from-indigo-500 to-slate-900',
  'from-teal-400 to-cyan-800',
];

function getMonogram(name: string): string {
  const cleaned = name
    .replace(/\(.*?\)/g, '')
    .replace(/\b(Audio|FM|TV|BD|Bangladesh|Live)\b/gi, (m) => (m.toLowerCase() === 'bangladesh' ? 'B' : ''))
    .trim();

  if (/foorti/i.test(name)) return 'RF';
  if (/today/i.test(name)) return 'RT';
  if (/aamar/i.test(name)) return 'RA';
  if (/betar/i.test(name)) return 'BB';
  if (/jamuna/i.test(name)) return 'JT';
  if (/t sports/i.test(name)) return 'TS';
  if (/channel i/i.test(name)) return 'Ci';
  if (/somoy/i.test(name)) return 'ST';
  if (/dbc/i.test(name)) return 'DB';
  if (/gtv/i.test(name)) return 'GT';
  if (/desh/i.test(name)) return 'DT';
  if (/channel 1\b/i.test(name)) return 'C1';
  if (/btv/i.test(name)) return 'BV';

  const words = cleaned.split(/\s+/).filter(Boolean);
  if (words.length >= 2) {
    return `${words[0][0]}${words[1][0]}`.toUpperCase();
  }
  const single = (words[0] || name).replace(/[^a-zA-Z0-9]/g, '');
  return (single.slice(0, 2) || 'SR').toUpperCase();
}

function getGradient(station: Station): string {
  if (/foorti/i.test(station.name)) return BADGE_GRADIENTS[0];
  if (/today/i.test(station.name)) return BADGE_GRADIENTS[1];
  if (/aamar/i.test(station.name)) return BADGE_GRADIENTS[2];
  if (/betar/i.test(station.name)) return BADGE_GRADIENTS[3];

  let hash = 0;
  for (let i = 0; i < station.id.length; i++) {
    hash = (hash * 31 + station.id.charCodeAt(i)) >>> 0;
  }
  return BADGE_GRADIENTS[hash % BADGE_GRADIENTS.length];
}

export function StationBadge({ station, size = 'md' }: StationBadgeProps) {
  const monogram = getMonogram(station.name);
  const gradient = getGradient(station);

  const dims =
    size === 'lg'
      ? 'w-[72px] h-[72px] sm:w-20 sm:h-20 rounded-2xl text-2xl sm:text-[26px]'
      : 'w-11 h-11 rounded-xl text-base';

  return (
    <div
      className={`relative shrink-0 bg-gradient-to-br ${gradient} ${dims} flex items-center justify-center shadow-md overflow-hidden select-none`}
      aria-hidden="true"
    >
      {/* Top-right wireless broadcast arcs */}
      <svg
        viewBox="0 0 24 24"
        fill="none"
        className={`absolute top-1.5 right-1.5 text-white/90 ${
          size === 'lg' ? 'w-5 h-5' : 'w-3.5 h-3.5'
        }`}
      >
        <path
          d="M15.5 8.5a4 4 0 0 1 0 5.6"
          stroke="currentColor"
          strokeWidth="2"
          strokeLinecap="round"
        />
        <path
          d="M18.2 5.8a7.8 7.8 0 0 1 0 11"
          stroke="currentColor"
          strokeWidth="2"
          strokeLinecap="round"
        />
      </svg>

      <span className="font-display font-bold italic tracking-tight text-white drop-shadow-xs">
        {monogram}
      </span>
    </div>
  );
}
