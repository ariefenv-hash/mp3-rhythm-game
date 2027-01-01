import type {AnalysisResult} from '../audio/dsp';
import type {Difficulty} from '../types/game';

/**
 * 曲库持久化：IndexedDB `rhythm_library_v2`。
 * 存「原始文件 Blob + 可序列化的分析结果」，不存 AudioBuffer（不可结构化克隆）。
 * 重新打开时曲库秒开；选中某首时再从 Blob 走 decodeAudioData 还原播放用缓冲
 * （实测解码 11–43ms，远快于重跑 DSP）。
 * 音乐始终只在本机，绝不上传。
 */
export interface LibraryEntry {
  id: string;
  meta: AnalysisResult;
  file: Blob;
  addedAt: number;
  lastPlayedAt: number;
}

const DB_NAME = 'rhythm_library_v2';
const STORE = 'tracks';
const DB_VERSION = 1;
const ACTIVE_KEY = 'rhythm_library_active_v2';

function openDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, DB_VERSION);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(STORE)) db.createObjectStore(STORE, {keyPath: 'id'});
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error ?? new Error('无法打开本机曲库数据库'));
  });
}

function txDone(tx: IDBTransaction): Promise<void> {
  return new Promise((resolve, reject) => {
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error ?? new Error('曲库写入失败'));
    tx.onabort = () => reject(tx.error ?? new Error('曲库写入被中止'));
  });
}

export async function loadLibrary(): Promise<LibraryEntry[]> {
  try {
    const db = await openDb();
    const rows = await new Promise<LibraryEntry[]>((resolve, reject) => {
      const req = db.transaction(STORE, 'readonly').objectStore(STORE).getAll();
      req.onsuccess = () => resolve((req.result ?? []) as LibraryEntry[]);
      req.onerror = () => reject(req.error);
    });
    db.close();
    return rows.filter((r) => r && r.meta && r.file);
  } catch {
    return [];
  }
}

/** 单首写入；配额不足时返回 false（调用方保留在内存，本次会话仍可用）。 */
export async function putEntry(entry: LibraryEntry): Promise<boolean> {
  try {
    const db = await openDb();
    const tx = db.transaction(STORE, 'readwrite');
    tx.objectStore(STORE).put(entry);
    await txDone(tx);
    db.close();
    return true;
  } catch {
    return false;
  }
}

export async function removeEntry(id: string): Promise<void> {
  try {
    const db = await openDb();
    const tx = db.transaction(STORE, 'readwrite');
    tx.objectStore(STORE).delete(id);
    await txDone(tx);
    db.close();
  } catch {
    // 隐私模式 / 无 IDB：忽略，内存态仍可移除
  }
}

export async function touchPlayed(id: string): Promise<void> {
  try {
    const db = await openDb();
    const store = db.transaction(STORE, 'readwrite').objectStore(STORE);
    const row = await new Promise<LibraryEntry | undefined>((resolve, reject) => {
      const req = store.get(id);
      req.onsuccess = () => resolve(req.result as LibraryEntry | undefined);
      req.onerror = () => reject(req.error);
    });
    if (row) {
      const tx = db.transaction(STORE, 'readwrite');
      tx.objectStore(STORE).put({...row, lastPlayedAt: Date.now()});
      await txDone(tx);
    }
    db.close();
  } catch {
    // ignore
  }
}

export function loadActiveId(): string | null {
  try {
    return window.localStorage.getItem(ACTIVE_KEY);
  } catch {
    return null;
  }
}

export function saveActiveId(id: string): void {
  try {
    window.localStorage.setItem(ACTIVE_KEY, id);
  } catch {
    // ignore
  }
}

export function clearActiveId(): void {
  try {
    window.localStorage.removeItem(ACTIVE_KEY);
  } catch {
    // ignore
  }
}

export type LibrarySort = 'recent' | 'added' | 'title' | 'bpm' | 'duration';

export const SORT_LABELS: Record<LibrarySort, string> = {
  recent: '最近演奏',
  added: '最近导入',
  title: '曲名',
  bpm: 'BPM',
  duration: '时长',
};

export function sortEntries(entries: LibraryEntry[], sort: LibrarySort, query = ''): LibraryEntry[] {
  const q = query.trim().toLowerCase();
  const list = entries.filter(
    (e) => !q || `${e.meta.title} ${e.meta.subtitle}`.toLowerCase().includes(q)
  );
  return [...list].sort((a, b) => {
    switch (sort) {
      case 'title': return a.meta.title.localeCompare(b.meta.title, 'zh-Hans-CN');
      case 'bpm': return b.meta.bpm - a.meta.bpm || a.meta.title.localeCompare(b.meta.title);
      case 'duration': return b.meta.duration - a.meta.duration;
      case 'added': return b.addedAt - a.addedAt;
      default: return b.lastPlayedAt - a.lastPlayedAt || b.addedAt - a.addedAt;
    }
  });
}

export function noteDensity(meta: AnalysisResult, difficulty: Difficulty): number {
  return meta.duration > 0 ? meta.charts[difficulty].length / meta.duration : 0;
}
