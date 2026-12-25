import { invokeEdgeFunctionWithTimeout } from '../lib/supabase';
import { draftKeyOfRequest, readRequestState, writeRequestState, isReopenedRequest, swapRequestId, isAnsweredRequest, markAnsweredRequest } from './clientRequestId';
import { format, parseISO } from 'date-fns';
import { pt } from 'date-fns/locale';
import { isWalk } from '@formulas/runKinds.ts';
import { useAppStore } from '../store';
import { accountGuard } from './accountId';

/* «Tentar de novo» com valores mudados (20.ª crítica, P1 5b; contrato do Backend, dev-back 5289b67b).
   Um registo novo leva um client_request_id, o mesmo em todas as tentativas. Se a primeira gravou e a
   resposta se perdeu, o servidor devolve o que gravou (`replayed: true`), sem ler o corpo novo: as
   mudanças feitas entre as tentativas perdiam-se. Aqui guardam-se os corpos enviados com cada id (um
   resumo, não as fotos) e, num `replayed`:
   · todos iguais ao de agora: está registado, sem mais pedidos;
   · algum diferente, ou mandaram-se séries ou alimentos e a resposta veio sem nenhum: reenvia-se o
     MESMO corpo de um registo novo, com o id e `resend: true`; o servidor substitui o registo inteiro.
   Compara-se corpo com corpo (o servidor completa e arredonda o registo). Nunca dois reenvios em
   paralelo. Um 404 no reenvio (o registo já não existe): manda-se como registo novo. Um erro respondido
   pelo servidor: o registo ficou com os valores de antes (KEPT_OLD_TEXT). Sem resposta (timeout, rede):
   não se sabe se gravou (NO_ANSWER_TEXT). A quota, a sessão e o tamanho (429, 401, 413) dizem-se como
   são, sem «Tentar de novo» sem fim (revisão da 20.ª, ponto 4). Em todos, `keptOld`: o registo existe, e
   «Tentar de novo» volta a reenviar (repetir é seguro: substitui outra vez). Um 409 { retry: true } (nada
   ficou gravado) repete-se, no pedido com o id e no reenvio (dev-back 6e6c0509); o reenvio só se repete
   enquanto for o mais recente deste id: repetir um antigo depois de um mais novo gravar punha outra vez os
   valores velhos. Sem resposta depois das tentativas: NO_ANSWER_TEXT.
   Os resumos e o id do registo ficam no rascunho do formulário (clientRequestId.js, revisão da 20.ª,
   ponto 3): recarregar a meio não cria outro registo. Sem rascunho, em memória. */

const RESEND = {
  'analyze-run': { idKey: 'run_id', idOf: (d) => d?.run?.id },
  'analyze-gym': {
    idKey: 'session_id', idOf: (d) => d?.session?.id,
    sent: (b) => Array.isArray(b.sets) && b.sets.length > 0,
    got: (d) => Array.isArray(d?.sets) && d.sets.length > 0,
  },
  'analyze-meal': {
    idKey: 'meal_id', idOf: (d) => d?.meal?.id,
    sent: (b) => [b.items, b.items_new, b.items_written].some((a) => Array.isArray(a) && a.length > 0),
    got: (d) => (Array.isArray(d?.items) && d.items.length > 0) || (Array.isArray(d?.meal?.meal_items) && d.meal.meal_items.length > 0),
  },
  'analyze-body': { idKey: 'assessment_id', idOf: (d) => d?.assessment?.id },
};

// As frases (em clientRequestId.js, sem dependências, para o AnalysisFailure as reconhecer).
import { KEPT_OLD_TEXT, NO_ANSWER_TEXT } from './clientRequestId';
export { KEPT_OLD_TEXT, NO_ANSWER_TEXT };

// Sem rascunho (ou sem storage): os resumos em memória, por client_request_id (guardam-se os últimos).
const memoria = new Map();
const MAX_IDS = 30;
const emCurso = new Map();
// O pedido mais recente de cada client_request_id (um número que cresce a cada saveNewRecord).
const ultimo = new Map();

function lerEstado(id) {
  const s = readRequestState(draftKeyOfRequest(id));
  if (s?.id === id) return { id, sums: Array.isArray(s.sums) ? s.sums : [], recordId: s.recordId || null, ...(s.apartFrom ? { apartFrom: s.apartFrom } : {}) };
  return memoria.get(id) || { id, sums: [], recordId: null };
}
function gravarEstado(s) {
  memoria.delete(s.id);
  memoria.set(s.id, s);
  while (memoria.size > MAX_IDS) memoria.delete(memoria.keys().next().value);
  const key = draftKeyOfRequest(s.id);
  // Só no rascunho deste id (um renew() entretanto já o largou).
  if (key && readRequestState(key)?.id === s.id) writeRequestState(key, s);
}

