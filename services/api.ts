// services/api.ts
import AsyncStorage from '@react-native-async-storage/async-storage';
import axios from 'axios';
import { Buffer } from 'buffer';
import { router } from 'expo-router';
import { BASE_URL } from '../config/config.js';

// resolvi direcionar apenas para URL usando a do config.

// FBV endpoints (Opção 1)
const JOBCARDS_URL = `${BASE_URL}/api/jobcard/list/`;
const ADVANCE_URL = (id: string) =>
  `${BASE_URL}/api/jobcard/advance/${encodeURIComponent(id)}/`;

const REFRESH_URL = `${BASE_URL}/api/token/refresh/`;

// axios com timeout básico
const http = axios.create({ timeout: 10000 });

function decodeJwtPayload(token: string) {
  try {
    const [, payloadB64] = token.split('.');
    const json = Buffer.from(payloadB64, 'base64').toString('utf8');
    return JSON.parse(json);
  } catch {
    return null;
  }
}

async function forceLogout() {
  await AsyncStorage.multiRemove(['access', 'refresh', 'jobcards']);
  router.replace('/login');
}

export async function getValidAccessToken(): Promise<string | null> {
  let access = await AsyncStorage.getItem('access');
  const refresh = await AsyncStorage.getItem('refresh');
  if (!access || !refresh) return null;

  const payload = decodeJwtPayload(access);
  const now = Math.floor(Date.now() / 1000);
  const SKEW = 30; // margem de 30s

  // refresh se expirou (ou faltando <=30s)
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
  return token ? { Authorization: `Bearer ${token}` } : {};
}

export async function fetchJobcards(): Promise<any[]> {
  let headers = await getHeaders();
  if (!headers.Authorization) {
    const local = await AsyncStorage.getItem('jobcards');
    if (local) return JSON.parse(local);
    await forceLogout();
    return [];
  }

  try {
    const res = await http.get(JOBCARDS_URL, { headers });
    await AsyncStorage.setItem('jobcards', JSON.stringify(res.data));
    return res.data as any[];
  } catch (err: any) {
    // Retry em 401 (refresh já é chamado em getHeaders, mas tenta mais 1x)
    if (err?.response?.status === 401) {
      try {
        headers = await getHeaders();
        if (headers.Authorization) {
          const res2 = await http.get(JOBCARDS_URL, { headers });
          await AsyncStorage.setItem('jobcards', JSON.stringify(res2.data));
          return res2.data as any[];
        }
      } catch {}
    }

    // Offline fallback
    const local = await AsyncStorage.getItem('jobcards');
    if (local) return JSON.parse(local);

    // Se não tem cache, força login
    await forceLogout();
    return [];
  }
}

/**
 * Post para avançar/concluir jobcard com retry e refresh embutidos.
 * Use esta função na tela de detalhes (em vez de duplicar axios.post lá).
 */
export async function postJobcardAdvance(
  jobcardId: string,
  payload: any = { status: 'COMPLETED' }
): Promise<boolean> {
  let headers = await getHeaders();
  if (!headers.Authorization) {
    return false; // sem token válido; deixe a tela enfileirar como offline
  }

  try {
    await http.post(ADVANCE_URL(jobcardId), payload, { headers });
    return true;
  } catch (err: any) {
    if (err?.response?.status === 401) {
      try {
        headers = await getHeaders(); // tenta refresh
        if (headers.Authorization) {
          await http.post(ADVANCE_URL(jobcardId), payload, { headers });
          return true;
        }
      } catch {}
    }
    // falhou de vez (provável offline): deixe a tela enfileirar
    return false;
  }
}

// src/services/api.ts
export const API_URL = 'https://SEU_BACKEND' // ajuste
let token: string | null = null;

export function setToken(t: string) { token = t; }

