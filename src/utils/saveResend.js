import { invokeEdgeFunctionWithTimeout } from '../lib/supabase';

/* «Tentar de novo» com valores mudados (20.ª crítica, P1 5b; contrato do Backend, dev-back 5289b67b).
   Um registo novo leva um client_request_id, o mesmo em todas as tentativas. Se a primeira gravou e a
   resposta se perdeu, o servidor devolve o que gravou (`replayed: true`), sem ler o corpo novo: as
   mudanças feitas entre as tentativas perdiam-se. Aqui guardam-se os corpos enviados com cada id (um
   resumo, não as fotos) e, num `replayed`:
   · todos iguais ao de agora: está registado, sem mais pedidos;
   · algum diferente, ou mandaram-se séries ou alimentos e a resposta veio sem nenhum: reenvia-se o
     MESMO corpo de um registo novo, com o id e `resend: true`; o servidor substitui o registo inteiro.
   Compara-se corpo com corpo (o servidor completa e arredonda o registo). Nunca dois reenvios em
   paralelo. Um 404 no reenvio (o registo já não existe): manda-se como registo novo. Qualquer outra
   falha: o registo ficou com os valores de antes, e diz-se isso; «Tentar de novo» volta a reenviar
   (repetir é seguro: substitui outra vez). Um 409 { retry: true } só no pedido com o id: repete-se. */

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

/** A frase quando o registo ficou como estava (o reenvio falhou). */
export const KEPT_OLD_TEXT = 'Ficou guardado, mas com os valores da primeira tentativa. Tenta de novo para guardar os de agora.';

// Os resumos dos corpos enviados, por client_request_id (os ids são únicos; guardam-se os últimos).
const enviados = new Map();
const MAX_IDS = 30;
const emCurso = new Map();

function resumo(body) {
  const { client_request_id: _id, ...resto } = body || {};
  const s = JSON.stringify(resto);
  // FNV-1a de 32 bits, mais o tamanho: as fotos em base64 não ficam na memória.
  let h = 0x811c9dc5;
  for (let i = 0; i < s.length; i += 1) { h ^= s.charCodeAt(i); h = Math.imul(h, 0x01000193); }
  return `${s.length}:${(h >>> 0).toString(16)}`;
}

function registar(id, r) {
  const lista = enviados.get(id) || [];
  lista.push(r);
  enviados.delete(id);
  enviados.set(id, lista);
  while (enviados.size > MAX_IDS) enviados.delete(enviados.keys().next().value);
  return lista;
}

const espera = (ms) => new Promise((r) => setTimeout(r, ms));

/** Grava um registo novo (com client_request_id) e trata o `replayed`; a assinatura do invoke. Sem
 *  client_request_id (as edições), é o invoke de sempre. */
export async function saveNewRecord(fnName, options = {}, timeoutMs, invoke = invokeEdgeFunctionWithTimeout) {
  const body = options?.body;
  const id = body?.client_request_id;
  if (!id) return invoke(fnName, options, timeoutMs);
  const meu = resumo(body);
  const lista = registar(id, meu);

  let res = await invoke(fnName, { body }, timeoutMs);
  for (let i = 0; i < 3 && res?.status === 409 && res?.serverRetry; i += 1) {
    await espera(1500);
    res = await invoke(fnName, { body }, timeoutMs);
  }
  const spec = RESEND[fnName];
  const data = res?.data;
  if (res?.error || !data?.replayed || !spec) return res;

  const iguais = lista.every((r) => r === meu);
  const semFilhos = !!(spec.sent && spec.sent(body) && !spec.got(data));
  if (iguais && !semFilhos) return res;
  const recordId = spec.idOf(data);
  if (!recordId) return res;

  // Nunca dois reenvios em paralelo (podiam duplicar séries ou alimentos).
  while (emCurso.has(recordId)) await emCurso.get(recordId).catch(() => {});
  const pedido = invoke(fnName, { body: { ...body, resend: true, [spec.idKey]: recordId } }, timeoutMs);
  emCurso.set(recordId, pedido);
  let r;
  try { r = await pedido; } finally { if (emCurso.get(recordId) === pedido) emCurso.delete(recordId); }

  if (r?.status === 404) return invoke(fnName, { body }, timeoutMs);
  if (r?.error || r?.data?.error) {
    return { data: null, error: KEPT_OLD_TEXT, serverText: KEPT_OLD_TEXT, keptOld: true, status: null };
  }
  // O registo tem agora este corpo: uma repetição igual já não precisa de reenvio.
  enviados.set(id, [meu]);
  return r;
}
