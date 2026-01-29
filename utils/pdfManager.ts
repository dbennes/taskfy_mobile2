import * as FileSystem from 'expo-file-system';
import { Alert } from 'react-native';
import FileViewer from 'react-native-file-viewer';
import { getValidAccessToken } from '../services/api';
import { API_URLS , BASE_URL } from '../config/config';

const LIST_URL = API_URLS.jobcardPDFs;

function makeAbsoluteUrl(url: string) {
  if (!url) return '';
  return url.startsWith('http') ? url : `${BASE_URL}${url.startsWith('/') ? '' : '/'}${url}`;
}

function sanitizeFileName(name: string) {
  const cleaned = name.replace(/[<>:"/\\|?*\x00-\x1F]/g, '_').trim();
  return cleaned.toLowerCase().endsWith('.pdf') ? cleaned : `${cleaned}.pdf`;
}

async function getFileSize(path: string): Promise<number> {
  const info = await FileSystem.getInfoAsync(path);
  return info.exists && 'size' in info ? (info.size ?? 0) : 0;
}

export async function syncJobcardPDFs(jobcards?: any[]) {
  try {
    const token = await getValidAccessToken();
    if (!token) {
      Alert.alert('Error', 'No authentication token. Please log in again.');
      return;
    }

    let pdfs: any[] = [];

    if (Array.isArray(jobcards) && jobcards.length > 0) {
      // Se recebeu jobcards, monta a lista de PDFs só desses jobcards
      pdfs = jobcards
        .map(jc => ({
          name: jc.pdf_name || jc.job_card_number || 'arquivo',
          url: jc.pdf_url || jc.pdf || jc.url,
        }))
        .filter(pdf => !!pdf.url);
    } else {
      // Se não recebeu, busca todos da API (comportamento antigo)
      const res = await fetch(LIST_URL, {
        headers: { Authorization: `Bearer ${token}` },
      });

      if (!res.ok) {
        const errorText = await res.text().catch(() => '');
        console.error('Erro na API:', res.status, errorText);
        Alert.alert('Error', `Failed to list PDFs: ${res.status}`);
        return;
      }

      const data = await res.json();
      pdfs = Array.isArray(data.pdfs) ? data.pdfs : [];
    }

    for (const pdf of pdfs) {
      const fileName = sanitizeFileName(pdf.name || 'arquivo');
      const localPath = FileSystem.documentDirectory + fileName;
      const remoteUrl = makeAbsoluteUrl(pdf.url);

      if (!remoteUrl) {
        console.warn('PDF sem URL válida:', pdf);
        continue;
      }

      // Sempre baixa e sobrescreve o arquivo local
      console.log(`Baixando (substituindo) ${fileName} de ${remoteUrl}...`);
      try {
        await FileSystem.deleteAsync(localPath, { idempotent: true });
      } catch {}
      const dl = await FileSystem.downloadAsync(remoteUrl, localPath, {
        headers: { Authorization: `Bearer ${token}` },
      });

      const okSize = await getFileSize(localPath);
      if (!dl || dl.status !== 200 || okSize < 1000) {
        console.warn('Arquivo inválido detectado, removendo...');
        await FileSystem.deleteAsync(localPath, { idempotent: true });
        throw new Error(`Falha ao baixar ${fileName} (status ${dl?.status})`);
      }

      console.log(`Download concluído para ${localPath}`);
    }
  } catch (err: any) {
    console.error('Erro na sincronização:', err);
    Alert.alert('Error', `Failed to synchronize PDFs: ${err?.message || 'Unknown error'}`);
  }
}

export async function openLocalPDF(fileName: string) {
  try {
    const fullName = sanitizeFileName(fileName);
    const localPath = FileSystem.documentDirectory + fullName;
    console.log('Abrindo PDF:', { fileName, fullName, localPath });

    const info = await FileSystem.getInfoAsync(localPath);

    if (!info.exists) {
      Alert.alert('PDF not found', `Sync the PDFs before opening.\nTried to open: ${fullName}`);
      return;
    }

    const cachePath = FileSystem.cacheDirectory + fullName;
    const cacheInfo = await FileSystem.getInfoAsync(cachePath);
    if (!cacheInfo.exists) {
      await FileSystem.copyAsync({ from: localPath, to: cachePath });
    }

    await FileViewer.open(cachePath, {
      showOpenWithDialog: true,
      showAppsSuggestions: true,
    });
    console.log('PDF aberto com sucesso:', fullName);
  } catch (err: any) {
    console.error('Erro ao abrir PDF:', err);
    Alert.alert('Error', `Could not open PDF: ${err?.message || 'Unknown error'}`);
  }
}

export async function listLocalPDFs() {
  try {
    if (!FileSystem.documentDirectory) {
      throw new Error('Diretório de documentos não disponível.');
    }
    const files = await FileSystem.readDirectoryAsync(FileSystem.documentDirectory);
    const pdfs = files.filter(f => f.toLowerCase().endsWith('.pdf'));
    console.log('PDFs locais disponíveis:', pdfs);
    //Alert.alert('Local PDFs', pdfs.length ? pdfs.join('\n') : 'No PDF found.');
    return pdfs;
  } catch (err: any) {
    console.error('Erro ao listar PDFs locais:', err);
    //Alert.alert('Error', 'Could not list local PDFs.');
    return [];
  }
}