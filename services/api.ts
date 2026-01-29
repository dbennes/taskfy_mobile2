// services/api.ts
import AsyncStorage from '@react-native-async-storage/async-storage';
import axios, { AxiosError } from 'axios';
import { Buffer } from 'buffer';
import { router } from 'expo-router';
import { BASE_URL } from '../config/config.js';

import {
  readJobcardsCache,
  writeJobcardsCache,
  readAllRfidsCache,
  writeAllRfidsCache,
  readJobcardManpowersCache,
  writeJobcardManpowersCache,
  clearLargeCaches,
} from '../utils/fsCache';

// ===================== AXIOS (instância única) =====================
export const http = axios.create({
  baseURL: BASE_URL,           // ex.: http://192.168.1.2:8080
  timeout: 20000,
  adapter: 'xhr',              // força XHR no React Native
  validateStatus: (s) => s >= 200 && s < 300,
});

// Log útil em release (aparece no `adb logcat` como ReactNativeJS)
http.interceptors.response.use(
  (r) => r,
  (e: AxiosError) => {
    const status = e.response?.status;
    const url = e.config?.url;
    const code = (e as any)?.code || '';
    console.log('HTTP ERR', { url, status, code, message: e.message });
    return Promise.reject(e);
  }
);

// ===================== Helpers de Auth =====================
function decodeJwtPayload(token: string) {
  try {
    const [, payloadB64] = token.split('.');
    const normalized = payloadB64.replace(/-/g, '+').replace(/_/g, '/');
    const json = Buffer.from(normalized, 'base64').toString('utf8');
    return JSON.parse(json);
  } catch {
    return null;
  }
}

async function forceLogout() {
  // limpa tokens + chaves antigas (evita legado de SQLite cheio)
  await AsyncStorage.multiRemove(['access', 'refresh', 'jobcards', 'all_rfids']);
  // limpa caches grandes em FileSystem
  await clearLargeCaches();
  router.replace('/login');
}

const TOKEN_URL = '/api/token/';
const REFRESH_URL = '/api/token/refresh/';

export async function getValidAccessToken(): Promise<string | null> {
  let access = await AsyncStorage.getItem('access');
  const refresh = await AsyncStorage.getItem('refresh');
  if (!access || !refresh) return null;

  const payload = decodeJwtPayload(access);
  const now = Math.floor(Date.now() / 1000);
  const SKEW = 30;

  if (!payload || (payload.exp && payload.exp <= now + SKEW)) {
    try {
      const res = await http.post(REFRESH_URL, { refresh });
      const data = res.data as { access?: string };
      access = data.access ?? null;
      if (!access) {
        await forceLogout();
        return null;
      }
      await AsyncStorage.setItem('access', access);
    } catch {
      await forceLogout();
      return null;
    }
  }
  return access;
}

async function getHeaders(): Promise<Record<string, string>> {
  const token = await getValidAccessToken();
  const h: Record<string, string> = { 'Content-Type': 'application/json' };
  if (token) h.Authorization = `Bearer ${token}`;
  return h;
}

// ===================== Helpers (fetch timeout / paginação) =====================
async function fetchWithTimeout(url: string, options: RequestInit = {}, timeoutMs = 20000) {
  const controller = new AbortController();
  const t = setTimeout(() => controller.abort(), timeoutMs);
  try {
    return await fetch(url, { ...options, signal: controller.signal });
  } finally {
    clearTimeout(t);
  }
}

function absolutizeMaybe(next: string) {
  if (!next) return next;
  if (next.startsWith('http://') || next.startsWith('https://')) return next;
  if (next.startsWith('/')) return `${String(BASE_URL).replace(/\/$/, '')}${next}`;
  return `${String(BASE_URL).replace(/\/$/, '')}/${next}`;
}

// ===================== PATHS =====================
const JOBCARDS_URL = '/api/jobcard/list/';
const ADVANCE_URL = (id: string) => `/api/jobcard/advance/${encodeURIComponent(id)}/`;

const RFID_CHECK_URL = '/api/rfid/check/';
const RFID_UPDATE_URL = '/api/rfid/update-location/';
const ALL_RFID_URL = '/api/rfid/all/';

const IMPEDIMENTS_URL = '/api/impediments/create/';

const MANPOWERS_URL = (jobcardNumber: string) =>
  `/api/jobcard/${encodeURIComponent(jobcardNumber)}/manpowers/`;

const DFR_CLOSE_URL = (jobcardNumber: string) =>
  `/api/dfr/${encodeURIComponent(jobcardNumber)}/close/`;

const PDF_MANIFEST_URL = '/api/pdfs/manifest/';

