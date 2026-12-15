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

/** O id do formulário: `get()` devolve sempre o mesmo até `renew()`. */
export function useClientRequestId() {
  const ref = useRef(null);
  const get = useCallback(() => {
    if (!ref.current) ref.current = newClientRequestId();
    return ref.current;
  }, []);
  const renew = useCallback(() => { ref.current = newClientRequestId(); }, []);
  return { get, renew };
}

/** O registo na lista do store, pelo id: um `replayed` (ou uma segunda resposta) substitui o que lá
 *  estiver em vez de aparecer duas vezes. Fica à cabeça, como um registo novo. */
export function upsertById(list, row) {
  if (!row?.id) return [row, ...(list || [])];
  return [row, ...(list || []).filter((r) => r?.id !== row.id)];
}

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
