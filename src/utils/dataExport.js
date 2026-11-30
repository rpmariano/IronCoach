import { invokeEdgeFunctionWithTimeout } from '../lib/supabase';
import { todayISO } from '../lib/utils';
import { downloadFile, canShareFiles } from './shareFile';

/* Exportar os dados (RGPD, aprovado pelo Rui, 2026-11-30). A Edge Function export-my-data
   (Backend) devolve { exported_at, user, tables, files: [{ bucket, path, url }] }, com 429 a partir
   da 4.ª vez no mesmo dia. Aqui fica só o pedido e o ficheiro. v1 e v2. */

/** Generoso: a função junta todas as tabelas e assina as ligações das fotos. */
export const EXPORT_TIMEOUT_MS = 120000;
export const EXPORT_QUOTA_TEXT = 'Já descarregaste os dados 3 vezes hoje. Tenta amanhã.';
export const EXPORT_ERROR_TEXT = 'Não consegui preparar os teus dados. Tenta outra vez daqui a pouco.';

export const exportFileName = (day = todayISO()) => `ironcoach-dados-${day}.json`;

/** Uma PWA instalada no iPhone/iPad: aí o download de um Blob não chega às transferências. */
export function isIosStandalone() {
  if (typeof navigator === 'undefined' || typeof window === 'undefined') return false;
  const ios = /iPad|iPhone|iPod/.test(navigator.userAgent || '')
    || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
  const standalone = navigator.standalone === true
    || (typeof window.matchMedia === 'function' && window.matchMedia('(display-mode: standalone)').matches);
  return ios && standalone;
}

/** Um erro com o texto que o atleta vê. */
const exportError = (message, extra = {}) => Object.assign(new Error(message), extra);

/** Pede os dados e guarda o ficheiro. Devolve 'downloaded' ou 'shared'; atira com a frase a mostrar. */
export async function exportMyData() {
  const { data, error, isQuota } = await invokeEdgeFunctionWithTimeout('export-my-data', { body: {} }, EXPORT_TIMEOUT_MS);
  if (isQuota) throw exportError(EXPORT_QUOTA_TEXT, { isQuota: true });
  if (error || !data || typeof data !== 'object' || data.error) throw exportError(EXPORT_ERROR_TEXT);

  const file = new File([JSON.stringify(data, null, 2)], exportFileName(), { type: 'application/json' });
  // Na PWA do iPhone, a partilha do sistema («Guardar em Ficheiros»); o resto descarrega.
  if (isIosStandalone() && canShareFiles() && (!navigator.canShare || navigator.canShare({ files: [file] }))) {
    try {
      await navigator.share({ files: [file], title: file.name });
      return 'shared';
    } catch (err) {
      if (err?.name === 'AbortError') return 'cancelled';
      // A partilha falhou de outra forma: tenta o download de sempre.
    }
  }
  downloadFile(file);
  return 'downloaded';
}
