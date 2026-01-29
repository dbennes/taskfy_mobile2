// utils/syncAllJobcardDetails.ts
import { fetchJobcards, fetchJobcardManpowers } from "../services/api";
import { BASE_URL } from "../config/config.js";
import { cleanupLegacyAsyncStorageLargeKeys } from "./fsCache";

type ProgressCb = (current: number, total: number) => void;

async function probeServerReachable(timeoutMs = 5000) {
  const controller = new AbortController();
  const t = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const url = String(BASE_URL).replace(/\/$/, "") + "/";
    await fetch(url, { method: "GET", signal: controller.signal });
    return true;
  } catch {
    return false;
  } finally {
    clearTimeout(t);
  }
}

export async function syncAllJobcardDetails(onProgress?: ProgressCb) {
  // ✅ limpa legado grande do AsyncStorage (corrige installs antigos que já “encheram”)
  await cleanupLegacyAsyncStorageLargeKeys();

  // ✅ se não tem rede, joga erro pra sua tela mostrar "Network error..."
  const ok = await probeServerReachable();
  if (!ok) {
    throw new Error("OFFLINE");
  }

  const full = await fetchJobcards();

  const list = (full || []).filter(
    (j: any) => j?.jobcard_status !== "NO CHECKED" && j?.jobcard_status !== "NOT CHECKED"
  );

  const total = list.length;
  let current = 0;
  onProgress?.(0, total);

  for (const jc of list) {
    const jobcardNumber = jc?.job_card_number;
    if (!jobcardNumber) {
      current++;
      onProgress?.(current, total);
      continue;
    }

    try {
      // ✅ isso já salva em FileSystem via cache do seu services/api.ts
      await fetchJobcardManpowers(String(jobcardNumber));
    } catch {
      // não para o sync inteiro por 1 jobcard
    }

    current++;
    onProgress?.(current, total);

    // dá “yield” no UI a cada 5 pra manter modal fluido
    if (current % 5 === 0) {
      await new Promise((r) => setTimeout(r, 0));
    }
  }
}
