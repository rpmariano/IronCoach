import { useCallback, useRef } from 'react';

/* Idempotência das gravações (2026-11-01, dev-back 214e3a24, specs na nota «backend-nutricao-b-e-
   idempotencia» §2.4). A 31-10 o Rui ficou com o mesmo treino 4 vezes: a resposta não chegou ao
   telemóvel, ele voltou a gravar, e cada tentativa era um pedido novo que o servidor gravava outra
   vez. Agora cada formulário de registo NOVO (ginásio, corrida, corporal, refeição) leva um
   `client_request_id`, o mesmo em todas as tentativas — depois de um erro ou de um timeout também.
   O servidor reconhece-o e devolve o registo que já tinha gravado (`replayed: true`).
   Não vai no preview, nas edições, nas reanálises, no mode 'answer' nem no pantry_food.
   Um id novo só depois de uma gravação com sucesso, ou quando o formulário se limpa. */

export function newClientRequestId() {
  try {
    if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') return crypto.randomUUID();
  } catch { /* sem crypto: o de baixo */ }
  // RFC 4122 v4 com Math.random — só para navegadores antigos sem randomUUID.
  return 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, (c) => {
    const r = Math.floor(Math.random() * 16);
    return (c === 'x' ? r : (r % 4) + 8).toString(16);
  });
}

/** Onde fica o pedido de um rascunho: o id, os resumos dos corpos enviados com ele e o id do registo
 *  já gravado (revisão da 20.ª, ponto 3). Ao lado da chave do rascunho, e apaga-se com ele
 *  (clearPersistedFormDraft). Só em memória, recarregar a meio de um reenvio falhado criava outro registo. */
export const requestStorageKey = (draftKey) => (draftKey ? `${draftKey}:pedido` : null);

export function readRequestState(draftKey) {
  const k = requestStorageKey(draftKey);
  if (!k) return null;
  try {
    const s = JSON.parse(localStorage.getItem(k) || 'null');
    return s && typeof s.id === 'string' ? s : null;
  } catch { return null; }
}
export function writeRequestState(draftKey, state) {
  const k = requestStorageKey(draftKey);
  if (!k) return;
  try { localStorage.setItem(k, JSON.stringify(state)); } catch { /* sem storage: fica em memória */ }
}
export function clearRequestState(draftKey) {
  const k = requestStorageKey(draftKey);
  if (!k) return;
  try { localStorage.removeItem(k); } catch { /* sem storage */ }
}

// O rascunho de cada id em uso, para o saveResend guardar lá os resumos.
const draftOfId = new Map();
export const draftKeyOfRequest = (id) => draftOfId.get(id) || null;

/* «É o mesmo registo?» (revisão do bloco A, 1): um id que veio de um rascunho reaberto (recarregar, ou fechar
   e reabrir o registo) com envios já feitos pode ter um registo gravado no servidor que ele já não vê. Um
   registo novo escrito por cima desse rascunho seria reenviado e substituía o antigo. O saveResend pergunta
   antes, só para estes ids. */
const reabertos = new Set();
export const isReopenedRequest = (id) => reabertos.has(id);
/* «Corrigir esse» vale só para o formulário aberto (revisão de 58a521d7, 2): reaberto o rascunho (fechar e
   voltar, sem recarregar), pergunta-se outra vez. */
const respondidos = new Set();
export const isAnsweredRequest = (id) => respondidos.has(id);
export const markAnsweredRequest = (id) => { respondidos.add(id); };
// «Guardar à parte»: o id antigo passa a outro, novo; o formulário passa a usar o novo no get() seguinte.
const trocados = new Map();
export function swapRequestId(oldId) {
  const key = draftOfId.get(oldId) || null;
  const novo = newClientRequestId();
  draftOfId.delete(oldId);
  reabertos.delete(oldId);
  respondidos.delete(oldId);
  trocados.set(oldId, novo);
  if (key) {
    draftOfId.set(novo, key);
    writeRequestState(key, { id: novo, sums: [], recordId: null });
  }
  return novo;
}

