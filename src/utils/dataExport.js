import { invokeEdgeFunctionWithTimeout, QUOTA_FALLBACK_TEXT } from '../lib/supabase';
import { todayISO } from '../lib/utils';
import { downloadFile, canShareFiles } from './shareFile';

/* Exportar os dados (RGPD, aprovado pelo Rui, 2026-11-30). A Edge Function export-my-data
   (Backend) devolve { exported_at, user, tables, files: [{ bucket, path, url }], truncated? }, com 429
   a partir da 4.ª vez em 24 horas (uma janela, não o dia do calendário). Aqui fica só o pedido e o ficheiro. v1 e v2. */

/** Generoso: a função junta todas as tabelas e assina as ligações das fotos. */
export const EXPORT_TIMEOUT_MS = 120000;
// Só se o servidor não mandar o texto dele: a janela é de 24 horas, «Tenta amanhã» enganava.
export const EXPORT_QUOTA_TEXT = 'Já descarregaste os dados 3 vezes nas últimas 24 horas. Tenta mais tarde.';
export const EXPORT_TRUNCATED_TEXT = 'Algumas tabelas muito grandes vêm cortadas nas linhas mais recentes.';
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

/** Alguma tabela veio cortada? (`truncated`: true, uma lista ou um objeto com as tabelas.) */
export function isTruncated(data) {
  const t = data?.truncated;
  if (Array.isArray(t)) return t.length > 0;
  if (t && typeof t === 'object') return Object.values(t).some(Boolean);
  return !!t;
}

/** Pede os dados e guarda o ficheiro. Devolve { result: 'downloaded' | 'shared' | 'cancelled', truncated };
 *  atira com a frase a mostrar. */
export async function exportMyData() {
  const { data, error, isQuota, serverText } = await invokeEdgeFunctionWithTimeout('export-my-data', { body: {} }, EXPORT_TIMEOUT_MS);
  if (isQuota) {
    // O texto do servidor, se vier (o invoke põe o texto genérico da Carol quando não vem).
    const text = typeof serverText === 'string' && serverText.trim() && serverText !== QUOTA_FALLBACK_TEXT ? serverText.trim() : EXPORT_QUOTA_TEXT;
    throw exportError(text, { isQuota: true });
  }
  if (error || !data || typeof data !== 'object' || data.error) throw exportError(EXPORT_ERROR_TEXT);

  const file = new File([JSON.stringify(data, null, 2)], exportFileName(), { type: 'application/json' });
  const truncated = isTruncated(data);
  // Na PWA do iPhone, a partilha do sistema («Guardar em Ficheiros»); o resto descarrega.
  if (isIosStandalone() && canShareFiles() && (!navigator.canShare || navigator.canShare({ files: [file] }))) {
    try {
      await navigator.share({ files: [file], title: file.name });
      return { result: 'shared', truncated };
    } catch (err) {
      if (err?.name === 'AbortError') return { result: 'cancelled', truncated };
      // A partilha falhou de outra forma: tenta o download de sempre.
    }
  }
  downloadFile(file);
  return { result: 'downloaded', truncated };
}
