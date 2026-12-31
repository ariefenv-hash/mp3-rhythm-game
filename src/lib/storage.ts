import type {BestRecord, Difficulty, GameSettings} from '../types/game';

const SETTINGS_KEY = 'rhythm_studio_settings_v1';
const RECORDS_KEY = 'rhythm_studio_records_v1';

export const DEFAULT_SETTINGS: GameSettings = {
  offsetMs: 0,
  scrollSpeed: 1.0,
  volume: 0.85,
  sfxEnabled: true,
  showBeatLines: true,
};

export function clampOffsetMs(value: number): number {
  return Math.max(-150, Math.min(150, Math.round(value)));
}

export function loadSettings(): GameSettings {
  try {
    const raw = window.localStorage.getItem(SETTINGS_KEY);
    if (!raw) return {...DEFAULT_SETTINGS};
    const parsed = JSON.parse(raw) as Partial<GameSettings>;
    return {
      offsetMs:
        typeof parsed.offsetMs === 'number' && Number.isFinite(parsed.offsetMs)
          ? clampOffsetMs(parsed.offsetMs)
          : DEFAULT_SETTINGS.offsetMs,
      scrollSpeed:
        typeof parsed.scrollSpeed === 'number' && Number.isFinite(parsed.scrollSpeed)
          ? Math.max(0.7, Math.min(1.6, Number(parsed.scrollSpeed.toFixed(2))))
          : DEFAULT_SETTINGS.scrollSpeed,
      volume:
        typeof parsed.volume === 'number' && Number.isFinite(parsed.volume)
          ? Math.max(0, Math.min(1, parsed.volume))
          : DEFAULT_SETTINGS.volume,
      sfxEnabled:
        typeof parsed.sfxEnabled === 'boolean' ? parsed.sfxEnabled : DEFAULT_SETTINGS.sfxEnabled,
      showBeatLines:
        typeof parsed.showBeatLines === 'boolean'
          ? parsed.showBeatLines
          : DEFAULT_SETTINGS.showBeatLines,
    };
  } catch {
    return {...DEFAULT_SETTINGS};
  }
}

export function saveSettings(settings: GameSettings): void {
  try {
    window.localStorage.setItem(SETTINGS_KEY, JSON.stringify(settings));
  } catch {
    // Ignore storage quota / privacy mode errors
  }
}

type RecordsMap = Record<string, BestRecord>;

function makeRecordKey(trackId: string, difficulty: Difficulty): string {
  return `${trackId}::${difficulty}`;
}

export function loadAllRecords(): RecordsMap {
  try {
    const raw = window.localStorage.getItem(RECORDS_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw) as RecordsMap;
    return parsed && typeof parsed === 'object' ? parsed : {};
  } catch {
    return {};
  }
}

export function getBestRecord(trackId: string, difficulty: Difficulty): BestRecord | null {
  const map = loadAllRecords();
  return map[makeRecordKey(trackId, difficulty)] ?? null;
}

export function saveBestRecord(
  trackId: string,
  difficulty: Difficulty,
  candidate: Omit<BestRecord, 'plays' | 'updatedAt'>
): {isNewBest: boolean; previousBestScore: number | null; saved: BestRecord} {
  const map = loadAllRecords();
  const key = makeRecordKey(trackId, difficulty);
  const existing = map[key];
  const previousBestScore = existing ? existing.score : null;

  const isNewBest =
    !existing ||
    candidate.score > existing.score ||
    (candidate.score === existing.score && candidate.accuracy > existing.accuracy);

  const saved: BestRecord = isNewBest
    ? {
        ...candidate,
        cleared: candidate.cleared || Boolean(existing?.cleared),
        plays: (existing?.plays ?? 0) + 1,
        updatedAt: Date.now(),
      }
    : {
        ...existing,
        cleared: existing.cleared || candidate.cleared,
        plays: (existing.plays ?? 0) + 1,
        updatedAt: Date.now(),
      };

  map[key] = saved;
  try {
    window.localStorage.setItem(RECORDS_KEY, JSON.stringify(map));
  } catch {
    // Ignore quota errors
  }

  return {isNewBest, previousBestScore, saved};
}

export function clearAllRecords(): void {
  try {
    window.localStorage.removeItem(RECORDS_KEY);
  } catch {
    // Ignore
  }
}

export function buildTrackFingerprint(file: File): string {
  const safeName = file.name.toLowerCase().trim().slice(0, 80);
  return `file_${safeName}_${file.size}_${file.lastModified}`;
}