/** O id do formulário: `get()` devolve sempre o mesmo até `renew()`. Com `draftKey`, o id vem do
 *  rascunho (reaberto depois de recarregar, é o mesmo) e fica lá. Rascunhos antigos sem ele: um novo. */
export function useClientRequestId(draftKey = null) {
  const ref = useRef(null);
  const keyRef = useRef(draftKey);
  keyRef.current = draftKey;
  const get = useCallback(() => {
    while (ref.current && trocados.has(ref.current)) ref.current = trocados.get(ref.current);
    if (!ref.current) {
      const key = keyRef.current;
      /* Só com o rascunho dele: um pedido que ficou sem rascunho daria o id de um registo antigo a um
         registo novo, e o reenvio gravava por cima dele. */
      let temRascunho = false;
      try { temRascunho = !!key && localStorage.getItem(key) != null; } catch { /* sem storage */ }
      if (!temRascunho) clearRequestState(key);
      const saved = temRascunho ? readRequestState(key) : null;
      ref.current = saved?.id || newClientRequestId();
      // Reaberto com envios já feitos: o servidor pode ter um registo com este id.
      if (saved?.id && Array.isArray(saved.sums) && saved.sums.length > 0) reabertos.add(saved.id);
      if (saved?.id) respondidos.delete(saved.id);
      if (key) {
        draftOfId.set(ref.current, key);
        if (!saved) writeRequestState(key, { id: ref.current, sums: [], recordId: null });
      }
    }
    return ref.current;
  }, []);
  /* O formulário ficou vazio a meio (revisão de 013845cc): com envios já feitos, o que se escrever a seguir pode ser
     outro registo. O reenvio pergunta «É o mesmo registo?», como depois de recarregar. Sem envios, nada muda. */
  const emptied = useCallback(() => {
    const st = readRequestState(keyRef.current);
    const id = ref.current || st?.id;
    if (id && st?.id === id && Array.isArray(st.sums) && st.sums.length > 0) { reabertos.add(id); respondidos.delete(id); }
  }, []);
  const renew = useCallback(() => {
    if (ref.current) { draftOfId.delete(ref.current); reabertos.delete(ref.current); }
    clearRequestState(keyRef.current);
    ref.current = null;
  }, []);
  return { get, renew, emptied };
}

/** O registo na lista do store, pelo id: um `replayed` (ou uma segunda resposta) substitui o que lá
 *  estiver em vez de aparecer duas vezes. Fica à cabeça, como um registo novo. */
export function upsertById(list, row) {
  if (!row?.id) return [row, ...(list || [])];
  return [row, ...(list || []).filter((r) => r?.id !== row.id)];
}

/** A pergunta «É o mesmo registo?» (saveResend.js). Aprovadas pelo Rui (2026-12-24). */
export const SAME_RECORD_TITLE = 'É o mesmo registo?';
/* Sem a data na resposta do servidor, corta-se só essa parte (coordenador, 2026-12-24). */
export const sameRecordText = (tipo, data) => (data ? `A primeira tentativa ficou guardada: ${tipo}, ${data}.` : `A primeira tentativa ficou guardada: ${tipo}.`);
export const SAME_RECORD_FIX = 'Corrigir esse';
export const SAME_RECORD_APART = 'Guardar à parte';

/** O reenvio (saveResend.js) com erro respondido pelo servidor: o registo ficou como estava. Aprovada
 *  pelo Rui (2026-12-23). */
export const KEPT_OLD_TEXT = 'Ficou guardado, mas com os valores da primeira tentativa. Tenta de novo para guardar os de agora.';
/** O reenvio sem resposta (timeout ou rede): pode ter gravado. Aprovada pelo Rui (2026-12-23); só é
 *  verdade com o id e os resumos no rascunho, também depois de recarregar. */