function resumo(body) {
  const { client_request_id: _id, ...resto } = body || {};
  const s = JSON.stringify(resto);
  // FNV-1a de 32 bits, mais o tamanho: as fotos em base64 não ficam na memória.
  let h = 0x811c9dc5;
  for (let i = 0; i < s.length; i += 1) { h ^= s.charCodeAt(i); h = Math.imul(h, 0x01000193); }
  return `${s.length}:${(h >>> 0).toString(16)}`;
}

function registar(id, r) {
  const s = lerEstado(id);
  const sums = [...s.sums, r].slice(-20);
  gravarEstado({ ...s, sums });
  return sums;
}
const SEM_REPETIR = new Set([401, 413, 429]);
// Respostas do caminho (gateway, função que não arrancou): sem texto do servidor, não se sabe o que gravou.
const SEM_RESPOSTA = new Set([502, 503, 504, 546]);

/* «É o mesmo registo?» (revisão do bloco A, 1). Quem pergunta é o diálogo montado no registo aberto
   (SameRecordQuestion): recebe { tipo, data } e responde 'fix', 'apart' ou null (fechou). Sem ninguém a
   ouvir (o registo saiu a meio do guardar, por exemplo), conta como fechar: não se grava nada (revisão de
   58a521d7, 1). */
let perguntador = null;
export function setSameRecordAsker(fn) {
  perguntador = fn;
  return () => { if (perguntador === fn) perguntador = null; };
}
/* Respondida uma vez («Corrigir esse»), não se volta a perguntar por esse id enquanto o formulário estiver
   aberto: ao reabrir o rascunho, esquece-se (clientRequestId.js; revisão de 58a521d7, 2). */
/** Fechou a pergunta: nada se grava, e o rascunho e o pedido ficam. Quem apanha o erro não mostra nada. */
export class SameRecordCancelled extends Error {
  constructor() { super('same-record-cancelled'); this.silent = true; }
}
export const isSilentCancel = (err) => !!err?.silent;
/* Revisão do bloco A, 6: entre dois pedidos do mesmo guardar (o 409 que repete, o reenvio, o 404 que manda
   de novo) a conta pode mudar neste telemóvel. O pedido seguinte iria com a sessão da outra pessoa e
   gravava lá o registo desta. Antes de cada pedido depois do primeiro confirma-se a conta; mudou, pára aqui. */
export class AccountChangedCancel extends Error {
  constructor() { super('account-changed'); this.silent = true; }
}
const TIPOS = {
  'analyze-run': (d) => (d?.run && isWalk(d.run) ? 'caminhada' : 'corrida'),
  'analyze-gym': () => 'treino de ginásio',
  'analyze-meal': () => 'refeição',
  'analyze-body': () => 'avaliação',
};
const DATAS = {
  'analyze-run': (d) => d?.run?.date,
  'analyze-gym': (d) => d?.session?.date,
  'analyze-meal': (d) => d?.meal?.date,
  'analyze-body': (d) => d?.assessment?.date,
};
function sameRecordInfo(fnName, data) {
  const dia = DATAS[fnName]?.(data);
  let quando = null;
  try { quando = dia ? format(parseISO(String(dia).slice(0, 10)), "d 'de' MMMM", { locale: pt }) : null; } catch { quando = null; }
  return { tipo: TIPOS[fnName]?.(data) || 'registo', data: quando };
}

const espera = (ms) => new Promise((r) => setTimeout(r, ms));

/** Grava um registo novo (com client_request_id) e trata o `replayed`; a assinatura do invoke. Sem
 *  client_request_id (as edições), é o invoke de sempre. */
export async function saveNewRecord(fnName, options = {}, timeoutMs, invoke = invokeEdgeFunctionWithTimeout) {
  const id = options?.body?.client_request_id;
  const r = await gravarRegistoNovo(fnName, options, timeoutMs, invoke);
  /* A marca do «Guardar à parte» vive no :pedido (revisão do bloco A): um à parte que falhava por rede e se
     repetia («Tentar de novo», com o id novo) perdia-a, e ligar o treino do plano tirava-o ao primeiro. */
  const apartFrom = id ? lerEstado(id)?.apartFrom : null;
  return apartFrom && r && typeof r === 'object' && !r.apart ? { ...r, apart: true, apartFrom } : r;
}

