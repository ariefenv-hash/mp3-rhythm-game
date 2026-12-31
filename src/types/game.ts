export type Difficulty = 'easy' | 'normal' | 'hard';

export type LaneIndex = 0 | 1 | 2 | 3;

export type JudgmentType = 'perfect' | 'great' | 'good' | 'miss';

export type GamePhase = 'lobby' | 'analyzing' | 'playing' | 'paused' | 'result';

export type RankGrade = 'S+' | 'S' | 'A' | 'B' | 'C' | 'D';

export interface ChartNote {
  id: number;
  lane: LaneIndex;
  /** Note hit time in seconds from audio start */
  time: number;
  /** Duration in seconds; 0 for tap note, >0 for hold note */
  duration: number;
  /** Whether this note was synthesized to fill a sparse passage */
  isFilled?: boolean;
  /** Source onset strength 0..1 */
  strength: number;
}

export interface AnalyzedTrack {
  id: string;
  title: string;
  subtitle: string;
  isBuiltIn: boolean;
  fileSizeBytes: number;
  duration: number;
  bpm: number;
  confidence: number;
  beatTimes: number[];
  measureTimes: number[];
  waveform: number[];
  energyCurve: number[];
  onsetCount: number;
  charts: Record<Difficulty, ChartNote[]>;
  audioBuffer: AudioBuffer;
  coverUrl?: string;
}

export interface GameSettings {
  /** Audio/visual offset in ms, clamped to [-150, +150]. Positive shifts notes later to match delayed audio. */
  offsetMs: number;
  /** Approach speed multiplier, 0.7..1.6 (default 1.0) */
  scrollSpeed: number;
  /** Master music volume, 0..1 */
  volume: number;
  /** Play subtle woodblock/tick sound on key press */
  sfxEnabled: boolean;
  /** Show subtle beat grid lines on the highway */
  showBeatLines: boolean;
}

export interface BestRecord {
  score: number;
  rank: RankGrade;
  accuracy: number;
  maxCombo: number;
  cleared: boolean;
  medianAbsErrorMs: number | null;
  plays: number;
  updatedAt: number;
}

export interface JudgmentCounts {
  perfect: number;
  great: number;
  good: number;
  miss: number;
}

export interface PlayResult {
  cleared: boolean;
  score: number;
  maxPossibleScore: number;
  accuracy: number;
  rank: RankGrade;
  maxCombo: number;
  counts: JudgmentCounts;
  totalNotes: number;
  /** Signed timing errors in ms (hitTime - noteTime). Negative = early, positive = late */
  timingErrorsMs: number[];
  /** Median of absolute timing errors in ms */
  medianAbsErrorMs: number | null;
  /** Median signed error in ms (useful for offset calibration suggestion) */
  medianSignedErrorMs: number | null;
  /** Mean signed error in ms */
  meanSignedErrorMs: number | null;
  isNewBest: boolean;
  previousBestScore: number | null;
  endedAtTime: number;
  trackDuration: number;
  difficulty: Difficulty;
  trackId: string;
  trackTitle: string;
  bpm: number;
}

export interface HudSnapshot {
  score: number;
  combo: number;
  multiplier: number;
  hp: number;
  progress: number;
  currentTime: number;
  duration: number;
  accuracy: number;
  counts: JudgmentCounts;
}

export const LANE_KEYS: readonly string[] = ['D', 'F', 'J', 'K'];
export const LANE_CODES: readonly string[] = ['KeyD', 'KeyF', 'KeyJ', 'KeyK'];

export const DIFFICULTY_META: Record<
  Difficulty,
  {
    label: string;
    shortLabel: string;
    description: string;
    missHpPenalty: number;
  }
> = {
  easy: {
    label: '舒缓',
    shortLabel: '舒缓',
    description: '跟随主拍，长按柔和，适合初次体验',
    missHpPenalty: 7,
  },
  normal: {
    label: '标准',
    shortLabel: '标准',
    description: '完整捕捉旋律起音与律动，均衡挑战',
    missHpPenalty: 10,
  },
  hard: {
    label: '疾奏',
    shortLabel: '疾奏',
    description: '高密度分拍、双押重音与连绵长按',
    missHpPenalty: 13,
  },
};

export const JUDGMENT_WINDOWS_MS = {
  perfect: 42,
  great: 85,
  good: 128,
} as const;

export const MAX_FILE_SIZE_BYTES = 100 * 1024 * 1024; // 100 MB
export const MAX_AUDIO_DURATION_SEC = 8 * 60; // 8 minutes (480 s)
