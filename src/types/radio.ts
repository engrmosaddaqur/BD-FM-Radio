export type RegionName =
  | 'BD FM Radio'
  | 'BD TV Audio'
  | 'Betar & Regional'
  | 'Islamic & Cultural';

export type GenreName =
  | 'Acoustic & Folk'
  | 'Urban Hits'
  | 'News & Talk'
  | 'Late Night Lo-Fi'
  | 'Classical & Tagore';

export type SynthProfile =
  | 'dhaka-lofi'
  | 'sylhet-folk'
  | 'harbor-ambient'
  | 'urban-groove'
  | 'raga-classical'
  | 'talk-warmth';

export type EqPreset = 'flat' | 'warm-bass' | 'vocal' | 'late-night';

export interface Station {
  id: string;
  name: string;
  frequency: string;
  freqValue: number;
  city: string;
  region: RegionName;
  genre: GenreName;
  language: string;
  currentShow: string;
  host: string;
  bitrate: string;
  artworkUrl: string;
  streamUrl: string;
  fallbackStreamUrl?: string;
  synthProfile: SynthProfile;
  description: string;
  isCommunityFeed?: boolean;
  isTvAudio?: boolean;
}

export interface ScheduleSlot {
  id: string;
  stationId: string;
  stationName: string;
  frequency: string;
  timeRange: string;
  showTitle: string;
  host: string;
  dayType: 'Daily' | 'Weekdays' | 'Weekends';
  genre: GenreName;
}

export interface RecordingItem {
  id: string;
  stationId: string;
  stationName: string;
  frequency: string;
  showTitle: string;
  createdAt: number;
  durationSec: number;
  sizeBytes: number;
  mimeType: string;
  blob: Blob;
}

export type NavTab = 'tuner' | 'stations' | 'recordings' | 'schedule' | 'favorites';

export type AudioSourceMode = 'auto' | 'studio-synth';
