// utils/fsCache.ts
import * as FileSystem from 'expo-file-system';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { BASE_URL } from '../config/config.js';

const APP_DIR = `${FileSystem.documentDirectory}taskfy/`;
const CACHE_DIR = `${APP_DIR}cache/`;

export const CACHE_KEYS = {
  JOBCARDS: 'jobcards',
  JOBCARDS_STATS: 'jobcards_stats',
  ALL_RFIDS: 'all_rfids',
} as const;

function sanitizeFileName(input: string) {
  return input
    .toString()
    .replace(/^https?:\/\//i, '')
    .replace(/[^a-zA-Z0-9._-]/g, '_')
    .slice(0, 180);
}

async function ensureDir(dir: string) {
  try {
    const info = await FileSystem.getInfoAsync(dir);
    if (!info.exists) await FileSystem.makeDirectoryAsync(dir, { intermediates: true });
  } catch {}
}

async function getNamespace() {
  const username = (await AsyncStorage.getItem('username')) || 'anon';
  const hostKey = sanitizeFileName(String(BASE_URL || 'base'));
  const userKey = sanitizeFileName(username);
  return `u_${userKey}__h_${hostKey}`;
}

async function getPathForKey(key: string) {
  await ensureDir(CACHE_DIR);
  const ns = await getNamespace();
  const safeKey = sanitizeFileName(key);
  return `${CACHE_DIR}${ns}__${safeKey}.json`;
}

async function writeAtomic(path: string, content: string) {
  const tmp = `${path}.tmp.${Date.now()}`;
  await FileSystem.writeAsStringAsync(tmp, content, { encoding: FileSystem.EncodingType.UTF8 });
  try {
    await FileSystem.deleteAsync(path, { idempotent: true });
  } catch {}
  await FileSystem.moveAsync({ from: tmp, to: path });
}

export async function writeCacheJSON(key: string, data: any) {
  const path = await getPathForKey(key);
  const json = JSON.stringify(data ?? null);
  await writeAtomic(path, json);
}

export async function readCacheJSON<T = any>(key: string, fallback: T): Promise<T> {
  try {
    const path = await getPathForKey(key);
    const info = await FileSystem.getInfoAsync(path);
    if (!info.exists) return fallback;

    const txt = await FileSystem.readAsStringAsync(path, {
      encoding: FileSystem.EncodingType.UTF8,
    });

    if (!txt) return fallback;
    return JSON.parse(txt) as T;
  } catch {
    return fallback;
  }
}

export async function removeCache(key: string) {
  try {
    const path = await getPathForKey(key);
    await FileSystem.deleteAsync(path, { idempotent: true });
  } catch {}
}

export async function clearLargeCaches() {

    await removeCache(CACHE_KEYS.JOBCARDS);
    await removeCache(CACHE_KEYS.JOBCARDS_STATS);
    await removeCache(CACHE_KEYS.ALL_RFIDS);

    // ✅ também limpa o legado no AsyncStorage
    await cleanupLegacyAsyncStorageLargeKeys();
}




// -------------------------
// Status normalize (para stats)
// -------------------------
export type JobcardsStats = {
  total: number;
  open: number;        // NOT CHECKED
  preliminary: number; // PRELIMINARY JOBCARD CHECKED
  ded: number;         // DED JOBCARD CHECKED
  afc: number;         // AFC JOBCARD CHECKED
  planning: number;    // PLANNING JOBCARD CHECKED
  offshore: number;    // OFFSHORE FIELD JOBCARD CHECKED
  released: number;    // RELEASED FOR EXECUTION
  finalized: number;   // JOBCARD FINALIZED
  canceled: number;    // CANCELED
  updatedAt: number;
};

export type CanonStatus =
  | 'NOT CHECKED'
  | 'PRELIMINARY JOBCARD CHECKED'
  | 'DED JOBCARD CHECKED'
  | 'AFC JOBCARD CHECKED'
  | 'PLANNING JOBCARD CHECKED'
  | 'OFFSHORE FIELD JOBCARD CHECKED'
  | 'RELEASED FOR EXECUTION'
  | 'JOBCARD FINALIZED'
  | 'CANCELED';

export function normalizeStatusForStats(input?: string): CanonStatus {
  const s = (input || '')
    .trim()
    .replace(/\s+/g, ' ')
    .replace(/[.]+$/g, '') // remove "..." no final
    .toUpperCase();

  const map: Record<string, CanonStatus> = {
    '': 'NOT CHECKED',
    'NO CHECKED': 'NOT CHECKED',
    'NOT CHECKED': 'NOT CHECKED',
    'OPEN': 'NOT CHECKED',

    'PRELIMINARY JOBCARD CHECKED': 'PRELIMINARY JOBCARD CHECKED',
    'PRELIMINARY CHECKED': 'PRELIMINARY JOBCARD CHECKED',

    'DED JOBCARD CHECKED': 'DED JOBCARD CHECKED',
    'DED CHECKED': 'DED JOBCARD CHECKED',

    'AFC JOBCARD CHECKED': 'AFC JOBCARD CHECKED',
    'AFC CHECKED': 'AFC JOBCARD CHECKED',

    'PLANNING JOBCARD CHECKED': 'PLANNING JOBCARD CHECKED',
    'PLANNING CHECKED': 'PLANNING JOBCARD CHECKED',

    'OFFSHORE FIELD JOBCARD CHECKED': 'OFFSHORE FIELD JOBCARD CHECKED',
    'OFFSHORE CHECKED': 'OFFSHORE FIELD JOBCARD CHECKED',

    'RELEASED FOR EXECUTION': 'RELEASED FOR EXECUTION',
    'RELEASED FOR EXECUTE': 'RELEASED FOR EXECUTION',
    'APPROVED TO EXECUTE': 'RELEASED FOR EXECUTION',
    'APPROVED FOR EXECUTION': 'RELEASED FOR EXECUTION',

    'JOBCARD FINALIZED': 'JOBCARD FINALIZED',
    'JOB CARD FINALIZED': 'JOBCARD FINALIZED',
    'FINALIZED': 'JOBCARD FINALIZED',
    'COMPLETED': 'JOBCARD FINALIZED',
    'FINISHED': 'JOBCARD FINALIZED',
    'DONE': 'JOBCARD FINALIZED',

    'CANCELED': 'CANCELED',
    'CANCELLED': 'CANCELED',
  };

  return map[s] || 'NOT CHECKED';
}

function computeJobcardsStats(list: any[]): JobcardsStats {
  let open = 0, preliminary = 0, ded = 0, afc = 0, planning = 0, offshore = 0, released = 0, finalized = 0, canceled = 0;

  for (const jc of list || []) {
    const st = normalizeStatusForStats(jc?.jobcard_status);
    if (st === 'NOT CHECKED') open++;
    else if (st === 'PRELIMINARY JOBCARD CHECKED') preliminary++;
    else if (st === 'DED JOBCARD CHECKED') ded++;
    else if (st === 'AFC JOBCARD CHECKED') afc++;
    else if (st === 'PLANNING JOBCARD CHECKED') planning++;
    else if (st === 'OFFSHORE FIELD JOBCARD CHECKED') offshore++;
    else if (st === 'RELEASED FOR EXECUTION') released++;
    else if (st === 'JOBCARD FINALIZED') finalized++;
    else if (st === 'CANCELED') canceled++;
  }

  return {
    total: (list || []).length,
    open,
    preliminary,
    ded,
    afc,
    planning,
    offshore,
    released,
    finalized,
    canceled,
    updatedAt: Date.now(),
  };
}

// -------------------------
// Jobcards cache (LISTA GRANDE)
// -------------------------
export async function readJobcardsCache(): Promise<any[]> {
  const data = await readCacheJSON<any>(CACHE_KEYS.JOBCARDS, []);
  if (Array.isArray(data)) return data;
  if (Array.isArray(data?.results)) return data.results;
  return [];
}

export async function writeJobcardsCache(list: any[]) {
  const arr = Array.isArray(list) ? list : [];
  await writeCacheJSON(CACHE_KEYS.JOBCARDS, arr);

  // ✅ salva também o resumo leve (instantâneo no Home)
  const stats = computeJobcardsStats(arr);
  await writeCacheJSON(CACHE_KEYS.JOBCARDS_STATS, stats);
}

export async function readJobcardsStats(): Promise<JobcardsStats> {
  const empty: JobcardsStats = {
    total: 0,
    open: 0,
    preliminary: 0,
    ded: 0,
    afc: 0,
    planning: 0,
    offshore: 0,
    released: 0,
    finalized: 0,
    canceled: 0,
    updatedAt: 0,
  };

  return await readCacheJSON<JobcardsStats>(CACHE_KEYS.JOBCARDS_STATS, empty);
}

// -------------------------
// RFIDs (pode ser grande)
// -------------------------
export async function readAllRfidsCache(): Promise<string[]> {
  const data = await readCacheJSON<any>(CACHE_KEYS.ALL_RFIDS, []);
  return Array.isArray(data) ? data : [];
}

export async function writeAllRfidsCache(list: string[]) {
  await writeCacheJSON(CACHE_KEYS.ALL_RFIDS, Array.isArray(list) ? list : []);
}

// -------------------------
// Per-jobcard (pode ser grande)
// -------------------------
export async function readJobcardManpowersCache(jobcardKey: string) {
  return readCacheJSON<any>(`jobcard_manpowers_${jobcardKey}`, null);
}

export async function writeJobcardManpowersCache(jobcardKey: string, payload: any) {
  await writeCacheJSON(`jobcard_manpowers_${jobcardKey}`, payload);
}


// ✅ limpa chaves antigas e gigantes do AsyncStorage (legado)
export async function cleanupLegacyAsyncStorageLargeKeys() {
  try {
    // chaves antigas clássicas
    await AsyncStorage.multiRemove(["jobcards", "jobcards_offline", "all_rfids"]);
  } catch {}

  try {
    // remove caches por jobcard salvos como milhares de keys
    const keys = await AsyncStorage.getAllKeys();
    const big = keys.filter(
      (k) =>
        k.startsWith("jobcard_manpowers_") ||
        k.startsWith("jobcard_details_") ||
        k.startsWith("jobcards_cache_")
    );
    if (big.length) await AsyncStorage.multiRemove(big);
  } catch {}
}

// ✅ atualiza status dentro do cache grande (FileSystem), sem SQLite
export async function patchJobcardStatusInCache(jobcardId: string, newStatus: string) {
  try {
    const list = await readJobcardsCache();
    if (!list.length) return;

    const key = String(jobcardId);
    const idx = list.findIndex((jc: any) => {
      const id = jc?.job_card_number ?? jc?.id ?? jc?.pk;
      return String(id) === key;
    });

    if (idx >= 0) {
      list[idx] = { ...list[idx], jobcard_status: newStatus };
      await writeJobcardsCache(list);
    }
  } catch {}
}