// ===================== LOGIN (fetch – robusto no Android 15) =====================
export async function loginWithFetch(
  username: string,
  password: string
): Promise<{ ok: true } | { ok: false; reason: string }> {
  const u = username.trim();
  const full = `${String(BASE_URL).replace(/\/$/, '')}${TOKEN_URL}`;

  const controller = new AbortController();
  const id = setTimeout(() => controller.abort(), 20000);

  const r = await fetch(full, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ username: u, password }),
    signal: controller.signal,
  });
  clearTimeout(id);

  if (!r.ok) {
    if (r.status === 401) return { ok: false, reason: 'Invalid credentials.' };
    return { ok: false, reason: `Server responded ${r.status}.` };
  }

  const data = (await r.json().catch(() => null)) as { access?: string; refresh?: string } | null;
  if (!data?.access || !data?.refresh) {
    return { ok: false, reason: 'Server did not return tokens.' };
  }

  await AsyncStorage.multiSet([
    ['access', data.access],
    ['refresh', data.refresh],
    ['username', u],
  ]);

  // multiusuário offline (mantém seu fluxo)
  const offlineUsersRaw = await AsyncStorage.getItem('offlineUsers');
  const offlineUsers = offlineUsersRaw ? JSON.parse(offlineUsersRaw) : {};
  offlineUsers[u] = { access: data.access, refresh: data.refresh };
  await AsyncStorage.setItem('offlineUsers', JSON.stringify(offlineUsers));

  return { ok: true };
}

// ===================== APIs =====================

// ✅ JobCards: ONLINE + paginação DRF + cache FileSystem (não estoura SQLite)
export async function fetchJobcards(): Promise<any[]> {
  let headers = await getHeaders();

  // offline/sem token -> cache
  if (!headers.Authorization) {
    const cached = await readJobcardsCache();
    if (cached.length) return cached;
    await forceLogout();
    return [];
  }

  try {
    // 1) primeira página
    const res = await http.get(JOBCARDS_URL, { headers });
    const first = res.data as any;

    // API retorna lista direta
    if (Array.isArray(first)) {
      await writeJobcardsCache(first);
      return first;
    }

    // paginação DRF
    let all: any[] = Array.isArray(first?.results) ? [...first.results] : [];
    let next: string | null = first?.next || null;

    while (next) {
      const url = absolutizeMaybe(next);
      const r = await fetchWithTimeout(url, { headers: headers as any }, 20000);
      if (!r.ok) break;
      const page = await r.json().catch(() => null);
      if (Array.isArray(page?.results)) all.push(...page.results);
      next = page?.next || null;
    }

    await writeJobcardsCache(all);
    return all;
  } catch (err: any) {
    // 401 -> tenta refresh e repete 1x
    if (err?.response?.status === 401) {
      try {
        headers = await getHeaders();
        if (headers.Authorization) {
          const res2 = await http.get(JOBCARDS_URL, { headers });
          const data2 = res2.data as any;

          if (Array.isArray(data2)) {
            await writeJobcardsCache(data2);
            return data2;
          }

          let all: any[] = Array.isArray(data2?.results) ? [...data2.results] : [];
          let next: string | null = data2?.next || null;

          while (next) {
            const url = absolutizeMaybe(next);
            const r = await fetchWithTimeout(url, { headers: headers as any }, 20000);
            if (!r.ok) break;
            const page = await r.json().catch(() => null);
            if (Array.isArray(page?.results)) all.push(...page.results);
            next = page?.next || null;
          }

          await writeJobcardsCache(all);
          return all;
        }
      } catch {}
    }

    // fallback cache
    const cached = await readJobcardsCache();
    if (cached.length) return cached;

    await forceLogout();
    return [];
  }
}

// Avançar/Concluir JobCard
export async function postJobcardAdvance(
  jobcardId: string,
  payload: any = { status: 'COMPLETED' }
): Promise<boolean> {
  let headers = await getHeaders();
  if (!headers.Authorization) return false;

  try {
    await http.post(ADVANCE_URL(jobcardId), payload, { headers });
    return true;
  } catch (err: any) {
    if (err?.response?.status === 401) {
      try {
        headers = await getHeaders();
        if (headers.Authorization) {
          await http.post(ADVANCE_URL(jobcardId), payload, { headers });
          return true;
        }
      } catch {}
    }
    return false;
  }
}

// Verificação de RFIDs
export async function postRFIDCheck(rfids: string[]): Promise<any[]> {
  let headers = await getHeaders();
  if (!headers.Authorization) throw new Error('Offline or invalid token');

  try {
    const res = await http.post(RFID_CHECK_URL, { rfids }, { headers });
    return res.data as any[];
  } catch (err: any) {
    if (err?.response?.status === 401) {
      headers = await getHeaders();
      if (headers.Authorization) {
        const res2 = await http.post(RFID_CHECK_URL, { rfids }, { headers });
        return res2.data as any[];
      }
    }
    throw err;
  }
}

// Atualização de localização de RFIDs
export async function postRFIDUpdate(rfids: string[], location: string): Promise<boolean> {
  let headers = await getHeaders();
  if (!headers.Authorization) return false;

  try {
    await http.post(RFID_UPDATE_URL, { rfids, location }, { headers });
    return true;
  } catch (err: any) {
    if (err?.response?.status === 401) {
      headers = await getHeaders();
      if (headers.Authorization) {
        await http.post(RFID_UPDATE_URL, { rfids, location }, { headers });
        return true;
      }
    }
    return false;
  }
}

