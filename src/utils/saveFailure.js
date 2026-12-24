import { logAppEvent } from '../lib/supabase';
import { technicalMessage } from '../lib/saveTelemetry';
import { saveErrorText } from './clientRequestId';

/* #116 (2026-11-07): uma gravação que falha no cliente. O Rui viu «Erro» com «Edge Function» à
   vista — a mensagem técnica da supabase-js — e nada ficou em app_logs. Três coisas:
   - o atleta lê uma frase clara (saveErrorText) e tem o «Tentar de novo» — a idempotência
     (client_request_id) garante que repetir não duplica;
   - as falhas no invoke regista-as o invokeEdgeFunctionWithTimeout (save_failed, stage «invoke»);
   - as que acontecem fora dele (um erro de JS antes do envio, um update direto à tabela que falha)
     regista-as reportSaveFailure (save_failed, stage «client»). Uma falha regista-se uma só vez. */

const LOGGED = Symbol.for('ironhealth.saveFailureLogged');

function markLogged(err) {
  try { Object.defineProperty(err, LOGGED, { value: true }); } catch { /* objeto congelado: paciência */ }
  return err;
}

/** O erro de uma gravação que o invoke devolveu com erro: a frase para o atleta (já registado). */
export function saveError(res) {
  const err = new Error(saveErrorText(res));
  err.name = 'SaveError';
  // A quota (429): a frase da Carol, sem «Tentar de novo» (repetir dava o mesmo 429).
  if (res?.isQuota) { err.quota = true; err.quotaScope = res.quotaScope ?? null; }
  // A imagem demasiado grande (413, analyze-*): repetir com a mesma imagem dava o mesmo.
  if (res?.isQuota || res?.status === 413) err.noRetry = true;
  // O registo já existe (um reenvio que falhou, saveResend): quem mostra não diz «ainda não ficou».
  if (res?.keptOld) err.keptOld = true;
  return markLogged(err);
}

/** A falha é a quota (429): mostra-se a frase, sem «Tentar de novo». */
export const isQuotaError = (err) => !!(err && typeof err === 'object' && err.quota === true);

/** Uma recusa final do servidor (a quota, a imagem demasiado grande, o storage a recusar o
 *  tamanho ou o tipo): mostra-se a frase, sem «Tentar de novo» — repetir dava o mesmo. */
export const isNoRetryError = (err) => !!(err && typeof err === 'object' && (err.noRetry === true || err.quota === true));

/** O servidor respondeu e recusou (data.error, já na voz da Carol): chegou lá, não é para registar aqui. */
export function saveRefusal(message) {
  return markLogged(new Error(message || 'Falha a guardar. Tenta novamente.'));
}

/** A frase de uma falha que não traz texto próprio para o atleta: erros de JS e de rede, que em inglês
 *  não dizem nada a quem os lê. As frases da app (em português) passam. */
const TECHNICAL = /edge function|failed to (send|fetch)|networkerror|network request failed|load failed|non-2xx|typeerror|cannot read|undefined|is not a function|fetch/i;
export const SAVE_GENERIC_TEXT = 'Não consegui guardar agora. Tenta de novo. Não fica repetido.';

export function saveFailureMessage(err, fallback = SAVE_GENERIC_TEXT) {
  const msg = err?.message ? String(err.message) : '';
  if (err?.[LOGGED]) return msg || fallback;
  if (!msg || TECHNICAL.test(msg) || err?.name === 'TypeError') return fallback;
  return msg;
}

/**
 * Regista em app_logs (save_failed) uma gravação que falhou fora do invoke. Sem conteúdo do atleta:
 * o tipo de registo, o nome do erro e a mensagem técnica (curta). Nunca lança.
 * @param {'meal'|'run'|'gym'|'body'} kind
 * @param {unknown} err
 * @param {{ saveMode?: 'create'|'edit', step?: string }} [extra]
 */
export function reportSaveFailure(kind, err, extra = {}) {
  try {
    if (err && typeof err === 'object' && err[LOGGED]) return false;
    const errorName = (err && err.name) || typeof err;
    const code = err && typeof err === 'object' && typeof err.code === 'string' ? err.code : null;
    logAppEvent('error', 'save_failed', `${kind}: ${errorName}`, {
      kind,
      stage: 'client',
      errorName,
      message: technicalMessage(err?.message ?? (typeof err === 'string' ? err : null)),
      ...(code ? { code } : {}),
      online: typeof navigator === 'undefined' ? null : navigator.onLine !== false,
      ...extra,
    });
    if (err && typeof err === 'object') markLogged(err);
    return true;
  } catch {
    return false;
  }
}

/** A causa de uma falha, a partir da mensagem técnica — para a Carol dizer o
 *  que aconteceu em vez de um "não consegui" genérico. */
export function classifyAnalysisFailure(detail, online = typeof navigator === 'undefined' ? true : navigator.onLine !== false) {
  const d = String(detail || '');
  if (!online || /failed to fetch|networkerror|network request failed|load failed|offline|sem rede/i.test(d)) return 'offline';
  // #116: a ligação que falhou (FunctionsFetchError) com o telemóvel «com rede» não é «sem rede».
  if (/^a ligação falhou\.|failed to send a request/i.test(d)) return 'network';
  if (/timeout|timed out|demorou|aborted|tempo esgotado/i.test(d)) return 'timeout';
  // Só o que é mesmo autenticação: "sessão" também é a do ginásio ("Máximo
  // de N imagens por sessão"), e isso não é uma sessão expirada.
  if (/\b401\b|jwt|unauthori[sz]ed|not authenticated|n[aã]o autenticad|session (?:has )?expired|sess[aã]o expirad/i.test(d)) return 'session';
  return 'other';
}

/** A falha de uma gravação direta à tabela (a prova, o Perfil), para a barra: o que não ficou guardado e
 *  porquê. Era «Erro ao guardar prova.», num aviso que saía sozinho (11.ª crítica, P2). */
export function tableSaveFailureText(err, what) {
  const cause = classifyAnalysisFailure(err?.message || err?.code || '');
  if (cause === 'offline') return `Estás sem rede: ${what}. Tenta de novo quando ela voltar.`;
  if (cause === 'network' || cause === 'timeout') return `A ligação falhou: ${what}.`;
  if (cause === 'session') return `A tua sessão expirou: ${what}. Volta a entrar na app.`;
  // Só com um código da base de dados é que o servidor respondeu mesmo; sem ele não se sabe a causa.
  const recusou = /^(?:PGRST\w+|[0-9A-Z]{5})$/.test(String(err?.code || ''));
  return `${recusou ? 'O servidor não aceitou' : 'Não consegui guardar'}: ${what}. Tenta de novo daqui a pouco.`;
}