export const NO_ANSWER_TEXT = 'Não sei se os valores de agora ficaram guardados. Tenta de novo: não ficas com o registo a dobrar.';
/** A quota depois de um reenvio: o registo existe, com os valores de antes (aprovado pelo Rui, 2026-12-24). */
export const QUOTA_KEPT_OLD_TEXT = 'Ficou guardado com os valores da primeira tentativa. O que escreveste agora continua aqui, por guardar.';

/** A mensagem de uma gravação que falhou: num timeout ou numa falha de rede o registo pode já ter
 *  ficado gravado no servidor — e tentar outra vez já não o repete. */
export const SAVE_RETRY_SAFE_TEXT = 'A ligação falhou ou demorou demasiado. Pode já ter ficado guardado. Tentar outra vez não o repete.';
/** #116: a falha de rede (FunctionsFetchError) diz-se como tal — não como uma demora. */
export const SAVE_NETWORK_TEXT = 'A ligação falhou. Pode já ter ficado guardado. Tentar de novo não o repete.';
/** #119: uma LEITURA de prints que falhou (mode 'preview'). Não grava nada, por isso não há «pode já
 *  ter ficado gravado». Nunca o texto da supabase-js em inglês («Failed to send a request to the Edge
 *  Function», «Edge Function returned a non-2xx status code»): só o que o servidor escreveu. */
export const READ_NETWORK_TEXT = 'A ligação falhou. Os prints não chegaram a sair do telemóvel.';
export const READ_TIMEOUT_TEXT = 'A leitura demorou demais. A rede está lenta, ou o servidor está ocupado.';
export const READ_FALLBACK_TEXT = 'Não consegui ler os prints agora.';
/* 18.ª crítica, P2: o texto do servidor num 500 podia ser o do Postgres, em inglês. Só passa o de uma
   resposta 4xx (a quota, a sessão, uma validação), que é a frase escrita para o atleta; num 5xx não. */
const athleteText = (res) => (res?.serverText && !(Number(res?.status) >= 500) ? res.serverText : null);
/** Um 5xx: o servidor respondeu, e a ligação não teve culpa. */
export const SAVE_SERVER_TEXT = 'Não consegui guardar agora: a falha foi do servidor, não da tua ligação. Tenta de novo. Não fica repetido.';
export function readErrorText(res, fallback = READ_FALLBACK_TEXT) {
  if (res?.isNetwork) return READ_NETWORK_TEXT;
  if (res?.isTimeout) return READ_TIMEOUT_TEXT;
  if (Number(res?.status) >= 500) return fallback;
  if (athleteText(res)) return athleteText(res);
  // Um erro já em PT (de quem chama, ou do servidor sem serverText) passa; o técnico em inglês, não.
  const e = typeof res?.error === 'string' ? res.error : '';
  if (e && !/edge function|failed to|non-2xx|fetch|network|typeerror|status code/i.test(e)) return e;
  return fallback;
}

export function saveErrorText(res) {
  if (res?.isTimeout) return SAVE_RETRY_SAFE_TEXT;
  if (res?.isNetwork) return SAVE_NETWORK_TEXT;
  /* #116: só o texto que o servidor escreveu para o atleta (serverText). Sem ele, o error é o da
     supabase-js, em inglês («Edge Function returned a non-2xx status code») — um 502/546 do gateway
     — e o atleta via «Edge Function». O servidor não gravou (ou gravou e a idempotência apanha). */
  if (Number(res?.status) >= 500) return SAVE_SERVER_TEXT;
  if (res && 'serverText' in res) return athleteText(res) || 'Não consegui guardar agora. Tenta de novo. Não fica repetido.';
  // Um erro já em PT (de quem chama) passa; o técnico em inglês, não.
  const e = typeof res?.error === 'string' ? res.error : '';
  if (e && !/edge function|failed to|non-2xx|fetch|network|typeerror|status code|duplicate key|violates|constraint|column|relation|syntax|null value/i.test(e)) return e;
  return 'Não consegui guardar agora. Tenta de novo. Não fica repetido.';
}