async function authFetch(path: string, init: RequestInit = {}) {
  const headers = new Headers(init.headers || {});
  if (token) headers.set('Authorization', `Bearer ${token}`);
  return fetch(`${API_URL}${path}`, { ...init, headers });
}

export async function fetchPdfManifest() {
  const res = await authFetch('/api/pdfs/manifest/');
  if (!res.ok) throw new Error(`Manifest error ${res.status}`);
  return res.json(); // [{id, filename, version, sha256, size_bytes, updated_at, url}]
}

export async function downloadPdfWithEtag(url: string, etag?: string) {
  const headers: any = {};
  if (etag) headers['If-None-Match'] = etag;
  const res = await authFetch(new URL(url).pathname, { headers });
  return res;
}

// --- RFID Endpoints ---
const RFID_CHECK_URL = `${BASE_URL}/api/rfid/check/`;
const RFID_UPDATE_URL = `${BASE_URL}/api/rfid/update-location/`;

/**
 * Verifica uma lista de RFIDs contra o banco.
 * Retorna [{rfid, status, location?}, ...]
 */
export async function postRFIDCheck(rfids: string[]): Promise<any[]> {
  let headers = await getHeaders();
  if (!headers.Authorization) {
    throw new Error("Token inválido");
  }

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

/**
 * Atualiza a localização de uma lista de RFIDs.
 */
export async function postRFIDUpdate(rfids: string[], location: string): Promise<boolean> {
  let headers = await getHeaders();
  if (!headers.Authorization) {
    return false;
  }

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

// --- Impediments Endpoints ---
const IMPEDIMENTS_URL = `${BASE_URL}/api/impediments/create/`;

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
    console.error("Erro ao salvar impediment:", err?.response?.data || err);
    return false;
  }
}

// --- Appropriation / DFR Endpoints ---
const MANPOWERS_URL = (jobcardNumber: string) =>
  `${BASE_URL}/api/jobcard/${encodeURIComponent(jobcardNumber)}/manpowers/`;

/** Tipos fortes para a tela */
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
  /** Catálogo global sem repetição (vem da MESMA rota) */
  all_labors?: string[];
};

/**
 * Busca manpowers de um JobCard com descrição da tarefa (via TaskBase)
 * e o catálogo global de direct_labor (campo all_labors).
 */
export async function fetchJobcardManpowers(
  jobcardNumber: string
): Promise<JobcardManpowersResponse> {
  let headers = await getHeaders();
  if (!headers.Authorization) throw new Error("Token inválido");

  try {
    const res = await http.get(MANPOWERS_URL(jobcardNumber), { headers });
    return res.data as JobcardManpowersResponse;
  } catch (err: any) {
    if (err?.response?.status === 401) {
      headers = await getHeaders();
      if (headers.Authorization) {
        const res2 = await http.get(MANPOWERS_URL(jobcardNumber), { headers });
        return res2.data as JobcardManpowersResponse;
      }
    }
    throw err;
  }
}

/**
 * Fecha o DFR de um JobCard (gera número sequencial no backend).
 * Envie opcionalmente a data do DFR (YYYY-MM-DD) e qualquer payload extra.
 *
 * Ex. uso: postCloseDFR(jobcardNumber, "2025-08-20", { notes: "Rain delay" })
 */
// --- Appropriation / DFR Endpoints ---
const DFR_CLOSE_URL = (jobcardNumber: string) =>
  `${BASE_URL}/api/dfr/${encodeURIComponent(jobcardNumber)}/close/`;

/**
 * Fecha o DFR enviando payload completo:
 * - report_date: 'YYYY-MM-DD'
 * - items: [{ task_description, task_order?, direct_labor, hours, qty, jobcard_number?, discipline?, working_code?, source? }, ...]
 * - notes?: string
 * - snapshot?: any (JSON)
 */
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
  if (!headers.Authorization) throw new Error("Token inválido");

  const body = { report_date, items, notes: notes || "", snapshot: snapshot ?? null };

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