async function gravarRegistoNovo(fnName, options, timeoutMs, invoke) {
  const body = options?.body;
  const id = body?.client_request_id;
  if (!id) return invoke(fnName, options, timeoutMs);
  const meu = resumo(body);
  const lista = registar(id, meu);
  const vez = (ultimo.get(id) || 0) + 1;
  ultimo.delete(id);
  ultimo.set(id, vez);
  while (ultimo.size > MAX_IDS) ultimo.delete(ultimo.keys().next().value);
  const maisRecente = () => ultimo.get(id) === vez;
  const mesmaConta = accountGuard(() => useAppStore.getState?.());
  let primeiro = true;
  const enviar = (o) => {
    if (!primeiro && !mesmaConta()) return Promise.reject(new AccountChangedCancel());
    primeiro = false;
    return invoke(fnName, o, timeoutMs);
  };

  let res = await enviar({ body });
  for (let i = 0; i < 3 && res?.status === 409 && res?.serverRetry; i += 1) {
    await espera(1500);
    res = await enviar({ body });
  }
  const spec = RESEND[fnName];
  const data = res?.data;
  if (!res?.error && spec?.idOf(data)) gravarEstado({ ...lerEstado(id), recordId: spec.idOf(data) });
  if (res?.error || !data?.replayed || !spec) return res;

  const iguais = lista.every((r) => r === meu);
  const semFilhos = !!(spec.sent && spec.sent(body) && !spec.got(data));
  if (iguais && !semFilhos) return res;
  const recordId = spec.idOf(data);
  if (!recordId) return res;

  /* Um rascunho reaberto: o que está gravado pode ser outro registo. Pergunta-se antes de o substituir. Com os
     corpos iguais (só faltam as séries ou os alimentos na resposta) é o mesmo registo: reenvia-se sem
     perguntar (revisão de 58a521d7, 3). Sem ninguém a quem perguntar, não se grava (ponto 1). */
  if (isReopenedRequest(id) && !iguais && !isAnsweredRequest(id)) {
    if (!perguntador) throw new SameRecordCancelled();
    const escolha = await perguntador(sameRecordInfo(fnName, data));
    if (!mesmaConta()) throw new AccountChangedCancel();
    if (escolha === 'apart') {
      const novo = swapRequestId(id);
      gravarEstado({ ...lerEstado(novo), apartFrom: recordId });
      const r = await saveNewRecord(fnName, { ...options, body: { ...body, client_request_id: novo } }, timeoutMs, invoke);
      /* `apart`: o registo é outro, ao lado do primeiro. Quem liga o treino do plano não o tira ao primeiro
         (revisão de 58a521d7, 5). */
      return r && typeof r === 'object' ? { ...r, apart: true, apartFrom: recordId } : r;
    }
    if (escolha !== 'fix') throw new SameRecordCancelled();
    markAnsweredRequest(id);
  }

  // Nunca dois reenvios em paralelo (podiam duplicar séries ou alimentos).
  while (emCurso.has(recordId)) await emCurso.get(recordId).catch(() => {});
  const reenvio = { body: { ...body, resend: true, [spec.idKey]: recordId } };
  const pedido = (async () => {
    let x = await enviar(reenvio);
    // 409 { retry: true }: nada gravou; repete-se, mas só enquanto este for o reenvio mais recente.
    for (let i = 0; i < 3 && x?.status === 409 && x?.serverRetry && maisRecente(); i += 1) {
      await espera(1500);
      if (!maisRecente()) break;
      x = await enviar(reenvio);
    }
    return x;
  })();
  emCurso.set(recordId, pedido);
  let r;
  try { r = await pedido; } finally { if (emCurso.get(recordId) === pedido) emCurso.delete(recordId); }

  if (r?.status === 404) return enviar({ body });
  // Ainda «repete» depois das tentativas (ou já há um reenvio mais novo): não se sabe com que valores ficou.
  if (r?.status === 409 && r?.serverRetry) {
    return { data: null, error: NO_ANSWER_TEXT, serverText: NO_ANSWER_TEXT, keptOld: true, unknownOutcome: true, recordId, status: null };
  }
  // A quota, a sessão, o tamanho: a resposta como veio (a frase e o «sem repetir» de sempre).
  if (r?.error && (r?.isQuota || SEM_REPETIR.has(Number(r?.status)))) return { ...r, keptOld: true, recordId };
  /* Um 502, 503, 504 ou 546 sem texto do servidor (revisão do bloco A, 5) vem do caminho, não da função: o
     reenvio pode ter gravado ou não. Dizer que ficou com os valores de antes podia ser falso. */
  const semResposta = r?.error && !r?.serverText && SEM_RESPOSTA.has(Number(r?.status));
  if (r?.error && (r?.isNetwork || r?.isTimeout || semResposta)) {
    return { data: null, error: NO_ANSWER_TEXT, serverText: NO_ANSWER_TEXT, keptOld: true, unknownOutcome: true, recordId, status: null };
  }
  if (r?.error || r?.data?.error) {
    return { data: null, error: KEPT_OLD_TEXT, serverText: KEPT_OLD_TEXT, keptOld: true, recordId, status: null };
  }
  // O registo tem agora este corpo: uma repetição igual já não precisa de reenvio.
  gravarEstado({ ...lerEstado(id), sums: [meu], recordId });
  return r;
}