// Criar impedimento
export async function postImpediment(payload: any): Promise<boolean> {
  let headers = await getHeaders();
  if (!headers.Authorization) return false;

  try {
    await http.post(IMPEDIMENTS_URL, payload, { headers });
    return true;
  } catch (err: any) {
    if (err?.response?.status === 401) {
      headers = await getHeaders();
      if (headers.Authorization) {
        await http.post(IMPEDIMENTS_URL, payload, { headers });
        return true;
      }
    }
    console.error('Erro ao salvar impediment:', err?.response?.data || err);
    return false;
  }
}

// Tipos fortes
export type ManpowerItem = {
  jobcard_number: string;
  discipline: string;
  working_code: string;
  direct_labor: string;
  qty: number | string;
  hours: number | null;
  task_order: number;
  task_description?: string | null;
};
export type JobcardManpowersResponse = {
  jobcard: string;
  discipline: string;
  working_code: string;
  manpowers: ManpowerItem[];
  all_labors?: string[];
};

// ✅ Manpowers com cache por jobcard (FileSystem)
export async function fetchJobcardManpowers(jobcardNumber: string): Promise<JobcardManpowersResponse> {
  const key = String(jobcardNumber);

  let headers = await getHeaders();
  if (!headers.Authorization) {
    const cached = await readJobcardManpowersCache(key);
    if (cached) return cached as JobcardManpowersResponse;
    throw new Error('Token inválido');
  }

  try {
    const res = await http.get(MANPOWERS_URL(jobcardNumber), { headers });
    await writeJobcardManpowersCache(key, res.data);
    return res.data as JobcardManpowersResponse;
  } catch (err: any) {
    if (err?.response?.status === 401) {
      headers = await getHeaders();
      if (headers.Authorization) {
        const res2 = await http.get(MANPOWERS_URL(jobcardNumber), { headers });
        await writeJobcardManpowersCache(key, res2.data);
        return res2.data as JobcardManpowersResponse;
      }
    }

    const cached = await readJobcardManpowersCache(key);
    if (cached) return cached as JobcardManpowersResponse;

    throw err;
  }
}

// Fechar DFR
export async function postCloseDFR(
  jobcardNumber: string,
  report_date: string,
  items: Array<{
    task_description: string;
    task_order?: number | null;
    direct_labor: string;
    hours: number;
    qty: number;
    jobcard_number?: string;
    discipline?: string;
    working_code?: string;
    source?: string;
  }>,
  notes?: string,
  snapshot?: any
): Promise<any> {
  let headers = await getHeaders();
  if (!headers.Authorization) throw new Error('Token inválido');

  const body = { report_date, items, notes: notes || '', snapshot: snapshot ?? null };

  try {
    const res = await http.post(DFR_CLOSE_URL(jobcardNumber), body, { headers });
    return res.data;
  } catch (err: any) {
    if (err?.response?.status === 401) {
      headers = await getHeaders();
      if (headers.Authorization) {
        const res2 = await http.post(DFR_CLOSE_URL(jobcardNumber), body, { headers });
        return res2.data;
      }
    }
    throw err;
  }
}

// ✅ Lista completa de RFIDs (cache FileSystem)
export async function fetchAllRFIDs(): Promise<string[]> {
  let headers = await getHeaders();

  if (!headers.Authorization) {
    const cached = await readAllRfidsCache();
    return cached;
  }

  try {
    const res = await http.get(ALL_RFID_URL, { headers });
    const arr = Array.isArray(res.data) ? (res.data as string[]) : [];
    await writeAllRfidsCache(arr);
    return arr;
  } catch (err: any) {
    const cached = await readAllRfidsCache();
    return cached;
  }
}

// ===================== PDFs (axios + ETag) =====================
export async function fetchPdfManifest() {
  const headers = await getHeaders();
  if (!headers.Authorization) throw new Error('Token inválido');
  const res = await http.get(PDF_MANIFEST_URL, { headers });
  return res.data as Array<{
    id: string;
    filename: string;
    version: string;
    sha256: string;
    size_bytes: number;
    updated_at: string;
    url: string;
    etag?: string | null;
  }>;
}

export async function downloadPdfWithEtag(pathOrUrl: string, etag?: string) {
  const headers = await getHeaders();
  if (!headers.Authorization) throw new Error('Token inválido');

  const path = pathOrUrl.startsWith('http')
    ? new URL(pathOrUrl).pathname
    : pathOrUrl;

  const res = await http.get(path, {
    headers: { ...headers, ...(etag ? { 'If-None-Match': etag } : {}) },
    responseType: 'arraybuffer',
    validateStatus: (s) => s === 200 || s === 304,
  });
  return res;
}
